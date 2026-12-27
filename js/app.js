// ==========================================================================
// Application entry point: loads permanent master data, sets up the hash
// router, and drives the single re-render pipeline (sidebar + header + view
// + ticket drawer) off central state changes.
// ==========================================================================

import { getState, setState, subscribe } from './state.js?v=20260917a';
import { parseHash, formatDateTime } from './utils.js?v=20260917a';
import { renderSidebar } from './components/sidebar.js?v=20261227a';
import { renderHeader } from './components/header.js?v=20261227c';
import { renderTicketDrawer } from './components/ticketDrawer.js?v=20260917a';
import { showToast } from './components/toast.js?v=20260917a';

import { renderDashboardView } from './views/dashboard.js?v=20261227c';
import { renderIssuesView } from './views/issues.js?v=20260917a';
import { renderGeographyView } from './views/geography.js?v=20260917a';
import { renderRepeatedView } from './views/repeated.js?v=20260917a';
import { renderAgingView } from './views/aging.js?v=20260917a';
import { renderTrendsView } from './views/trends.js?v=20260917a';
import { renderAssignmentView } from './views/assignment.js?v=20260929a';
import { renderQualityView } from './views/quality.js?v=20260917a';
import { renderRawRecordsView } from './views/rawRecords.js?v=20260917a';
import { renderMasterDataView } from './views/masterData.js?v=20261227c';
import { renderTeamView } from './views/team/index.js?v=20261107c';
import { renderCoreReportsView } from './views/coreReports/index.js?v=20261227o';
import { openImportCenter } from './views/import.js?v=20260917a';
import { loadDatasetFromBrowser, loadDatasetFromServer, loadServerImportMeta, loadLiveSyncStatus } from './persistence.js?v=20261227c';
import { processDataset } from './processing/index.js?v=20261227d';
import { loadUsers, loadSessionFromStorage, applySessionToFilters, isSuperAdmin } from './auth.js?v=20260917a';
import { renderLoginView } from './views/login.js?v=20260917a';

const VIEW_ROOT_ID = 'view-root';

// Bump this string whenever files change so browsers/local dev servers that
// cache aggressively are forced to fetch the new master-data files instead
// of stale cached copies.
const APP_VERSION = '20260917a';

// -------------------------------- Master data bootstrap --------------------------------

