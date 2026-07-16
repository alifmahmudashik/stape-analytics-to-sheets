# Stape Analytics → Google Sheets → Looker Studio

A free Google Apps Script that automatically pulls **Stape Analytics** recovery data (ad-block bypass, tracking-prevention recovery, per-browser and per-client breakdowns) into Google Sheets — ready to visualize in Looker Studio. No paid connectors, no manual exports.

📄 Full write-up with screenshots: [How to Sync Stape Analytics to Google Sheets & Looker Studio](https://alifmahmud.com/blog/how-to-sync-stape-analytics-to-google-sheets-looker-studio)

---

## Why this exists

Stape Analytics tracks exactly how much traffic your server-side setup recovers from ad blockers and browser tracking prevention (Safari ITP, Firefox ETP, etc.). It's genuinely useful data — but it only lives inside your Stape account. There's no export button, and handing a client your Stape login just to show them one chart isn't a great look for an agency.

This script solves that by pulling the data out via Stape's Analytics API and organizing it into clean, Looker-Studio-ready Google Sheets tabs — so you can hand clients a live dashboard instead of a screenshot.

---

## Features

- Pulls from four Stape endpoints: `analytics/browsers`, `analytics/clients`, `statistics`, and `analytics/info`
- Organizes data into five separate sheets (daily summary, per-browser, per-client/event, billing periods, lifetime snapshot)
- Custom Sheets menu — no need to touch the Apps Script editor after initial setup
- Built-in daily trigger management (enable/disable auto-fetch straight from the menu, no manual Triggers UI needed)
- Duplicate-safe: every write deletes existing rows for that date before inserting, so re-running never creates duplicates
- Flexible date ranges: yesterday, last 7 days, or a full 30-day backfill

---

## Setup

1. **Get your Stape credentials**
   - **Container identifier** — Stape dashboard → your container → **Settings**
   - **API token** — Stape dashboard → profile icon → **Account settings** → **API keys** → **Create API key** (this is an account-level token, *not* the per-container "Container API key")

2. **Add the script**
   - Create a new Google Sheet
   - Go to **Extensions → Apps Script**
   - Copy the contents of [`src/Code.gs`](./src/Code.gs) into the script editor

3. **Configure**
   ```javascript
   const CONTAINER = 'your-container-identifier';
   const TOKEN = 'your-api-token';
   ```

4. **Run once**
   - Select the function `fullBackfill30Days` from the dropdown, click **Run**, and approve the requested permissions.

5. **Use the menu**
   - Refresh the sheet. A new **Stape Analytics** menu appears with:
     - Get Yesterday's Data
     - Get Last 7 Days
     - Full Backfill (30 days)
     - Enable Daily Auto-Fetch (~3am)
     - Disable Daily Auto-Fetch

6. **Connect to Looker Studio**
   - Add the Google Sheet as a data source in Looker Studio and build your report. See the [blog post](https://alifmahmud.com/blog/how-to-sync-stape-analytics-to-google-sheets-looker-studio) for a walkthrough of one way to lay it out.

---

## Sheet schema

### `stape_summary` — one row per day
| Column | Description |
|---|---|
| `date` | UTC date (YYYY-MM-DD) |
| `total_requests` | Total requests processed that day |
| `adblock_recovered` | Requests recovered from ad blockers |
| `adblock_recovered_pct` | % of total requests |
| `tp_recovered` | Requests recovered from tracking prevention (Safari/Firefox) |
| `tp_recovered_pct` | % of total requests |

### `stape_browsers` — one row per day per browser
| Column | Description |
|---|---|
| `date`, `browser` | Date and browser name (Chrome, Safari, Other) |
| `total_requests`, `adblock_recovered`, `adblock_recovered_pct` | Same metrics, scoped to that browser |

### `stape_clients_events` — one row per day, per client, per event (most granular table)
| Column | Description |
|---|---|
| `date`, `client`, `event` | e.g. `2026-07-08`, `GA`, `PageView` |
| `count` | Total requests for that event |
| `adblock_recovered`, `adblock_recovered_pct` | Ad-block recovery |
| `tp_recovered`, `tp_recovered_pct` | Tracking-prevention recovery |
| `gcs_granted`, `gcs_not_granted`, `gcs_undefined` | Consent Mode status breakdown |
| `bot_detected`, `bot_detected_pct` | Bot traffic detected |

### `stape_billing_periods` — full overwrite each run, not date-scoped
| Column | Description |
|---|---|
| `billing_period_start`, `billing_period_end` | Billing cycle boundaries |
| `client_type`, `label`, `value` | Request volume per client type (GA4, GTM, Stape, Data Client, JS Libraries, Other) |

### `stape_lifetime_snapshot` — one row per run date
| Column | Description |
|---|---|
| `run_date` | Date the script ran |
| `recovered_total`, `recovered_adblock`, `recovered_tp` (+ pct columns) | Rolling recovery snapshot from `analytics/info` |
| `purchases_total`, `purchases_adblock`, `purchases_tp` | Purchase-event recovery breakdown |
| `tracking_can_be_improved`, `data_collecting` | Status flags from the API |

**Note:** `analytics/info` appears to return a rolling ~24-hour snapshot rather than a true lifetime total, regardless of any date parameters passed to it — this is inferred from testing, not documented by Stape, so treat that sheet as "recent recovery," not "recovered to date."

---

## A note on the API

This script uses Stape's own Analytics API endpoints, reverse-engineered from the dashboard's own network requests since they aren't fully documented publicly. Endpoint behavior (which ones respect date filters, which don't) is documented above based on testing — Stape may change this API at any time without notice.

---

## Disclaimer

This is an independent, community-built tool and is **not an official Stape product**. Use at your own discretion, and never commit your API token or container identifier to a public repository.

---

## License

[MIT](./LICENSE)

## Author

Built by [Alif Mahmud](https://alifmahmud.com) — tracking & analytics consultant (GTM, GA4, Meta Pixel & server-side tracking).

Questions, custom setups, or Looker Studio reporting help:
📧 info@alifmahmud.com
