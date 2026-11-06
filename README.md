# eSwathu Issue Tracking Reporter — V1.0

A client-side, static HTML/CSS/JavaScript analytics and issue-monitoring dashboard for the eSwathu issue tracker. Everything runs in the browser — importing, processing, analytics, and export all happen locally; no data is ever sent to a server.

---

## 1. Folder structure

```
eswathu-command-center/
├── index.html
├── README.md
├── css/
│   ├── app.css            (layout, sidebar, header, typography)
│   ├── dashboard.css      (KPI cards, charts, quick actions)
│   ├── components.css     (filters, tables, drawer, modal, toast, import UI)
│   └── responsive.css     (tablet/mobile breakpoints)
├── data/
│   ├── gp_master.json         (PERMANENT — GP → Taluk → District master list, 5,908 records)
│   ├── division_mapping.json  (PERMANENT — District/Category → Division mapping, 31 records)
│   └── users.json             (login accounts — SHA-256 password hashes, role, division; generated from users.xlsx)
└── js/
    ├── app.js             (router + main render loop; gates the whole app behind login)
    ├── state.js           (central application state)
    ├── auth.js            (login/logout, session persistence, role/division access scoping)
    ├── utils.js           (shared helpers)
    ├── exportEngine.js    (CSV/XLSX export of filtered data)
    ├── persistence.js     (optional browser-only dataset persistence)
    ├── import/            (excelReader, csvReader, columnDetector, sheetDetector)
    ├── processing/        (cleaner, classifier, statusEngine, gpMapper, divisionMapper,
    │                        agingEngine, repeatEngine, index.js orchestrator)
    ├── analytics/         (kpiEngine, geographyEngine, trendEngine, assignmentEngine, qualityEngine)
    ├── views/              (login, dashboard, issues, geography, repeated, aging, trends,
    │                        assignment, quality, rawRecords, masterData, import, shared)
    └── components/         (sidebar, header, filters, kpiCards, charts, tables, modal,
                              ticketDrawer, breadcrumbs, toast)
```

`data/gp_master.json` and `data/division_mapping.json` are **permanent master data**. They are only ever changed through the dedicated "Master Data / Settings" screen (session-only override) or by replacing the files on the server — never by a normal issue-data import.

---

## 2. Running locally

Because the app uses `fetch()` to load the master data JSON files and ES modules, it must be served over HTTP — opening `index.html` directly via `file://` will not work (browsers block `fetch` and module loading from the local filesystem).

From the `eswathu-command-center` folder, run any static server, for example:

```bash
python3 -m http.server 8080
# then open http://localhost:8080/index.html
```

or with Node:

```bash
npx serve .
```

**Browser requirements:** a current version of Chrome, Edge, Firefox, or Safari with JavaScript enabled. No build step, package manager, or server-side runtime is required.

---

## 3. Deploying to Hostinger

1. Log in to Hostinger's **File Manager** (or connect via FTP/SFTP).
2. Upload the entire contents of the `eswathu-command-center` folder into `public_html` (or a subfolder, e.g. `public_html/eswathu`) — keep the folder structure intact (`css/`, `js/`, `data/` alongside `index.html`).
3. No build step is required — this is a fully static site.
4. Visit `https://yourdomain.com/` (or `https://yourdomain.com/eswathu/`) — the dashboard loads directly.
5. The app pulls Bootstrap 5, Bootstrap Icons, Chart.js, and SheetJS from public CDNs (`jsdelivr.net`) at load time — no local installation of these libraries is needed, but the hosting environment must allow outbound requests to those CDNs from the visitor's browser (this is normal for any public website).

---

## 4. Importing issue data

1. Click **Import Latest Data** (header button, or the sidebar "Data → Import Latest Data" link).
2. Drag & drop, or click to select, an `.xlsx`, `.xls`, or `.csv` export of the issue tracker.
3. The app auto-detects the header row and maps columns using name aliases (case/spacing/punctuation-insensitive) — column order is never assumed. If a required field (Ticket ID, Summary, Status, Raised Date) cannot be identified, processing stops with a clear error naming the missing field(s) rather than producing misleading results.
4. Review the column mapping and the 8-row preview, then click **Process Data**.
5. The import summary shows records loaded, unique tickets, Technical/Administrative split, Open/Closed split, repeated issues, unmapped GP codes, and data-quality warnings.
6. Click **Open Dashboard**. The new dataset **replaces** the current issue dataset — it is never merged or appended, and permanent master data is never touched.