async function loadMasterData() {
  try {
    const [gpRes, divRes, villageRes] = await Promise.all([
      fetch(`data/gp_master.json?v=${APP_VERSION}`),
      fetch(`data/division_mapping.json?v=${APP_VERSION}`),
      // ADDED 2026-09-17: live-crawled village->GP map (see
      // processing/gpMapper.js for why this exists and why it's checked
      // ahead of gp_master.json). Deliberately NOT in the Promise.all
      // failure path below — this file may not exist yet on a server
      // that hasn't had cron/crawl_village_master.php run to completion,
      // and that must not break master-data loading entirely.
      fetch(`data/village_master.json?v=${APP_VERSION}`).catch(() => null),
    ]);
    if (!gpRes.ok || !divRes.ok) throw new Error('Master data files could not be fetched (HTTP error).');

    const gpMaster = await gpRes.json();
    const divisionMappingRaw = await divRes.json();
    // village_master.json is optional (see fetch above) — missing, a
    // non-OK HTTP status, or invalid JSON on the server all just mean
    // "no live-crawled data yet", not an error.
    let villageMaster = {};
    if (villageRes && villageRes.ok) {
      try {
        villageMaster = await villageRes.json();
      } catch (e) {
        console.warn('[app] data/village_master.json was present but not valid JSON — ignoring it', e);
      }
    }
    // FIXED 2026-09-16: data/division_mapping.json on the live server is a
    // bare top-level array of {category, division} objects — NOT
    // {mappings: [...]}. `divisionMappingRaw.mappings` on an array is
    // always undefined, so this silently fell through to `[]` every single
    // load, meaning categoryToDivision below was ALWAYS an empty Map, for
    // every session, regardless of how complete the actual file is.
    // Confirmed by fetching the live file directly: it's a plain array
    // with all 31 Karnataka districts correctly mapped — the data was
    // always fine, only this shape assumption was wrong.
    // Impact: (1) any live-synced ticket lacking a working `divisionDirect`
    // override fell back to this dead map and could never resolve a
    // Division from its Category text, no matter which district it named;
    // (2) the manual Excel/CSV "Import Latest Data" path has no
    // divisionDirect column at all and depends on this map ENTIRELY, so
    // Division/District mapping for manual imports has been completely
    // non-functional. Accept either shape so this keeps working whichever
    // way the file is structured.
    const divisionMapping = Array.isArray(divisionMappingRaw)
      ? divisionMappingRaw
      : (divisionMappingRaw.mappings || []);

    const gpByCode = new Map(gpMaster.map((r) => [String(r.gp_code), r]));
    const categoryToDivision = new Map(divisionMapping.map((m) => [String(m.category).toUpperCase(), String(m.division).toUpperCase()]));
    // Keyed by 13-digit village code, straight from village_master.json's
    // own top-level object shape ({ "<villageCode>": {...} }) — see
    // gpMapper.js for how this is consulted ahead of gpByCode.
    const villageByCode = new Map(Object.entries(villageMaster || {}));

    setState({
      masterData: { gpMaster, gpByCode, divisionMapping, categoryToDivision, villageByCode, loaded: true, loadError: null },
    });
  } catch (err) {
    console.error('[app] failed to load master data', err);
    setState({
      masterData: { gpMaster: [], gpByCode: new Map(), divisionMapping: [], categoryToDivision: new Map(), villageByCode: new Map(), loaded: false, loadError: err.message },
    });
    showToast('Master data (GP master / division mapping) could not be loaded. Geographic mapping will not work until this is fixed.', 'error', 8000);
  }
}

// -------------------------------- Dataset auto-restore --------------------------------

/** Whatever the Super Admin last imported is the dataset every login on
 *  every device should see. It's stored on the server (see persistence.js
 *  / api/save-dataset.php) and fetched here on every boot, so it stays in
 *  place across page reloads, browsers, and computers until the next
 *  Import Latest Data action replaces it. Falls back to this browser's
 *  own local cache only if the server copy can't be reached (e.g.
 *  offline) — that fallback is why this device might briefly show older
 *  data than another device, but it never falls back to "no data" if
 *  either source has something. This does not touch permanent master
 *  data. */
function updateDatasetLoadProgress(pct, label) {
  const safePct = Math.max(0, Math.min(100, Math.round(pct)));
  const s = getState();
  s.datasetLoadProgress = safePct;
  s.datasetLoadLabel = label;
  const bar = document.getElementById('dataset-load-bar');
  const lbl = document.getElementById('dataset-load-label');
  const pctEl = document.getElementById('dataset-load-pct');
  if (bar) {
    bar.style.width = `${safePct}%`;
    bar.setAttribute('aria-valuenow', String(safePct));
  }
  if (lbl) lbl.textContent = label;
  if (pctEl) pctEl.textContent = `${safePct}%`;
}

async function autoRestoreSavedDataset() {
  const state = getState();
  if (!state.masterData.loaded) {
    setState({ datasetLoading: false, datasetLoadProgress: 0, datasetLoadLabel: '' });
    return;
  }

  setState({ datasetLoading: true, datasetLoadProgress: 5, datasetLoadLabel: 'Loading latest issue data…' });
  const saved = (await loadDatasetFromServer(updateDatasetLoadProgress)) || loadDatasetFromBrowser();
  if (!saved || !saved.rawDataset?.length) {
    setState({ datasetLoading: false, datasetLoadProgress: 0, datasetLoadLabel: '' });
    return;
  }

  try {
    updateDatasetLoadProgress(92, `Processing ${saved.rawDataset.length.toLocaleString()} records…`);
    await new Promise((r) => setTimeout(r, 20)); // allow browser to paint 92%
    const { processedDataset, dataQuality } = processDataset(saved.rawDataset, saved.columnMap, state.masterData, new Date());
    setState({
      rawDataset: saved.rawDataset,
      processedDataset,
      dataQuality,
      columnMap: saved.columnMap,
      importMeta: saved.importMeta,
      datasetLoading: false,
      datasetLoadProgress: 100,
      datasetLoadLabel: '',
    });
    showToast(`Loaded the latest imported dataset (${saved.importMeta?.filename || 'unnamed file'}, ${processedDataset.length} records).`, 'info', 4500);
  } catch (err) {
    console.error('[app] failed to restore saved dataset', err);
    setState({ datasetLoading: false, datasetLoadProgress: 0, datasetLoadLabel: '' });
  }
}

