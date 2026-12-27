// ==========================================================================
// Shared helpers for eSwathu Core Reports (Report_21 and future reports).
// Keeps role-scoping, district/division mapping, formatting, Chart.js
// cleanup, and Excel export reusable across every added report.
// ==========================================================================

import { lockedDivisionFor, lockedDistrictFor } from '../../auth.js?v=20260917a';
import { escapeHtml } from '../../utils.js?v=20260917a';

export const DIVISION_CODE_BY_NAME = {
  BENGALURU: 1,
  MYSURU: 2,
  BELAGAVI: 3,
  KALABURAGI: 4,
};

// Verified live from /report8/districts (English names matching /report21/geo)
export const DISTRICT_META_FALLBACK = {
  '1501': { name: 'BAGALKOTE', divisionName: 'BELAGAVI', divisionCode: 3 },
  '1502': { name: 'BENGALURU', divisionName: 'BENGALURU', divisionCode: 1 },
  '1503': { name: 'BENGALURU RURAL', divisionName: 'BENGALURU', divisionCode: 1 },
  '1504': { name: 'BELAGAVI', divisionName: 'BELAGAVI', divisionCode: 3 },
  '1505': { name: 'BALLARI', divisionName: 'KALABURAGI', divisionCode: 4 },
  '1506': { name: 'BIDAR', divisionName: 'KALABURAGI', divisionCode: 4 },
  '1507': { name: 'VIJAYAPURA', divisionName: 'BELAGAVI', divisionCode: 3 },
  '1508': { name: 'CHAMARAJANAGARA', divisionName: 'MYSURU', divisionCode: 2 },
  '1509': { name: 'CHIKKAMAGALURU', divisionName: 'MYSURU', divisionCode: 2 },
  '1510': { name: 'CHITRADURGA', divisionName: 'BENGALURU', divisionCode: 1 },
  '1511': { name: 'DAKSHINA KANNADA', divisionName: 'MYSURU', divisionCode: 2 },
  '1512': { name: 'DAVANAGERE', divisionName: 'BENGALURU', divisionCode: 1 },
  '1513': { name: 'DHARWAR', divisionName: 'BELAGAVI', divisionCode: 3 },
  '1514': { name: 'GADAG', divisionName: 'BELAGAVI', divisionCode: 3 },
  '1515': { name: 'KALABURAGI', divisionName: 'KALABURAGI', divisionCode: 4 },
  '1516': { name: 'HASSAN', divisionName: 'MYSURU', divisionCode: 2 },
  '1517': { name: 'HAVERI', divisionName: 'BELAGAVI', divisionCode: 3 },
  '1518': { name: 'KODAGU', divisionName: 'MYSURU', divisionCode: 2 },
  '1519': { name: 'KOLAR', divisionName: 'BENGALURU', divisionCode: 1 },
  '1520': { name: 'KOPPAL', divisionName: 'KALABURAGI', divisionCode: 4 },
  '1521': { name: 'MANDYA', divisionName: 'MYSURU', divisionCode: 2 },
  '1522': { name: 'MYSURU', divisionName: 'MYSURU', divisionCode: 2 },
  '1523': { name: 'RAICHUR', divisionName: 'KALABURAGI', divisionCode: 4 },
  '1524': { name: 'SHIVAMOGGA', divisionName: 'BENGALURU', divisionCode: 1 },
  '1525': { name: 'TUMAKURU', divisionName: 'BENGALURU', divisionCode: 1 },
  '1526': { name: 'UDUPI', divisionName: 'MYSURU', divisionCode: 2 },
  '1527': { name: 'UTTARA KANNADA', divisionName: 'BELAGAVI', divisionCode: 3 },
  '1528': { name: 'CHIKKABALLAPURA', divisionName: 'BENGALURU', divisionCode: 1 },
  '1529': { name: 'BENGALURU SOUTH', divisionName: 'BENGALURU', divisionCode: 1 },
  '1530': { name: 'YADGIR', divisionName: 'KALABURAGI', divisionCode: 4 },
  '1531': { name: 'VIJAYANAGAR', divisionName: 'KALABURAGI', divisionCode: 4 },
};

// Normalize district/division spelling variations between users.json and API responses
const DISTRICT_ALIASES = {
  DHARWAD: 'DHARWAR',
  RAMANAGARA: 'BENGALURU SOUTH',
  RAMANAGARAM: 'BENGALURU SOUTH',
  BANGALORE: 'BENGALURU',
  'BANGALORE URBAN': 'BENGALURU',
  'BENGALURU URBAN': 'BENGALURU',
  'BANGALORE RURAL': 'BENGALURU RURAL',
  BELLARY: 'BALLARI',
  GULBARGA: 'KALABURAGI',
  BELGAUM: 'BELAGAVI',
  MYSORE: 'MYSURU',
  BIJAPUR: 'VIJAYAPURA',
  SHIMOGA: 'SHIVAMOGGA',
  TUMKUR: 'TUMAKURU',
  CHIKMAGALUR: 'CHIKKAMAGALURU',
  VIJAYANAGARA: 'VIJAYANAGAR',
  CHAMARAJANAGAR: 'CHAMARAJANAGARA',
  YADAGIRI: 'YADGIR',
  BAGALKOT: 'BAGALKOTE',
  CHICKBALLAPUR: 'CHIKKABALLAPURA',
  CHIKBALLAPURA: 'CHIKKABALLAPURA',
  KARWAR: 'UTTARA KANNADA',
  MANGALORE: 'DAKSHINA KANNADA',
  MADIKERI: 'KODAGU',
  DAVANGERE: 'DAVANAGERE',
};

const DIVISION_ALIASES = {
  BANGALORE: 'BENGALURU',
  MYSORE: 'MYSURU',
  BELGAUM: 'BELAGAVI',
  GULBARGA: 'KALABURAGI',
};