The latest imported dataset is optionally remembered in this browser only (`localStorage`, not embedded in the site files), so it survives a page reload via the **Reload Latest Dataset** button on the empty-dashboard state. **Clear Current Dataset** (Master Data / Settings page) removes it from both the current session and this browser.

### Supported file formats
`.xlsx`, `.xls`, `.csv` (UTF-8, with or without a BOM; quoted fields with embedded commas/newlines are handled).

---

## 5. Updating master data

Master data (`gp_master.json`, `division_mapping.json`) is **never** replaced by a normal issue-data import.

- **Permanent update (affects everyone):** replace the JSON files in `data/` on the server and re-deploy. Schemas:
  - `gp_master.json`: array of `{ "gp_code": "1501001003", "gp_name": "KAKANUR", "taluk": "BADAMI", "district": "BAGALKOTE", ... }`.
  - `division_mapping.json`: `{ "mappings": [ { "category": "BAGALKOTE", "division": "BELAGAVI" }, ... ] }`.
- **Session-only override (for testing a correction before rolling it out):** go to **Master Data / Settings** and upload a replacement JSON file. This only affects your current browser session and automatically reprocesses the current dataset against the new master data.

The Master Data / Settings page shows GP master record count, division mapping record count, invalid GP master records, and the unmapped-GP-code count for the current dataset.

---

## 5A. Login & access levels

The app is gated by a login screen (`js/views/login.js`, `js/auth.js`). Accounts, roles and division scoping come from **`data/users.json`**, which is generated from `users.xlsx` (username, password, role, division). To add, remove, or change a user's password, edit `users.xlsx` and regenerate `data/users.json` (password hashes only — plaintext passwords are never shipped in the app files).

**Roles:**
- **SUPER_ADMIN** (`Admin`) — full access: every view, every division's data, Master Data / Settings, import.
- **DIVISION** (the `PMU_TEAM_*` accounts) — the Division filter is locked to that account's assigned division everywhere in the app (dashboard, charts, issue lists, geography drill-down, exports, etc.) and cannot be changed or cleared. The **Master Data / Settings** page and the **Import Latest Data** action are both hidden and blocked for this role (Super Admin only) — a Division account only ever views whatever the Super Admin most recently imported.

Sessions persist in this browser (`localStorage`) until **Logout** (header button) is clicked, so a user does not need to sign in again on every page reload. The imported issue dataset is stored the same way, in this browser, keyed separately from the session — so it survives logout/login and is shared by every account signed in on this browser, staying in place until the Super Admin imports a new file.

**⚠️ Important security note:** this is a fully static, client-side site with no backend server or database. The login check (and the division-scoping it enforces) runs entirely in the visitor's own browser against a shipped, hashed user list. It is a practical **access gate** for trusted office/field use — it stops casual wandering into another division's data and shows who is using the tool — but it is **not** cryptographic security against a technically sophisticated user: anyone who opens browser dev tools could inspect `data/users.json`'s hashes, or in principle write a fake session directly into `localStorage` to bypass the screen, since there is no server to validate it. If this tool is ever exposed to untrusted users or the internet at large, genuine access control would require a real backend with server-side authentication.

---

## 6. Business rules implemented (deterministic & documented)

These rules were derived from `EXCEL DASHBOARD.md` and validated against `PMU_TEAM_1.xlsx`, reproducing the stated baseline **exactly** (580 total / 569 Technical / 11 Administrative / 433 Open-Active / 147 Closed-Resolved / 214 Repeated / 1 Unmapped GP code).

