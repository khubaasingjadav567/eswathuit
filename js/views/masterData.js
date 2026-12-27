// ==========================================================================
// Master Data / Settings — spec section 7. Permanent master data status,
// and a dedicated (separate from normal issue-data import) workflow to
// manually replace the master files for this browser session.
// ==========================================================================

import { getState, setState, hasDataset, resetDataset } from '../state.js?v=20260917a';
import { showToast } from '../components/toast.js?v=20260917a';
import { escapeHtml, navigate } from '../utils.js?v=20260917a';
import { processDataset } from '../processing/index.js?v=20260917a';
import { openImportCenter } from './import.js?v=20260917a';
import { clearDatasetFromBrowser, hasSavedDataset, saveDatasetToServer, loadServerImportMeta, saveEswathuCookie } from '../persistence.js?v=20261227c';

export function renderMasterDataView(root) {
  const state = getState();
  const md = state.masterData;

  const gpInvalid = md.gpMaster.filter((r) => !r.gp_code || !r.district || !r.taluk || !r.gp_name).length;
  const unmappedCount = state.dataQuality?.unmappedGpCodes ?? 0;

  root.innerHTML = `
    <div class="view-heading"><div><h1>Master Data / Settings</h1><p class="view-subtitle">Permanent reference data — never replaced by a normal issue-data import.</p></div></div>

    <div class="section-card">
      <div class="section-card-head"><h2>Master Data Status</h2></div>
      <div class="master-status-grid">
        <div class="stat-mini"><div class="sm-value">${md.gpMaster.length.toLocaleString()}</div><div class="sm-label">GP Master Records</div></div>
        <div class="stat-mini"><div class="sm-value">${md.divisionMapping.length.toLocaleString()}</div><div class="sm-label">Division Mapping Records</div></div>
        <div class="stat-mini"><div class="sm-value">${gpInvalid}</div><div class="sm-label">Invalid GP Master Records</div></div>
        <div class="stat-mini"><div class="sm-value">${unmappedCount}</div><div class="sm-label">Unmapped GP Codes (Current Dataset)</div></div>
      </div>
      <div style="margin-top:14px;">
        ${md.loaded
          ? `<span class="badge-pill badge-green"><i class="bi bi-check-circle"></i> Master data loaded</span>`
          : `<span class="badge-pill badge-red"><i class="bi bi-x-circle"></i> Master data unavailable — ${escapeHtml(md.loadError || 'unknown error')}</span>`}
      </div>
    </div>

    <div class="section-card">
      <div class="section-card-head">
        <h2>Replace Master Data (this session)</h2>
        <span class="section-sub">Only affects the current browser session — does not touch normal issue-data import</span>
      </div>
      <p class="text-muted-sm" style="margin-bottom:12px;">
        Upload a replacement <code>gp_master.json</code> (array of {gp_code, gp_name, taluk, district}) or
        <code>division_mapping.json</code> (<code>{"mappings":[{"category","division"}]}</code>) to override the
        bundled master data for this session. This does not modify the deployed files.
      </p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;">
        <label class="btn-outline-sm" style="cursor:pointer;">
          <i class="bi bi-upload"></i> Replace GP Master
          <input type="file" accept=".json" id="gp-master-upload" hidden>
        </label>
        <label class="btn-outline-sm" style="cursor:pointer;">
          <i class="bi bi-upload"></i> Replace Division Mapping
          <input type="file" accept=".json" id="division-mapping-upload" hidden>
        </label>
      </div>
    </div>

    <div class="section-card">
      <div class="section-card-head"><h2>Current Issue Dataset</h2></div>
      <p class="text-muted-sm" style="margin-bottom:12px;">
        The latest imported dataset is stored on the server (not embedded in the application files), so it
        survives a page reload and is what every login sees — on any device — until the next import replaces
        it. This browser also keeps a local cache as a fallback.
      </p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
        <button class="btn-import" id="master-import-btn"><i class="bi bi-cloud-upload"></i><span class="btn-label">Import Latest Data</span></button>
        <button class="btn-outline-sm" id="clear-dataset-btn" ${hasDataset() ? '' : 'disabled'}><i class="bi bi-trash"></i> Clear Current Dataset (this view only)</button>
        <button class="btn-outline-sm" id="force-sync-btn" ${hasDataset() ? '' : 'disabled'}><i class="bi bi-cloud-upload"></i> Sync to Server Now</button>
        <span class="text-muted-sm" style="align-self:center;">${hasSavedDataset() ? 'A dataset is cached in this browser.' : 'No dataset cached in this browser.'}</span>
      </div>
      <div id="sync-status-line" style="margin-top:10px;"></div>
    </div>

    <div class="section-card">
      <div class="section-card-head">
        <h2>Live Sync — MantisBT REST API (Permanent Token)</h2>
        <span class="section-sub">Replaces expiring cookies using your <code>eswathu-IssueTraker</code> API token</span>
      </div>
      <p class="text-muted-sm" style="margin-bottom:10px;">
        Configure <code>api/mantis_config.php</code> on the server (copy from <code>api/mantis_config.example.php</code>)
        with your permanent MantisBT token. Your token stays strictly on the server and never expires unless revoked.
      </p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
        <button class="btn-outline-sm" id="mantis-test-btn"><i class="bi bi-plug"></i> Test API Token</button>
        <button class="btn-outline-sm" id="mantis-sync-btn"><i class="bi bi-arrow-repeat"></i> Sync Live Issues Now</button>
        <button class="btn-outline-sm" id="mantis-full-sync-btn"><i class="bi bi-database-down"></i> Full Re-sync</button>
      </div>
      <div id="mantis-sync-status-line" style="margin-top:10px;"></div>
    </div>

    <div class="section-card">
      <div class="section-card-head">
        <h2>Live Sync — eSwathu Session Cookie</h2>
        <span class="section-sub">Fixes "session rejected" / "cookie has expired" errors in the live-sync cron log</span>
      </div>
      <p class="text-muted-sm" style="margin-bottom:12px;">
        The live sync (the eSwathu → dashboard cron job) authenticates to
        <code>eswathu.karnataka.gov.in</code> using a saved session cookie, which periodically expires.
        When it does, the cron log will show an error naming <code>ESWATHU_COOKIE</code>. Paste a fresh
        one here instead of editing files on the server by hand:
      </p>
      <ol class="text-muted-sm" style="margin:0 0 14px 18px;padding:0;">
        <li>In a browser, log into <code>https://eswathu.karnataka.gov.in/eswathu_issues_tracker/</code> as usual.</li>
        <li>Open DevTools (F12) → Network tab, reload the page, click any request to that site.</li>
        <li>In Request Headers, copy the full value of the <code>Cookie:</code> header.</li>
        <li>Paste it below and click Save.</li>
      </ol>
      <textarea id="eswathu-cookie-input" rows="3" placeholder="PHPSESSID=...; MANTIS_secure_session=...; MANTIS_STRING_COOKIE=..."
        style="width:100%;box-sizing:border-box;font-family:monospace;font-size:12.5px;padding:8px;border-radius:6px;border:1px solid var(--border-color,#d0d5dd);resize:vertical;"></textarea>
      <div style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <button class="btn-outline-sm" id="save-eswathu-cookie-btn"><i class="bi bi-key"></i> Save Cookie</button>
        <span class="text-muted-sm">Only affects the live sync — never touches the manual Excel/CSV import.</span>
      </div>
      <div id="eswathu-cookie-status-line" style="margin-top:10px;"></div>
    </div>
  `;

  document.getElementById('gp-master-upload')?.addEventListener('change', (e) => handleMasterUpload(e, 'gpMaster'));
  document.getElementById('division-mapping-upload')?.addEventListener('change', (e) => handleMasterUpload(e, 'divisionMapping'));
  document.getElementById('master-import-btn')?.addEventListener('click', () => openImportCenter());
  document.getElementById('clear-dataset-btn')?.addEventListener('click', () => {
    resetDataset();
    clearDatasetFromBrowser();
    showToast('Current issue dataset cleared.', 'info');
    navigate(['dashboard']);
  });
  document.getElementById('force-sync-btn')?.addEventListener('click', () => forceSyncToServer());
  document.getElementById('save-eswathu-cookie-btn')?.addEventListener('click', () => handleSaveEswathuCookie());
  document.getElementById('mantis-test-btn')?.addEventListener('click', () => handleMantisAction('test'));
  document.getElementById('mantis-sync-btn')?.addEventListener('click', () => handleMantisAction('sync', false));
  document.getElementById('mantis-full-sync-btn')?.addEventListener('click', () => handleMantisAction('sync', true));

  checkServerSyncStatus();
}

