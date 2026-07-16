/***** CONFIG *****/
const BASE      = 'https://api.app.stape.io/api/v2';
// EU-hosted container? use: 'https://api.app.eu.stape.io/api/v2'
const CONTAINER = 'your-container-identifier';
const TOKEN      = 'PASTE_YOUR_CONTAINER_API_KEY_HERE';

/***** MENU *****/
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Stape Analytics')
    .addItem("Get Yesterday's Data", 'getYesterdayData')
    .addItem('Get Last 7 Days', 'getLast7Days')
    .addItem('Full Backfill (30 days)', 'fullBackfill30Days')
    .addSeparator()
    .addItem('Enable Daily Auto-Fetch (~3am)', 'enableDailyTrigger')
    .addItem('Disable Daily Auto-Fetch', 'disableDailyTrigger')
    .addToUi();
}

/***** ENTRY POINTS (menu items / trigger target) *****/
function getYesterdayData() { collectStapeAnalyticsRange(1); }
function getLast7Days()     { collectStapeAnalyticsRange(7); }
function fullBackfill30Days() { collectStapeAnalyticsRange(30); }

/***** TRIGGER MANAGEMENT (menu-driven, no manual Triggers-UI setup needed) *****/
function enableDailyTrigger() {
  disableDailyTrigger(); // avoid stacking duplicate triggers on repeated clicks
  ScriptApp.newTrigger('getYesterdayData')
    .timeBased()
    .everyDays(1)
    .atHour(3) // runs sometime in the 3am-4am window, project timezone
    .create();
  SpreadsheetApp.getUi().alert('Daily auto-fetch enabled: "Get Yesterday\'s Data" will run automatically every day (~3am).');
}

function disableDailyTrigger() {
  const triggers = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'getYesterdayData');
  triggers.forEach(t => ScriptApp.deleteTrigger(t));
  if (typeof SpreadsheetApp.getUi === 'function') {
    try { SpreadsheetApp.getUi().alert(`Daily auto-fetch disabled. Removed ${triggers.length} trigger(s).`); } catch (e) {}
  }
}

/**
 * Pulls Stape analytics for the last `daysToCollect` days (1 = yesterday only)
 * plus a fresh billing-period snapshot and lifetime-info snapshot.
 * Safe to re-run for overlapping day ranges - existing rows for the same
 * date (or same run_date, for the lifetime snapshot) are deleted before
 * new rows are written, so nothing gets duplicated.
 *
 * Writes/updates:
 *  - stape_summary          : date, total_requests, adblock_recovered(+pct), tp_recovered(+pct)
 *  - stape_browsers         : date, browser, total_requests, adblock_recovered, adblock_recovered_pct
 *  - stape_clients_events   : date, client, event, count, adblock(+pct), tp/safari(+pct),
 *                             gcs_granted, gcs_not_granted, gcs_undefined, bot_detected(+pct)
 *  - stape_billing_periods  : billing_period_start/end, client_type, label, value (full overwrite)
 *  - stape_lifetime_snapshot: run_date + running totals from /analytics/info (one row per run_date)
 */