export function normalizeDivisionName(raw) {
  const key = String(raw ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  return DIVISION_ALIASES[key] || key;
}

export function normalizeDistrictName(raw) {
  const key = String(raw ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  return DISTRICT_ALIASES[key] || key;
}

export function districtDivisionInfo(geoCode, geoName, liveDistrictMetaMap = null) {
  const code = String(geoCode ?? '');
  if (liveDistrictMetaMap && liveDistrictMetaMap.has(code)) {
    return liveDistrictMetaMap.get(code);
  }
  if (DISTRICT_META_FALLBACK[code]) {
    return DISTRICT_META_FALLBACK[code];
  }
  const norm = normalizeDistrictName(geoName);
  for (const [k, v] of Object.entries(DISTRICT_META_FALLBACK)) {
    if (normalizeDistrictName(v.name) === norm) return v;
  }
  return { name: String(geoName ?? ''), divisionName: '', divisionCode: null };
}

/**
 * Determine role-based lock scope for eSwathu Core Reports.
 * Returns { role, lockedDivision, lockedDivisionCode, lockedDistrict, lockedDistrictCode, allowedDistrictCodes }.
 */
export function resolveCoreReportScope(session, districts = [], liveDistrictMetaMap = null) {
  const rawDiv = lockedDivisionFor(session);
  const rawDist = lockedDistrictFor(session);

  if (rawDist) {
    const targetNorm = normalizeDistrictName(rawDist);
    // Also support numeric code inside session.district if ever configured
    const match = districts.find(
      (d) => String(d.geoCode) === String(rawDist).trim() || normalizeDistrictName(d.geoName) === targetNorm
    );
    const meta = match ? districtDivisionInfo(match.geoCode, match.geoName, liveDistrictMetaMap) : null;
    return {
      isSuperAdmin: false,
      isDivisionLocked: false,
      isDistrictLocked: true,
      lockedDivision: meta?.divisionName || null,
      lockedDivisionCode: meta?.divisionCode || null,
      lockedDistrict: match ? match.geoName : rawDist,
      lockedDistrictCode: match ? String(match.geoCode) : null,
      allowedDistrictCodes: match ? new Set([String(match.geoCode)]) : new Set(),
      warning: match ? null : `Could not match your assigned district "${rawDist}" to a Report_21 district.`,
    };
  }

  if (rawDiv) {
    const divNorm = normalizeDivisionName(rawDiv);
    const divCode = DIVISION_CODE_BY_NAME[divNorm] || null;
    const allowed = new Set();
    for (const d of districts) {
      const meta = districtDivisionInfo(d.geoCode, d.geoName, liveDistrictMetaMap);
      if (normalizeDivisionName(meta.divisionName) === divNorm) {
        allowed.add(String(d.geoCode));
      }
    }
    return {
      isSuperAdmin: false,
      isDivisionLocked: true,
      isDistrictLocked: false,
      lockedDivision: divNorm,
      lockedDivisionCode: divCode,
      lockedDistrict: null,
      lockedDistrictCode: null,
      allowedDistrictCodes: allowed,
      warning: allowed.size ? null : `Could not match your assigned division "${rawDiv}" to Report_21 districts.`,
    };
  }

  return {
    isSuperAdmin: true,
    isDivisionLocked: false,
    isDistrictLocked: false,
    lockedDivision: null,
    lockedDivisionCode: null,
    lockedDistrict: null,
    lockedDistrictCode: null,
    allowedDistrictCodes: null, // null = unrestricted
    warning: null,
  };
}

export function fmtNum(n) {
  const num = Number(n ?? 0);
  return Number.isFinite(num) ? num.toLocaleString('en-IN') : '0';
}

export function fmtDateDMY(isoOrDate) {
  if (!isoOrDate) return '—';
  const s = String(isoOrDate).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return escapeHtml(s);
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function toIsoDay(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

export function isDayInRange(isoDay, fromDate, toDate) {
  if (!isoDay) return false;
  if (fromDate && isoDay < fromDate) return false;
  if (toDate && isoDay > toDate) return false;
  return true;
}

export function exportRowsToXlsx(rows, filename) {
  if (!window.XLSX) {
    throw new Error('SheetJS (XLSX) library is not loaded.');
  }
  const wb = window.XLSX.utils.book_new();
  const ws = window.XLSX.utils.json_to_sheet(rows);
  window.XLSX.utils.book_append_sheet(wb, ws, 'Report');
  window.XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function destroyCharts(chartList) {
  while (chartList.length) {
    const ch = chartList.pop();
    try { ch?.destroy?.(); } catch { /* ignore */ }
  }
}

export function renderCoreReportBreadcrumbs(items) {
  return `
    <nav class="cr-breadcrumbs" aria-label="Drill-down navigation">
      ${items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        if (isLast || !item.action) {
          return `<span class="cr-crumb-current">${escapeHtml(item.label)}</span>`;
        }
        return `<button type="button" class="cr-crumb-link" data-crumb-idx="${idx}">${escapeHtml(item.label)}</button><span class="cr-crumb-sep"><i class="bi bi-chevron-right"></i></span>`;
      }).join('')}
    </nav>
  `;
}

export function loadingBlock(message = 'Loading live data from eSwathu…') {
  return `
    <div class="cr-state-box">
      <div class="spinner-border spinner-border-sm text-primary" role="status"></div>
      <span>${escapeHtml(message)}</span>
    </div>
  `;
}

export function errorBlock(message) {
  return `
    <div class="cr-error-box" role="alert">
      <i class="bi bi-exclamation-triangle-fill"></i>
      <span>${escapeHtml(message)}</span>
    </div>
  `;
}
