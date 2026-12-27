# eSwathu Core Report API Client

Reverse-engineered client for `https://eswathu.karnataka.gov.in/eswathu_core_report/`.

- **Base URL:** `https://eswathu.karnataka.gov.in/eswathu_report_api/api`
- **Auth:** None (public endpoints; no API keys, cookies, CSRF tokens, or CAPTCHAs required)
- **CORS:** `Access-Control-Allow-Origin: *` (callable directly from browsers as well as backend scripts)
- **Dependencies:** Zero (Python uses stdlib `urllib`; JS uses standard `fetch`)

## Files

- [eswathu_report_client.py](eswathu_report_client.py) — Typed Python 3.11+ client + CLI
- [eswathuReportClient.js](eswathuReportClient.js) — Zero-dependency ES Module client for browsers & Node 20+

## Quick Start

### Python

```python
from api.eswathu_report.eswathu_report_client import ESWathuReportClient

client = ESWathuReportClient()
divisions = client.get_divisions()
summary = client.report2.summary()
eo_pendency = client.report8_districts()
bsk = client.report22_geo(division_code=1)

# Export Excel / PDF
client.report8_export_districts("report8.xlsx")
client.report22_export_geo("bsk.pdf", format="pdf", division_code=1)
```

### Python CLI

```bash
python api/eswathu_report/eswathu_report_client.py divisions
python api/eswathu_report/eswathu_report_client.py districts
python api/eswathu_report/eswathu_report_client.py report2-summary
python api/eswathu_report/eswathu_report_client.py report4-districts
python api/eswathu_report/eswathu_report_client.py report8-districts
python api/eswathu_report/eswathu_report_client.py report10-divisions
python api/eswathu_report/eswathu_report_client.py report21-geo
python api/eswathu_report/eswathu_report_client.py report22-geo --division-code 1
python api/eswathu_report/eswathu_report_client.py report8-export --out report8.xlsx
```

### JavaScript / Browser / Node 20+

```js
import { createESWathuReportClient } from './api/eswathu_report/eswathuReportClient.js';

const api = createESWathuReportClient();
const districts = await api.masterData.districts();
const perf = await api.report4.districts();
const trend = await api.report6.monthlyTrend({ fromDate: '2026-01-01', toDate: '2026-12-27' });
const bsk = await api.report22.geo({ divisionCode: 1 });
```

## Endpoint Reference

### Master Data
| Method | Endpoint | Query Params |
|---|---|---|
| `GET` | `/master-data/divisions` | — |
| `GET` | `/master-data/districts` | — |
| `GET` | `/master-data/blocks` | `districtCode` |
| `GET` | `/master-data/gram-panchayats` | `districtCode`, `blockCode` |
| `GET` | `/master-data/transaction-types` | — |

### Reports
| Report | Prefix / Endpoint | Notes |
|---|---|---|
| Report 1 (hidden) | `/pendency/{summary,districts,blocks,gps,applications}` | Exports at `/pendency/export/{districts,blocks,gps,applications}` |
| Report 2 | `/report2/{summary,districts,blocks,gps,properties}` | Exports at `/report2/export/{districts,blocks,gps,properties}`; `split=true` splits before/after 01-12-2025 |
| Report 3 | Derived client-side from `/report2/districts` | `districtReceivedVsDisposed()` / `district_received_vs_disposed()` |
| Report 4 | `/report4/{districts,blocks}` | Optional `districtCode` |
| Report 5 (hidden) | `/report5/dashboard` | `fromDate`, `toDate` |
| Report 6 (hidden) | `/report6/monthly-trend` | `fromDate`, `toDate`, optional geo codes & `transactionType` |
| Report 7 (hidden) | `/report7/dashboard` | `fromDate`, `toDate` |
| Report 8 | `/report8/districts`, `/report8/export/districts` | EO Login pendency (XLSX export) |
| Report 10 | `/report10/divisions`, `/report10/gp/{divisionCode}`, `/report10/export/gp/{divisionCode}` | 11A / 11B approved counts |
| Report 11 | `/report11/{geo,layouts}`, `/report11/export/{geo,layouts}` | `fromDate`, `toDate`, optional geo codes |
| Report 12 | `/report12/{summary,districts,blocks,gps,applications}` | Applications before 17-10-2025 (+ XLSX exports) |
| Report 13 | `/report13/{summary,districts,blocks,gps,applications}` | Applications on/after 17-10-2025 (+ XLSX exports) |
| Report 17 | `/report17/{geo,properties}`, `/report17/export/{geo,properties}` | 11B status report (`column`, `period`: `before`\|`after`) |
| Report 18 | `/report18/{geo,properties}`, `/report18/export/{geo,properties}` | Gramathana status report |
| Report 19 | `/report19/{geo,properties}`, `/report19/export/{geo,properties}` | 11A status report |
| Report 20 | `/report20`, `/report20/geo`, `/report20/properties` | Bhu-Guarantee progress (+ XLSX exports; `date`, `group`, `column`) |
| Report 21 | `/report21/geo`, `/report21/properties` | Bhu-Guarantee district-wise progress (+ XLSX exports) |
| Report 22 | `/report22/geo`, `/report22/properties` | BSK Report (`column`: `received`\|`approved`\|`printed`\|`reprinted`, `format`: `xlsx`\|`pdf`) |

### Common Filter Values
- **`propertyFormLabel`**: `11A`, `11B`
- **`stageKey`** (Report 1/12/13): `GPSEC`, `DISHANK`, `MOJINI`, `PDO`, `EO`, `PDO_AFTER_EO`, `CITIZEN`, `UNASSIGNED` (varies by live data)
- **`period`** (Report 17/18/19): `before`, `after` (cutoff: 01-12-2025)
- **`group`** (Report 20/21): `gramathana`, `form11A`, `form11B`, `total`
- **`column`** (Report 20/21): `received`, `approvedNew`, `approvedOld`, `rejectedNew`, `inProgress`
- **`column`** (Report 22): `received`, `approved`, `printed`, `reprinted`
- **`format`** (Report 22 exports): `xlsx`, `pdf`

## Notes & Caveats
- Master data names (`/master-data/divisions`, `/districts`, `/blocks`) are returned in **Kannada**, while report geo names are returned in **English**.
- Unfiltered `GET /report17/geo` can time out on the server (>20s). Prefer passing `districtCode` or using a generous timeout (clients default to 60s in Python).
- `report22/geo` supports `divisionCode`, `districtCode`, and `gpCode` drill-downs.
- These are live Government of Karnataka endpoints — be respectful with request volume and avoid unnecessary polling.