// -------------------------------- Live sync auto-refresh --------------------------------

/*
 * FIXED 2026-09-11: the "Updated: ..." timestamp in the header (and the
 * dataset behind it) never changed in an open tab even minutes after a
 * live sync ran — only a manual page reload picked up new data. Root
 * cause: loadDatasetFromServer()/autoRestoreSavedDataset() were only ever
 * called once, at boot(). There was no polling at all, so nothing in a
 * tab that had been open for a while could ever notice new data existed
 * (this is not a caching bug — the fetch here is already cache-busted
 * with ?ts=Date.now() + cache:'no-store').
 *
 * Fix: poll the server's import metadata on an interval and only pull the
 * full (potentially large) dataset when its timestamp actually advances.
 * Set to 2 minutes (2026-09-11) to match the Hostinger cron schedule for
 * sync_to_dashboard.php (config/config.php's REFRESH_SECONDS = 120) — this
 * only controls how often an already-open browser tab re-checks for new
 * data; it has no effect on how often the server-side cron actually
 * scrapes the live eSwathu site, and the two should be kept in step so the
 * dashboard never polls faster than the data can actually change.
 */
const LIVE_REFRESH_INTERVAL_MS = 2 * 60 * 1000;

/*
 * ADDED 2026-09-16: surfaces the live-sync connector's health (in
 * particular, an expired ESWATHU_COOKIE) as a notification in the
 * header bell instead of requiring a Super Admin to check the
 * Hostinger cron log after every run. This fetch is intentionally
 * NOT gated behind "did the dataset timestamp advance" below — a
 * failed sync never advances importedAt, so if it were gated on
 * that, a stuck cookie would never get reported at all.
 */
async function pollLiveSyncStatus() {
  try {
    const status = await loadLiveSyncStatus();
    if (status) setState({ liveSyncStatus: status });
  } catch (err) {
    console.error('[app] could not refresh live-sync status', err);
  }
}

async function pollForLiveDatasetUpdates() {
  const state = getState();
  if (!state.session || !state.masterData.loaded) return;

  await pollLiveSyncStatus();

  try {
    const serverMeta = await loadServerImportMeta();
    if (!serverMeta?.importedAt) return;

    const serverImportedAt = new Date(serverMeta.importedAt);
    const currentImportedAt = state.importMeta?.importedAt ? new Date(state.importMeta.importedAt) : null;
    if (currentImportedAt && serverImportedAt.getTime() <= currentImportedAt.getTime()) return; // nothing new

    const saved = await loadDatasetFromServer();
    if (!saved || !saved.rawDataset?.length) return;

    const { processedDataset, dataQuality } = processDataset(saved.rawDataset, saved.columnMap, getState().masterData, new Date());
    setState({
      rawDataset: saved.rawDataset,
      processedDataset,
      dataQuality,
      columnMap: saved.columnMap,
      importMeta: saved.importMeta,
    });
    showToast(`Live data synced — ${processedDataset.length} records (updated ${formatDateTime(saved.importMeta.importedAt)}).`, 'info', 4500);
  } catch (err) {
    console.error('[app] periodic live-sync refresh failed', err);
  }
}

// -------------------------------- Router --------------------------------