async function handleMantisAction(action, forceFull = false) {
  const statusEl = document.getElementById('mantis-sync-status-line');
  const btn = document.getElementById(action === 'sync' ? (forceFull ? 'mantis-full-sync-btn' : 'mantis-sync-btn') : 'mantis-test-btn');
  if (btn) btn.disabled = true;
  if (statusEl) {
    statusEl.innerHTML = `<span class="text-muted-sm">${
      action === 'sync'
        ? (forceFull ? 'Running full MantisBT REST API sync (this takes ~20-30s)…' : 'Syncing latest changes from MantisBT REST API…')
        : 'Testing API token connection…'
    }</span>`;
  }
  try {
    const qs = action === 'sync' && forceFull ? 'action=sync&full=1' : `action=${action}`;
    const res = await fetch(`api/mantis_sync.php?${qs}`, {
      method: action === 'sync' ? 'POST' : 'GET',
      headers: { 'X-Import-Token': '96f742679dd756f1f6d107b069900bc8761cc7d83cf012b7' },
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      if (statusEl) statusEl.innerHTML = `<span class="badge-pill badge-red"><i class="bi bi-x-circle"></i> ${escapeHtml(json?.error || `HTTP ${res.status}`)}</span>`;
      return;
    }
    if (action === 'test') {
      if (statusEl) statusEl.innerHTML = `<span class="badge-pill badge-green"><i class="bi bi-check-circle"></i> Connected (sample ticket #${escapeHtml(json.sampleId ?? '—')})</span>`;
      showToast('MantisBT API token verified!', 'success');
    } else {
      const msg = json.changedCount === 0
        ? `Already up to date (${Number(json.totalIssues || 0).toLocaleString()} issues, ${json.durationSec}s).`
        : `Synced ${Number(json.changedCount || 0).toLocaleString()} ${json.mode === 'incremental' ? 'updated' : ''} issue(s) — total ${Number(json.totalIssues || 0).toLocaleString()} (${json.durationSec}s).`;
      if (statusEl) statusEl.innerHTML = `<span class="badge-pill badge-green"><i class="bi bi-check-circle"></i> ${escapeHtml(msg)}</span>`;
      showToast(msg, 'success');
      if (json.changedCount > 0) {
        setTimeout(() => window.location.reload(), 1200);
      }
    }
  } catch (err) {
    if (statusEl) statusEl.innerHTML = `<span class="badge-pill badge-red"><i class="bi bi-x-circle"></i> ${escapeHtml(err.message)}</span>`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleSaveEswathuCookie() {
  const input = document.getElementById('eswathu-cookie-input');
  const statusEl = document.getElementById('eswathu-cookie-status-line');
  const btn = document.getElementById('save-eswathu-cookie-btn');
  const value = (input?.value || '').trim();

  if (!value) {
    if (statusEl) statusEl.innerHTML = `<span class="badge-pill badge-red"><i class="bi bi-exclamation-triangle"></i> Paste a cookie value first.</span>`;
    return;
  }

  if (btn) { btn.disabled = true; btn.innerHTML = `<i class="bi bi-arrow-repeat"></i> Saving...`; }
  if (statusEl) statusEl.innerHTML = `<span class="text-muted-sm"><i class="bi bi-arrow-repeat"></i> Saving...</span>`;

  const result = await saveEswathuCookie(value);

  if (result.ok) {
    if (statusEl) statusEl.innerHTML = `<span class="badge-pill badge-green"><i class="bi bi-check-circle"></i> Saved. The next live sync run will use this cookie.</span>`;
    showToast('eSwathu session cookie saved.', 'success');
    if (input) input.value = '';
  } else {
    if (statusEl) statusEl.innerHTML = `<span class="badge-pill badge-red"><i class="bi bi-exclamation-triangle"></i> ${escapeHtml(result.error || 'Could not save the cookie.')}</span>`;
    showToast('Could not save the eSwathu cookie — see the message below the button.', 'error', 6000);
  }

  if (btn) { btn.disabled = false; btn.innerHTML = `<i class="bi bi-key"></i> Save Cookie`; }
}

/** Compares this browser's currently-loaded dataset against what the server
 *  has, so a Super Admin can immediately see if an import silently failed
 *  to reach the server (and therefore isn't visible to other logins) —
 *  rather than only finding out when someone else reports missing data. */
async function checkServerSyncStatus() {
  const el = document.getElementById('sync-status-line');
  if (!el) return;
  const state = getState();
  if (!hasDataset() || !state.importMeta) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = `<span class="text-muted-sm"><i class="bi bi-arrow-repeat"></i> Checking whether the server has this dataset...</span>`;

  const serverMeta = await loadServerImportMeta();
  const el2 = document.getElementById('sync-status-line'); // re-fetch: view may have re-rendered while awaiting
  if (!el2) return;

  const localTs = state.importMeta.importedAt ? new Date(state.importMeta.importedAt).getTime() : NaN;
  const serverTs = serverMeta?.importedAt ? new Date(serverMeta.importedAt).getTime() : NaN;
  const localCount = state.importMeta.recordCount ?? state.importMeta.rowCount;
  const serverCount = serverMeta ? (serverMeta.recordCount ?? serverMeta.rowCount) : undefined;
  const sameTime = Number.isFinite(localTs) && Number.isFinite(serverTs) && localTs === serverTs;
  const sameCount = localCount === undefined || serverCount === undefined || Number(localCount) === Number(serverCount);
  const inSync = Boolean(serverMeta && sameTime && sameCount);

  if (inSync) {
    el2.innerHTML = `<span class="badge-pill badge-green"><i class="bi bi-check-circle"></i> In sync — every login on every device currently sees this dataset.</span>`;
  } else {
    el2.innerHTML = `
      <span class="badge-pill badge-red"><i class="bi bi-exclamation-triangle"></i> Not synced to the server — other logins may still see ${serverMeta ? 'an older dataset' : 'no data'}, not this one.</span>
      <span class="text-muted-sm" style="margin-left:8px;">Click "Sync to Server Now" above to fix this.</span>
    `;
  }
}

async function forceSyncToServer() {
  const btn = document.getElementById('force-sync-btn');
  const state = getState();
  if (!hasDataset() || !state.importMeta) return;
  if (btn) { btn.disabled = true; btn.innerHTML = `<i class="bi bi-arrow-repeat"></i> Syncing...`; }

  const ok = await saveDatasetToServer(state.rawDataset, state.columnMap, state.importMeta);

  if (ok) {
    showToast('Synced — every login on every device will now see this dataset.', 'success');
  } else {
    showToast('Could not sync to the server. Check your connection and try again.', 'error', 6000);
  }
  if (btn) { btn.disabled = false; btn.innerHTML = `<i class="bi bi-cloud-upload"></i> Sync to Server Now`; }
  checkServerSyncStatus();
}

function handleMasterUpload(e, kind) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (evt) => {
    try {
      const json = JSON.parse(evt.target.result);
      const state = getState();
      const md = { ...state.masterData };

      if (kind === 'gpMaster') {
        if (!Array.isArray(json)) throw new Error('Expected a JSON array of GP master records.');
        md.gpMaster = json;
        md.gpByCode = new Map(json.map((r) => [String(r.gp_code), r]));
      } else {
        if (!json.mappings || !Array.isArray(json.mappings)) throw new Error('Expected {"mappings":[...]}.');
        md.divisionMapping = json.mappings;
        md.categoryToDivision = new Map(json.mappings.map((m) => [String(m.category).toUpperCase(), String(m.division).toUpperCase()]));
      }
      md.loaded = true;
      md.loadError = null;
      setState({ masterData: md });

      // Reprocess current dataset (if any) against the new master data.
      if (hasDataset()) {
        const { processedDataset, dataQuality } = processDataset(state.rawDataset, state.columnMap, md, new Date());
        setState({ processedDataset, dataQuality });
      }

      showToast(`${kind === 'gpMaster' ? 'GP master' : 'Division mapping'} replaced for this session.`, 'success');
    } catch (err) {
      showToast(`Invalid master data file: ${err.message}`, 'error');
    }
  };
  reader.readAsText(file);
}
