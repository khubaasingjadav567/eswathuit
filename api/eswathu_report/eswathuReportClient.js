/**
 * Zero-dependency ES Module client for the eSwathu Core Report API.
 * Works directly in browsers (CORS: Access-Control-Allow-Origin: *) and Node.js 20+.
 *
 * Base URL: https://eswathu.karnataka.gov.in/eswathu_report_api/api
 */

export const DEFAULT_BASE_URL = 'https://eswathu.karnataka.gov.in/eswathu_report_api/api';

/**
 * @param {Record<string, string | number | boolean | null | undefined>} params
 * @returns {string}
 */
function toQuery(params = {}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      qs.set(key, String(value));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

/**
 * @param {string} baseUrl
 * @param {string} path
 * @param {Record<string, any>} [params]
 * @param {typeof fetch} [fetchImpl]
 */
async function getJson(baseUrl, path, params = {}, fetchImpl = fetch) {
  const url = `${baseUrl}${path}${toQuery(params)}`;
  const res = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`eSwathu API ${res.status} for ${path}: ${res.statusText}`);
  }
  return res.json();
}

/**
 * @param {string} baseUrl
 * @param {string} path
 * @param {Record<string, any>} [params]
 * @param {typeof fetch} [fetchImpl]
 */
async function getBlob(baseUrl, path, params = {}, fetchImpl = fetch) {
  const url = `${baseUrl}${path}${toQuery(params)}`;
  const res = await fetchImpl(url);
  if (!res.ok) {
    throw new Error(`eSwathu export ${res.status} for ${path}: ${res.statusText}`);
  }
  return res.blob();
}

/**
 * Create a client for a pendency report endpoint family (/pendency, /report12, /report13).
 * @param {string} baseUrl
 * @param {string} prefix
 * @param {typeof fetch} fetchImpl
 */
function createPendencyClient(baseUrl, prefix, fetchImpl) {
  return {
    summary: (f = {}) => getJson(baseUrl, `${prefix}/summary`, f, fetchImpl),
    districts: (f = {}) => getJson(baseUrl, `${prefix}/districts`, f, fetchImpl),
    blocks: (f = {}) => getJson(baseUrl, `${prefix}/blocks`, f, fetchImpl),
    gps: (f = {}) => getJson(baseUrl, `${prefix}/gps`, f, fetchImpl),
    applications: (f = {}) => getJson(baseUrl, `${prefix}/applications`, f, fetchImpl),
    exportDistrictsBlob: (f = {}) => getBlob(baseUrl, `${prefix}/export/districts`, f, fetchImpl),
    exportBlocksBlob: (f = {}) => getBlob(baseUrl, `${prefix}/export/blocks`, f, fetchImpl),
    exportGpsBlob: (f = {}) => getBlob(baseUrl, `${prefix}/export/gps`, f, fetchImpl),
    exportApplicationsBlob: (f = {}) => getBlob(baseUrl, `${prefix}/export/applications`, f, fetchImpl),
    exportUrl: (kind, f = {}) => `${baseUrl}${prefix}/export/${kind}${toQuery(f)}`,
  };
}

/**
 * Create a client for a property status report (/report17, /report18, /report19).
 * @param {string} baseUrl
 * @param {string} prefix
 * @param {typeof fetch} fetchImpl
 */
function createStatusClient(baseUrl, prefix, fetchImpl) {
  return {
    geo: (f = {}) => getJson(baseUrl, `${prefix}/geo`, f, fetchImpl),
    properties: (f = {}) => getJson(baseUrl, `${prefix}/properties`, f, fetchImpl),
    exportGeoBlob: (f = {}) => getBlob(baseUrl, `${prefix}/export/geo`, f, fetchImpl),
    exportPropertiesBlob: (f = {}) => getBlob(baseUrl, `${prefix}/export/properties`, f, fetchImpl),
    exportUrl: (kind, f = {}) => `${baseUrl}${prefix}/export/${kind}${toQuery(f)}`,
  };
}

/**
 * Create a full eSwathu Core Report API client.
 * @param {{ baseUrl?: string, fetchImpl?: typeof fetch }} [options]
 */