function getRouteFilterPatch(segments) {
  const [top, a] = segments;
  const f = getState().filters;
  const patch = {};

  if (top === 'dashboard' || (top === 'issues' && a === 'all')) {
    if (f.statusGroup !== '') patch.statusGroup = '';
    if (f.issueType !== '') patch.issueType = '';
  } else if (top === 'issues') {
    if (a === 'closed') {
      if (f.statusGroup !== 'Closed / Resolved') patch.statusGroup = 'Closed / Resolved';
      if (f.issueType !== '') patch.issueType = '';
    } else if (a === 'open') {
      if (f.statusGroup !== 'Open / Active') patch.statusGroup = 'Open / Active';
      if (f.issueType !== '') patch.issueType = '';
    } else if (a === 'technical') {
      if (f.issueType !== 'Technical') patch.issueType = 'Technical';
      if (f.statusGroup !== '') patch.statusGroup = '';
    } else if (a === 'administrative') {
      if (f.issueType !== 'Administrative') patch.issueType = 'Administrative';
      if (f.statusGroup !== '') patch.statusGroup = '';
    }
  } else {
    if (f.statusGroup !== '') patch.statusGroup = '';
    if (f.issueType !== '') patch.issueType = '';
  }

  return patch;
}

function onHashChange() {
  const { segments, query } = parseHash();
  const nextSegments = segments.length ? segments : ['dashboard'];
  const filterPatch = getRouteFilterPatch(nextSegments);
  if (Object.keys(filterPatch).length > 0) {
    Object.assign(getState().filters, filterPatch);
  }
  setState({ route: { segments: nextSegments, query } });
}

window.addEventListener('hashchange', onHashChange);

let lastRenderedRouteKey = null;
let lastRenderedDatasetTs = null;
let lastRenderedFiltersHash = null;
let activeViewCleanup = null;

function renderCurrentView(force = false) {
  const root = document.getElementById(VIEW_ROOT_ID);
  if (!root) return;

  const state = getState();
  const { segments, query } = state.route;
  const [top, a, b] = segments;
  const queryStr = JSON.stringify(query || {});
  const routeKey = `${top || 'dashboard'}/${a || ''}/${b || ''}?${queryStr}`;

  // If a modal is currently open in the DOM, NEVER re-render the view root,
  // as replacing root.innerHTML destroys the open modal and leaves orphaned backdrops freezing the screen.
  const hasActiveModal = document.querySelector('.modal.show, .app-modal') || document.body.classList.contains('modal-open');
  if (hasActiveModal && !force) {
    return;
  }

  // Team & Core Reports views: each sub-view manages its own data fetching, forms, and DOM lifecycle.
  // They do not depend on rawDataset, processedDataset, or liveSyncStatus.
  // Never re-render them unless the route actually changed!
  if ((top === 'team' || top === 'core-reports') && !force && routeKey === lastRenderedRouteKey) {
    return;
  }

  // Analytics views: only re-render if the route changed, dataset/loading state changed, or filters changed.
  const datasetTs = `${state.importMeta?.importedAt || ''}|${state.datasetLoading ? 'L' : 'R'}`;
  const filtersHash = JSON.stringify(state.filters);
  const routeChanged = (routeKey !== lastRenderedRouteKey);
  const datasetChanged = (datasetTs !== lastRenderedDatasetTs);
  const filtersChanged = (filtersHash !== lastRenderedFiltersHash);

  if (!force && !routeChanged && !datasetChanged && !filtersChanged) {
    return;
  }

  lastRenderedRouteKey = routeKey;
  lastRenderedDatasetTs = datasetTs;
  lastRenderedFiltersHash = filtersHash;

  if (typeof activeViewCleanup === 'function') {
    try { activeViewCleanup(); } catch { /* ignore */ }
    activeViewCleanup = null;
  }

  root.scrollTop = 0;

  switch (top) {
    case 'dashboard': renderDashboardView(root); break;
    case 'issues': renderIssuesView(root, a || 'all'); break;
    case 'geography': renderGeographyView(root, a || 'division', b); break;
    case 'repeated': renderRepeatedView(root, a); break;
    case 'aging': renderAgingView(root, a); break;
    case 'trends': renderTrendsView(root); break;
    case 'assignment': renderAssignmentView(root, a); break;
    case 'quality': renderQualityView(root, a); break;
    case 'raw': renderRawRecordsView(root); break;
    case 'team': renderTeamView(root, a || 'dashboard', b); break;
    case 'core-reports':
      renderCoreReportsView(root, a || 'report21', b).then((cleanup) => {
        if (typeof cleanup === 'function') {
          if (lastRenderedRouteKey === routeKey) activeViewCleanup = cleanup;
          else { try { cleanup(); } catch { /* ignore */ } }
        }
      });
      break;
    case 'master-data':
      if (!isSuperAdmin(getState().session)) {
        showToast('Master Data / Settings is restricted to Super Admin accounts.', 'warning');
        window.location.hash = '#/dashboard';
        break;
      }
      renderMasterDataView(root);
      break;
    case 'import':
      if (!isSuperAdmin(getState().session)) {
        showToast('Importing data is restricted to Super Admin accounts. Division accounts see whatever the admin last imported.', 'warning');
        window.location.hash = '#/dashboard';
        break;
      }
      renderImportPage(root);
      break;
    default:
      renderDashboardView(root);
  }
}