function collectStapeAnalyticsRange(daysToCollect) {
  const dayBoundsUTC = (daysAgo) => {
    const todayMid = Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      new Date().getUTCDate()
    ) / 1000;
    const startSec = todayMid - daysAgo * 86400;
    const endSec   = startSec + 86400 - 1;
    const dateStr  = new Date(startSec * 1000).toISOString().slice(0, 10);
    return { startSec, endSec, dateStr };
  };

  const apiGet = (path, params) => {
    const qs = params
      ? '?' + Object.keys(params).map(k => `${k}=${params[k]}`).join('&')
      : '';
    const res = UrlFetchApp.fetch(`${BASE}${path}${qs}`, {
      headers: { accept: 'application/json', 'x-auth-token': TOKEN },
      muteHttpExceptions: true,
    });
    const j = JSON.parse(res.getContentText() || '{}');
    if (j?.error?.code !== 200) {
      throw new Error(`API ${path}: ${j?.error?.code || res.getResponseCode()} - ${j?.error?.message || res.getContentText()}`);
    }
    return j.body;
  };

  const ensureSheet = (name, header) => {
    const ss = SpreadsheetApp.getActive();
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) sh.appendRow(header);
    return sh;
  };

  // Removes existing rows whose column-1 value matches `keyValue` (e.g. a date,
  // or a run_date) so re-running never produces duplicate rows for the same key.
  const deleteRowsByKey = (sh, keyValue) => {
    const last = sh.getLastRow();
    if (last < 2) return;
    const vals = sh.getRange(2, 1, last - 1, 1).getValues().map(r => r[0]);
    for (let i = vals.length - 1; i >= 0; i--) {
      if (vals[i] === keyValue) sh.deleteRow(i + 2);
    }
  };

  const appendRows = (sh, rows) => {
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  };

  const pct = (part, total) => (total ? +((part / total) * 100).toFixed(2) : 0);

  /* ---------- per-day: browsers, clients/events, summary ---------- */
  const shSummary = ensureSheet('stape_summary', [
    'date', 'total_requests', 'adblock_recovered', 'adblock_recovered_pct', 'tp_recovered', 'tp_recovered_pct'
  ]);
  const shBrowsers = ensureSheet('stape_browsers', [
    'date', 'browser', 'total_requests', 'adblock_recovered', 'adblock_recovered_pct'
  ]);
  const shEvents = ensureSheet('stape_clients_events', [
    'date', 'client', 'event', 'count', 'adblock_recovered', 'adblock_recovered_pct',
    'tp_recovered', 'tp_recovered_pct', 'gcs_granted', 'gcs_not_granted', 'gcs_undefined',
    'bot_detected', 'bot_detected_pct'
  ]);

  for (let d = 1; d <= daysToCollect; d++) {
    const { startSec, endSec, dateStr } = dayBoundsUTC(d);

    const browsers = apiGet(`/containers/${CONTAINER}/analytics/browsers`, { start: startSec, end: endSec }) || [];
    const clientsResp = apiGet(`/containers/${CONTAINER}/analytics/clients`, { start: startSec, end: endSec }) || [];
    const clients = (clientsResp[0] && clientsResp[0].clients) || [];

    deleteRowsByKey(shBrowsers, dateStr);
    appendRows(shBrowsers, browsers.map(b => [
      dateStr, b.name, b.count || 0, b.adBlock || 0, pct(b.adBlock || 0, b.count || 0),
    ]));

    deleteRowsByKey(shEvents, dateStr);
    const eventRows = [];
    clients.forEach(c => {
      (c.events || []).forEach(e => {
        eventRows.push([
          dateStr, c.name, e.name, e.count || 0,
          e.adBlock || 0, pct(e.adBlock || 0, e.count || 0),
          e.safari || 0, pct(e.safari || 0, e.count || 0),
          e.gcsGranted || 0, e.gcsNotGranted || 0, e.gcsUndefined || 0,
          e.botDetected || 0, pct(e.botDetected || 0, e.count || 0),
        ]);
      });
    });
    appendRows(shEvents, eventRows);

    const totalRequests    = eventRows.reduce((s, r) => s + r[3], 0);
    const adblockRecovered = eventRows.reduce((s, r) => s + r[4], 0);
    const tpRecovered      = eventRows.reduce((s, r) => s + r[6], 0);

    deleteRowsByKey(shSummary, dateStr);
    appendRows(shSummary, [[
      dateStr, totalRequests, adblockRecovered, pct(adblockRecovered, totalRequests),
      tpRecovered, pct(tpRecovered, totalRequests),
    ]]);
  }

  /* ---------- billing periods (full overwrite, not date-scoped) ---------- */
  const statistics = apiGet(`/containers/${CONTAINER}/statistics`) || [];
  const shBilling = ensureSheet('stape_billing_periods', [
    'billing_period_start', 'billing_period_end', 'client_type', 'label', 'value'
  ]);
  if (shBilling.getLastRow() > 1) shBilling.deleteRows(2, shBilling.getLastRow() - 1);
  const billingRows = [];
  statistics.forEach(period => {
    const start = new Date(period.billingPeriodStart * 1000).toISOString().slice(0, 10);
    const end   = new Date(period.billingPeriodEnd * 1000).toISOString().slice(0, 10);
    (period.data || []).forEach(d => billingRows.push([start, end, d.type, d.label, d.value]));
  });
  appendRows(shBilling, billingRows);

  /* ---------- lifetime snapshot (one row per run_date, re-runs same day overwrite) ---------- */
  const info = apiGet(`/containers/${CONTAINER}/analytics/info`) || {};
  const shLifetime = ensureSheet('stape_lifetime_snapshot', [
    'run_date', 'recovered_total', 'recovered_adblock', 'recovered_adblock_pct',
    'recovered_tp', 'recovered_tp_pct', 'purchases_total', 'purchases_adblock', 'purchases_tp',
    'tracking_can_be_improved', 'data_collecting'
  ]);
  const runDate = new Date().toISOString().slice(0, 10);
  const rec = info.recoveredInfo || {};
  const pur = info.purchaseInfo || {};

  deleteRowsByKey(shLifetime, runDate); // dedupe: same-day re-runs replace, not duplicate
  appendRows(shLifetime, [[
    runDate, rec.count || 0, rec.adBlock || 0, pct(rec.adBlock || 0, rec.count || 0),
    rec.safari || 0, pct(rec.safari || 0, rec.count || 0),
    pur.count || 0, pur.adBlock || 0, pur.safari || 0,
    info.trackingCanBeImproved ?? '', info.dataCollecting ?? '',
  ]]);

  Logger.log(`Collected ${daysToCollect} day(s) of Stape analytics for ${CONTAINER}.`);
}
