// ==========================================================================
// Central application state (single source of truth) with a lightweight
// pub-sub mechanism. All views derive from this state; nothing else keeps
// its own copy of the dataset.
// ==========================================================================

const listeners = new Set();

const state = {
  // --- Permanent master data (never replaced by issue-data import) ---
  masterData: {
    gpMaster: [],            // [{gp_code, gp_name, taluk, taluk_code, district, district_code}]
    gpByCode: new Map(),     // gp_code -> record
    divisionMapping: [],     // [{category, division}]
    categoryToDivision: new Map(), // UPPER(category) -> UPPER(division)
    // ADDED 2026-09-17: live-crawled village->GP map (data/village_master.json,
    // built by the eswathu-live-sync project's cron/crawl_village_master.php).
    // Empty Map here is the correct default before loadMasterData() resolves
    // AND the correct steady state on a server that hasn't had a crawl run
    // yet — see gpMapper.js's mapGpFromLoginId() for how a miss/empty map
    // here falls through to the existing VILLAGE_GP_OVERRIDES/gpByCode chain.
    villageByCode: new Map(), // 13-digit village_code -> {gp_code, gp_name, taluk_name, district_name, ...}
    loaded: false,
    loadError: null,
  },

  // --- Current issue dataset (replaceable) ---
  rawDataset: [],            // untouched source rows (array of plain objects, original headers)
  processedDataset: [],      // array of processed ticket objects (see processing/*)
  columnMap: null,           // detected column mapping from last import
  importMeta: {
    filename: null,
    importedAt: null,
    sheetName: null,
    recordCount: 0,
    fileSize: null,
  },

  // --- Data quality summary computed at processing time ---
  dataQuality: null,

  // --- Live-sync health, reported by cron/sync_to_dashboard.php via
  //     api/report-sync-status.php after every run (success or
  //     failure). null until the first poll completes. See
  //     persistence.js's loadLiveSyncStatus() / app.js's
  //     pollForLiveDatasetUpdates(). Drives the Super-Admin-only
  //     "cookie expired" notification in the header bell.
  liveSyncStatus: null,

  // --- Filters ---
  filters: {
    division: '',
    district: '',
    taluk: '',
    gp: '',
    issueType: '',
    statusGroup: '',
    resolution: '',
    assignedTo: '',
    fromDate: '',
    toDate: '',
    month: '',
    year: '',
    search: '', // used by ticket workbench free-text search (not a "global" filter chip)
  },

  // --- UI / navigation ---
  route: { segments: ['dashboard'], query: {} },
  selectedTicketId: null,
  sidebarOpen: false,

  // --- Auth (see auth.js) ---
  session: null,          // { id, username, role, division, district, loginAt } or null when logged out
  users: [],              // [{ id, username, passwordHash, role, division, district }]
  usersLoaded: false,
  usersLoadError: null,

  // --- Derived (recomputed on demand, cached until dataset/filters change) ---
  _filteredCache: null,
  _filteredCacheKey: null,
};

export function getState() {
  return state;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  for (const fn of listeners) {
    try { fn(state); } catch (e) { console.error('[state] listener error', e); }
  }
}

export function setState(patch) {
  Object.assign(state, patch);
  invalidateFilterCache();
  notify();
}

export function setFilters(patch) {
  Object.assign(state.filters, patch);
  invalidateFilterCache();
  notify();
}

/** A DIVISION-role session locks the division filter — "Clear Filters" and
 *  a fresh login both fall back to that division rather than "All". */
function lockedDivision() {
  const s = state.session;
  if (!s || s.role !== 'DIVISION') return '';
  return s.division || '';
}

/** ADDED 2026-09-21: a DISTRICT-role session (e.g. a dpmu_{districtcode}
 *  login) locks the district filter the same way a DIVISION-role session
 *  locks the division filter — "Clear Filters" and a fresh login both fall
 *  back to that district rather than "All", so a district account only
 *  ever sees its own district's tickets, no matter what it does with the
 *  filter bar. Deliberately does not also lock `division` — the district
 *  lock alone already restricts getFilteredDataset() to that district. */
function lockedDistrict() {
  const s = state.session;
  if (!s || s.role !== 'DISTRICT') return '';
  return s.district || '';
}

export function clearFilters() {
  const r = state.route?.segments || [];
  const isIssues = r[0] === 'issues';
  const defaultStatus = isIssues && r[1] === 'open' ? 'Open / Active'
    : isIssues && r[1] === 'closed' ? 'Closed / Resolved'
    : '';
  const defaultType = isIssues && r[1] === 'technical' ? 'Technical'
    : isIssues && r[1] === 'administrative' ? 'Administrative'
    : '';

  state.filters = {
    division: lockedDivision(), district: lockedDistrict(), taluk: '', gp: '',
    issueType: defaultType,
    statusGroup: defaultStatus,
    resolution: '',
    assignedTo: '', fromDate: '', toDate: '', month: '', year: '',
    search: state.filters.search, // keep table search independent of "Clear Filters"
  };
  invalidateFilterCache();
  notify();
}

function invalidateFilterCache() {
  state._filteredCache = null;
  state._filteredCacheKey = null;
}

function filterCacheKey() {
  return JSON.stringify(state.filters) + '|' + state.processedDataset.length;
}

/** Returns the processed dataset after applying all active global filters
 *  (NOT including free-text table search, which is applied per-view). */
export function getFilteredDataset() {
  const key = filterCacheKey();
  if (state._filteredCache && state._filteredCacheKey === key) {
    return state._filteredCache;
  }
  const f = state.filters;
  const result = state.processedDataset.filter((t) => {
    if (f.division && t.division !== f.division) return false;
    if (f.district && t.district !== f.district) return false;
    if (f.taluk && t.taluk !== f.taluk) return false;
    if (f.gp && t.gp !== f.gp) return false;
    if (f.issueType && t.issueType !== f.issueType) return false;
    if (f.statusGroup && t.statusGroup !== f.statusGroup) return false;
    if (f.resolution && String(t.resolution ?? '').toLowerCase() !== String(f.resolution).toLowerCase()) return false;
    if (f.assignedTo && t.assignedTo !== f.assignedTo) return false;
    if (f.year && String(t.raisedYear ?? '') !== String(f.year)) return false;
    if (f.month && t.raisedMonthKey !== f.month) return false;
    if (f.fromDate && (!t.raisedDate || t.raisedDate < new Date(f.fromDate))) return false;
    if (f.toDate && (!t.raisedDate || t.raisedDate > new Date(f.toDate + 'T23:59:59'))) return false;
    return true;
  });
  state._filteredCache = result;
  state._filteredCacheKey = key;
  return result;
}

export function hasActiveFilters() {
  const f = state.filters;
  return Boolean(f.division || f.district || f.taluk || f.gp || f.issueType ||
    f.statusGroup || f.resolution || f.assignedTo || f.fromDate || f.toDate || f.month || f.year);
}

export function findTicketById(ticketId) {
  return state.processedDataset.find((t) => String(t.ticketId) === String(ticketId));
}

export function hasDataset() {
  return state.processedDataset.length > 0;
}

export function resetDataset() {
  state.rawDataset = [];
  state.processedDataset = [];
  state.columnMap = null;
  state.dataQuality = null;
  state.importMeta = { filename: null, importedAt: null, sheetName: null, recordCount: 0, fileSize: null };
  clearFilters();
  invalidateFilterCache();
  notify();
}