function renderImportPage(root) {
  root.innerHTML = `
    <div class="view-heading"><div><h1>Import Latest Data</h1><p class="view-subtitle">Upload the latest eSwathu issue export to refresh the current dataset.</p></div></div>
    <div class="section-card">
      <div class="empty-state">
        <i class="bi bi-cloud-upload"></i>
        <h3>Ready to import</h3>
        <p>Click below to select or drag &amp; drop your XLSX, XLS, or CSV file.</p>
        <button class="btn-import" id="import-page-btn" style="margin:0 auto;"><i class="bi bi-cloud-upload"></i><span class="btn-label">Open Import Center</span></button>
      </div>
    </div>
  `;
  document.getElementById('import-page-btn')?.addEventListener('click', () => openImportCenter());
}

// -------------------------------- Main render loop --------------------------------

function renderApp() {
  const state = getState();
  const authRoot = document.getElementById('auth-root');
  const appShell = document.getElementById('app-shell');

  if (!state.session) {
    appShell.hidden = true;
    authRoot.hidden = false;
    renderLoginView(authRoot);
    return;
  }

  authRoot.hidden = true;
  appShell.hidden = false;
  renderSidebar();
  renderHeader();
  renderCurrentView();
  renderTicketDrawer();
}

subscribe(renderApp);

// -------------------------------- Boot --------------------------------

(async function boot() {
  onHashChange(); // establish initial route from URL (if any)
  renderApp();     // render an initial (loading) frame immediately (login screen)

  await Promise.all([loadMasterData(), loadUsers()]);

  const restoredSession = loadSessionFromStorage();
  if (restoredSession) {
    setState({
      session: restoredSession,
      datasetLoading: true,
      datasetLoadProgress: 5,
      datasetLoadLabel: 'Loading latest issue data…',
    });
    applySessionToFilters(restoredSession);
    const filterPatch = getRouteFilterPatch(getState().route.segments);
    if (Object.keys(filterPatch).length > 0) {
      Object.assign(getState().filters, filterPatch);
    }
  }

  await autoRestoreSavedDataset();
  await pollLiveSyncStatus();
  renderApp();

  setInterval(pollForLiveDatasetUpdates, LIVE_REFRESH_INTERVAL_MS);

  // Global safety guard: clean up any orphaned modal backdrops when no modal is open
  setInterval(() => {
    const hasVisibleModal = document.querySelector('.modal.show, .app-modal');
    if (!hasVisibleModal) {
      const backdrops = document.querySelectorAll('.modal-backdrop, .app-modal-backdrop');
      if (backdrops.length > 0) {
        backdrops.forEach((b) => b.remove());
        document.body.classList.remove('modal-open');
        document.body.style.removeProperty('overflow');
        document.body.style.removeProperty('padding-right');
      }
    }
  }, 1000);
})();