export function createESWathuReportClient({ baseUrl = DEFAULT_BASE_URL, fetchImpl = fetch } = {}) {
  const base = baseUrl.replace(/\/$/, '');
  const pendency = createPendencyClient(base, '/pendency', fetchImpl);

  return {
    baseUrl: base,

    // Master Data
    masterData: {
      divisions: () => getJson(base, '/master-data/divisions', {}, fetchImpl),
      districts: () => getJson(base, '/master-data/districts', {}, fetchImpl),
      blocks: (districtCode) => getJson(base, '/master-data/blocks', { districtCode }, fetchImpl),
      gramPanchayats: (districtCode, blockCode) =>
        getJson(base, '/master-data/gram-panchayats', { districtCode, blockCode }, fetchImpl),
      transactionTypes: () => getJson(base, '/master-data/transaction-types', {}, fetchImpl),
    },

    // Report 1 (hidden in UI), Report 12 (before 17-10-2025), Report 13 (after 17-10-2025)
    pendency,
    report1: pendency,
    report12: createPendencyClient(base, '/report12', fetchImpl),
    report13: createPendencyClient(base, '/report13', fetchImpl),

    // Report 2 (also powers Report 3)
    report2: {
      summary: (f = {}) => getJson(base, '/report2/summary', f, fetchImpl),
      districts: (f = {}) => getJson(base, '/report2/districts', f, fetchImpl),
      blocks: (f = {}) => getJson(base, '/report2/blocks', f, fetchImpl),
      gps: (f = {}) => getJson(base, '/report2/gps', f, fetchImpl),
      properties: (f = {}) => getJson(base, '/report2/properties', f, fetchImpl),
      async districtReceivedVsDisposed() {
        const rows = await getJson(base, '/report2/districts', {}, fetchImpl);
        const map = new Map();
        for (const row of rows) {
          const code = row.geoCode ?? '(unresolved)';
          const existing = map.get(code);
          if (existing) {
            existing.received += row.received;
            existing.approved += row.approved;
          } else {
            map.set(code, {
              districtCode: code,
              districtName: row.geoName ?? '(Unresolved)',
              received: row.received,
              approved: row.approved,
            });
          }
        }
        return [...map.values()];
      },
      exportUrl: (kind, f = {}) => `${base}/report2/export/${kind}${toQuery(f)}`,
    },

    // Report 4: District-wise Performance
    report4: {
      districts: (districtCode) => getJson(base, '/report4/districts', { districtCode }, fetchImpl),
      blocks: (districtCode) => getJson(base, '/report4/blocks', { districtCode }, fetchImpl),
    },

    // Report 5: Executive Dashboard (hidden in UI)
    report5: {
      dashboard: (fromDate, toDate) => getJson(base, '/report5/dashboard', { fromDate, toDate }, fetchImpl),
    },

    // Report 6: Monthly Trend (hidden in UI)
    report6: {
      monthlyTrend: (f) => getJson(base, '/report6/monthly-trend', f, fetchImpl),
    },

    // Report 7: Workflow Funnel (hidden in UI)
    report7: {
      dashboard: (fromDate, toDate) => getJson(base, '/report7/dashboard', { fromDate, toDate }, fetchImpl),
    },

    // Report 8: District-wise Pendency at EO Login
    report8: {
      districts: () => getJson(base, '/report8/districts', {}, fetchImpl),
      exportDistrictsBlob: () => getBlob(base, '/report8/export/districts', {}, fetchImpl),
      exportDistrictsUrl: () => `${base}/report8/export/districts`,
    },

    // Report 10: 11A / 11B Approved Property Count
    report10: {
      divisions: () => getJson(base, '/report10/divisions', {}, fetchImpl),
      gpBreakdown: (divisionCode) => getJson(base, `/report10/gp/${divisionCode}`, {}, fetchImpl),
      exportGpUrl: (divisionCode) => `${base}/report10/export/gp/${divisionCode}`,
    },

    // Report 11: Layout Properties Report
    report11: {
      geo: (f) => getJson(base, '/report11/geo', f, fetchImpl),
      layouts: (f) => getJson(base, '/report11/layouts', f, fetchImpl),
      exportGeoUrl: (f) => `${base}/report11/export/geo${toQuery(f)}`,
      exportLayoutsUrl: (f) => `${base}/report11/export/layouts${toQuery(f)}`,
    },

    // Report 17 (11B), Report 18 (Gramathana), Report 19 (11A)
    report17: createStatusClient(base, '/report17', fetchImpl),
    report18: createStatusClient(base, '/report18', fetchImpl),
    report19: createStatusClient(base, '/report19', fetchImpl),

    // Report 20: Bhu-Guarantee Progress Report
    report20: {
      report: (districtCode) => getJson(base, '/report20', { districtCode }, fetchImpl),
      geo: (f) => getJson(base, '/report20/geo', f, fetchImpl),
      properties: (f) => getJson(base, '/report20/properties', f, fetchImpl),
      exportUrl: (f = {}) => `${base}/report20/export${toQuery(f)}`,
      exportGeoUrl: (f) => `${base}/report20/export/geo${toQuery(f)}`,
      exportPropertiesUrl: (f) => `${base}/report20/export/properties${toQuery(f)}`,
    },

    // Report 21: Bhu-Guarantee District-wise Progress Report
    report21: {
      geo: (f = {}) => getJson(base, '/report21/geo', f, fetchImpl),
      properties: (f) => getJson(base, '/report21/properties', f, fetchImpl),
      exportGeoUrl: (f = {}) => `${base}/report21/export/geo${toQuery(f)}`,
      exportPropertiesUrl: (f) => `${base}/report21/export/properties${toQuery(f)}`,
    },

    // Report 22: BSK Report
    report22: {
      geo: (f = {}) => getJson(base, '/report22/geo', f, fetchImpl),
      properties: (f) => getJson(base, '/report22/properties', f, fetchImpl),
      exportGeoUrl: (f = {}) => `${base}/report22/export/geo${toQuery(f)}`,
      exportPropertiesUrl: (f) => `${base}/report22/export/properties${toQuery(f)}`,
    },
  };
}