- **Issue Type** (`js/processing/classifier.js`): Administrative only if the summary matches "survey" + an update/change/correct action word, OR "owner" + "name" + an update/change/correct action word. Everything else is Technical.
- **Status Group** (`js/processing/statusEngine.js`): any original status containing "resolved" or "closed" → *Closed / Resolved*; everything else → *Open / Active*. Original Status is always preserved separately.
- **GP Mapping** (`js/processing/gpMapper.js`): for GP-level logins (LoginID starting with `pdo`/`gpsec`/`gp_`), the final 10 digits are extracted and matched against `gp_master.json` to derive GP → Taluk. Non-GP logins (district/state-level accounts) are marked *Not Applicable* rather than *Unmapped*, since they do not represent a Gram Panchayat.
- **Division/District Mapping** (`js/processing/divisionMapper.js`): the source "Category" field carries the District name directly; Division is looked up from `division_mapping.json`.
- **Aging** (`js/processing/agingEngine.js`): open tickets only, buckets 0–7 / 8–15 / 16–30 / 31–60 / 61–90 / 90+ days from Raised Date to today.
- **Repeat Detection** (`js/processing/repeatEngine.js`): summaries are normalized (lowercase, non `[a-z0-9]` characters stripped, whitespace collapsed); two or more tickets sharing an identical normalized summary form a repeat group. This is a deliberately conservative, exact-match rule — not keyword similarity. **Known, documented limitation:** normalization strips non-ASCII characters, so tickets written entirely in a non-Latin script (e.g. Kannada) normalize to an empty string and are grouped as a "repeat" cluster with each other even though their text differs. This mirrors the validated reconciliation baseline; such records are separately flagged under Data Quality as "Non-Latin / unclassifiable summary text" so they stay visible rather than silently misrepresented.

If a future dataset's `Reporter`/`LoginID` values use a different GP-level prefix convention, add it to `GP_LEVEL_PREFIXES` in `js/processing/gpMapper.js`.

---

## 7. Validation results (PMU_TEAM_1.xlsx)

Confirmed both by a standalone Node harness against the processing modules and end-to-end in a real browser via the Import Center:

| Metric | Result | Expected |
|---|---|---|
| Total records | 580 | 580 |
| Unique tickets | 580 | 580 |
| Technical | 569 | 569 |
| Administrative | 11 | 11 |
| Open / Active | 433 | 433 |
| Closed / Resolved | 147 | 147 |
| Repeated | 214 | 214 |
| Unmapped GP codes | 1 | 1 |
| Technical + Administrative = Total | ✓ | — |
| Open + Closed = Total | ✓ | — |

Data-quality summary on this dataset: 21 records with no usable Category (Division/District unavailable), 123 records from non-GP-level logins (no Taluk/GP), 1 unmapped GP code, 39 records with blank/non-Latin summaries — all surfaced on the **Data Quality** page with drill-down to affected tickets.

---

## 8. Troubleshooting

| Symptom | Cause / Fix |
|---|---|
| Blank page / "Master data unavailable" toast | The app was opened via `file://` instead of a local HTTP server, so `fetch()` for `data/*.json` failed. Serve it over HTTP (see §2). |
| Import stops with "Required column(s) could not be identified" | The uploaded file is missing a column the app can recognize as Ticket ID, Summary, Status, or Raised Date. Check the header row / add a supported alias in `js/import/columnDetector.js`. |
| GP/Taluk shows blank for many rows | Those rows' LoginID does not start with a recognized GP-level prefix (e.g. they're district/state-level accounts) — this is expected and shown as "Not Applicable", not an error. |
| Numbers don't match your own reconciliation | Check the **Data Quality** page first — most discrepancies trace back to missing Category, non-GP logins, or malformed dates. The processing rules are documented in §6; do not force numbers by editing source data. |
| Charts don't render | Check your network can reach `cdn.jsdelivr.net` (Bootstrap/Chart.js/SheetJS are loaded from there). |

---

## 9. What's intentionally out of scope for V1

Per the specification, this is a client-side-only V1: no backend, no database, no server-side authentication, no automatic historical data accumulation across imports (each import replaces the current dataset). Browser persistence (§44) is optional and best-effort.
#   e s w a t h u i t  
 #   e s w a t h u i t  
 #   e s w a t h u i t  
 