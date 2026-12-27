// ==========================================================================
// Import Center — spec sections 8-10, 43, 47. Drag & drop, column
// detection, preview, validation, processing, and import summary. Replaces
// the current issue dataset only; never touches permanent master data.
// ==========================================================================

import { openModal, closeModal } from '../components/modal.js?v=20260917a';
import { showToast } from '../components/toast.js?v=20260917a';
import { readExcelFile } from '../import/excelReader.js?v=20260917a';
import { readCsvFile } from '../import/csvReader.js?v=20260917a';
import { detectColumns, fieldLabel, REQUIRED_FIELDS, FIELD_ALIASES } from '../import/columnDetector.js?v=20260917a';
import { processDataset } from '../processing/index.js?v=20261227f';
import { getState, setState, clearFilters } from '../state.js?v=20260917a';
import { escapeHtml, navigate, formatDate } from '../utils.js?v=20260917a';
import { saveDatasetToBrowser, saveDatasetToServer } from '../persistence.js?v=20260917a';
import { isSuperAdmin } from '../auth.js?v=20260917a';

const ACCEPTED_EXT = ['.xlsx', '.xls', '.csv'];

export function openImportCenter() {
  // Defense in depth: the Import button/nav/route are all hidden or
  // redirected for non-admins already, but guard the entry point itself
  // too since this dataset is shared across every logged-in account.
  if (!isSuperAdmin(getState().session)) {
    showToast('Importing data is restricted to Super Admin accounts.', 'warning');
    return;
  }
  openModal({
    title: 'Import Latest Data',
    bodyHtml: renderStep1(),
    closable: true,
    onMount: (modalEl) => wireStep1(modalEl),
  });
}

// ---------------------------------- Step 1: Drop / select ----------------------------------

function renderStep1() {
  return `
    <div class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="Upload file">
      <i class="bi bi-cloud-arrow-up"></i>
      <h3>Drag &amp; drop your file here</h3>
      <p>Accepted: XLSX &bull; XLS &bull; CSV</p>
      <input type="file" id="file-input" accept=".xlsx,.xls,.csv">
    </div>
    <p class="text-muted-sm" style="margin-top:14px;">
      Uploading a new file replaces the <strong>current issue dataset</strong> only. Permanent master data
      (GP master, division mapping) is never affected by this workflow.
    </p>
  `;
}

function wireStep1(modalEl) {
  const dropzone = modalEl.querySelector('#dropzone');
  const fileInput = modalEl.querySelector('#file-input');

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.click(); });

  ['dragover', 'dragenter'].forEach((evt) => dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.add('dragover'); }));
  ['dragleave', 'drop'].forEach((evt) => dropzone.addEventListener(evt, (e) => { e.preventDefault(); dropzone.classList.remove('dragover'); }));
  dropzone.addEventListener('drop', (e) => {
    const file = e.dataTransfer.files[0];
    if (file) handleFileSelected(file);
  });
  fileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) handleFileSelected(file);
  });
}

async function handleFileSelected(file) {
  const ext = '.' + file.name.split('.').pop().toLowerCase();
  if (!ACCEPTED_EXT.includes(ext)) {
    showStepError(`Unsupported file type "${ext}". Please upload a .xlsx, .xls, or .csv file.`);
    return;
  }

  updateModalBody(loadingHtml('Reading file...'));

  let parsed;
  try {
    parsed = ext === '.csv' ? await readCsvFile(file) : await readExcelFile(file);
  } catch (err) {
    showStepError(err.message || 'Unable to read the selected file.');
    return;
  }

  if (!parsed.rows.length) {
    showStepError('The file was read successfully but contains no data rows.');
    return;
  }

  updateModalBody(loadingHtml('Validating columns...'));

  const { columnMap, missingRequired, unmatchedHeaders } = detectColumns(parsed.headers);

  if (missingRequired.length) {
    showStepError(
      `Required column(s) could not be identified: <strong>${missingRequired.map(fieldLabel).join(', ')}</strong>. ` +
      `Processing has been stopped so no misleading results are shown. Please check the source file's headers and try again.`
    );
    return;
  }

  renderStep2(file, parsed, columnMap, unmatchedHeaders);
}

// ---------------------------------- Step 2: Preview + validate ----------------------------------

function renderStep2(file, parsed, columnMap, unmatchedHeaders) {
  const rows = parsed.rows;
  const duplicateCount = countDuplicateTicketIds(rows, columnMap);
  const missingLoginId = countMissing(rows, columnMap, 'loginId');
  const missingCategory = countMissing(rows, columnMap, 'category');

  const previewRows = rows.slice(0, 8);
  const previewCols = Object.keys(columnMap);

  updateModalBody(`
    <div class="import-summary-grid">
      <div class="import-summary-item"><div class="isi-value">${escapeHtml(file.name)}</div><div class="isi-label">Filename</div></div>
      <div class="import-summary-item"><div class="isi-value">${(file.size / 1024).toFixed(1)} KB</div><div class="isi-label">File Size</div></div>
      <div class="import-summary-item"><div class="isi-value">${parsed.sheetName || '(CSV)'}</div><div class="isi-label">Sheet</div></div>
      <div class="import-summary-item"><div class="isi-value">${rows.length.toLocaleString()}</div><div class="isi-label">Record Count</div></div>
      <div class="import-summary-item"><div class="isi-value">${duplicateCount}</div><div class="isi-label">Duplicate Ticket IDs</div></div>
      <div class="import-summary-item"><div class="isi-value">${Object.keys(columnMap).length}/${Object.keys(FIELD_ALIASES).length}</div><div class="isi-label">Fields Detected</div></div>
    </div>

    <div style="margin-bottom:14px;">
      <strong style="font-size:12.5px;">Column Mapping</strong>
      <div class="table-scroll" style="margin-top:6px;max-height:160px;">
        <table class="data-table column-detect-table">
          <thead><tr><th>Internal Field</th><th>Matched Source Column</th></tr></thead>
          <tbody>
            ${Object.entries(columnMap).map(([field, header]) => `<tr><td>${escapeHtml(fieldLabel(field))}</td><td>${escapeHtml(header)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
      ${!columnMap.loginId ? `<p class="text-muted-sm" style="margin-top:6px;"><i class="bi bi-info-circle"></i> No LoginID column detected — GP/Taluk mapping will be skipped (Division/District can still work via Category, if present).</p>` : ''}
      ${!columnMap.category ? `<p class="text-muted-sm"><i class="bi bi-info-circle"></i> No Category/District column detected — Division/District mapping will be skipped.</p>` : ''}
    </div>

    <div>
      <strong style="font-size:12.5px;">Preview (first 8 rows)</strong>
      <div class="table-scroll" style="margin-top:6px;max-height:220px;">
        <table class="data-table">
          <thead><tr>${previewCols.map((f) => `<th>${escapeHtml(fieldLabel(f))}</th>`).join('')}</tr></thead>
          <tbody>
            ${previewRows.map((r) => `<tr>${previewCols.map((f) => `<td>${escapeHtml(r[columnMap[f]] ?? '—')}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `, `
    <button class="btn-ghost" data-modal-close>Cancel</button>
    <button class="btn-primary-solid" id="btn-process-data"><i class="bi bi-gear"></i> Process Data</button>
  `);

  document.getElementById('btn-process-data')?.addEventListener('click', () => runProcessing(file, parsed, columnMap));
}

// ---------------------------------- Step 3: Processing ----------------------------------

const PROCESS_STEPS = [
  'Reading file...', 'Validating columns...', 'Mapping GP codes...',
  'Classifying issues...', 'Calculating analytics...', 'Building dashboard...',
];

async function runProcessing(file, parsed, columnMap) {
  const state = getState();

  if (!state.masterData.loaded) {
    showStepError('Master data unavailable — GP mapping and division mapping cannot be performed. Check Master Data / Settings.');
    return;
  }

  updateModalBody(loadingStepsHtml(0));
  for (let i = 1; i < PROCESS_STEPS.length; i++) {
    await sleep(140);
    updateModalBody(loadingStepsHtml(i));
  }
  await sleep(120);

  let result;
  try {
    result = processDataset(parsed.rows, columnMap, state.masterData, new Date());
  } catch (err) {
    console.error(err);
    showStepError('An unexpected error occurred while processing the file. Check the console for technical details.');
    return;
  }

  const importMetaForSave = {
    filename: file.name, importedAt: new Date(), sheetName: parsed.sheetName,
    recordCount: result.processedDataset.length, fileSize: file.size,
  };

  setState({
    rawDataset: parsed.rows,
    processedDataset: result.processedDataset,
    dataQuality: result.dataQuality,
    columnMap,
    importMeta: importMetaForSave,
  });
  // clearFilters() (not a manual blank patch) so a DIVISION-role session's
  // locked division is re-applied instead of being wiped by a fresh import.
  clearFilters();

  saveDatasetToBrowser(parsed.rows, columnMap, importMetaForSave);

  // Save to the server too — this is what makes the dataset visible to
  // every login on every device, not just this browser. If it fails, the
  // admin needs to know, because other users will still see stale/no data
  // even though the import looked successful here.
  updateModalBody(loadingHtml('Syncing to server so all logins can see it...'));
  const syncedToServer = await saveDatasetToServer(parsed.rows, columnMap, importMetaForSave);

  renderStep4(result, syncedToServer);
}

function loadingStepsHtml(activeIndex) {
  return `
    <div class="import-steps">
      ${PROCESS_STEPS.map((s, i) => `
        <div class="step ${i < activeIndex ? 'done' : i === activeIndex ? 'active' : ''}">
          <i class="bi ${i < activeIndex ? 'bi-check-circle-fill' : i === activeIndex ? 'bi-arrow-repeat' : 'bi-circle'}"></i> ${s}
        </div>
      `).join('')}
    </div>
  `;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ---------------------------------- Step 4: Summary ----------------------------------

function renderStep4(result, syncedToServer) {
  const t = result.processedDataset;
  const technical = t.filter((x) => x.issueType === 'Technical').length;
  const admin = t.filter((x) => x.issueType === 'Administrative').length;
  const open = t.filter((x) => x.statusGroup === 'Open / Active').length;
  const closed = t.filter((x) => x.statusGroup === 'Closed / Resolved').length;
  const repeated = t.filter((x) => x.repeatStatus === 'Repeated').length;
  const uniqueTickets = new Set(t.map((x) => x.ticketId)).size;

  if (!syncedToServer) {
    showToast('Saved in this browser, but could NOT sync to the server — other logins will still see the old data until this is fixed.', 'error', 9000);
  }

  updateModalBody(`
    <div style="text-align:center;margin-bottom:10px;">
      <i class="bi bi-check-circle-fill" style="font-size:34px;color:var(--green);"></i>
      <h3 style="margin:8px 0 2px;">Import Complete</h3>
      <p class="text-muted-sm">New issue dataset loaded. Dashboard recalculated.</p>
      ${syncedToServer
        ? `<p class="text-muted-sm" style="color:var(--green);"><i class="bi bi-check-circle"></i> Synced — every login on every device will now see this data.</p>`
        : `<p class="text-muted-sm" style="color:var(--red,#c0392b);"><i class="bi bi-exclamation-triangle"></i> Could not sync to the server — this device sees it, but other logins won't until it's retried.</p>`}
    </div>
    <div class="import-summary-grid">
      <div class="import-summary-item"><div class="isi-value">${t.length}</div><div class="isi-label">Records Loaded</div></div>
      <div class="import-summary-item"><div class="isi-value">${uniqueTickets}</div><div class="isi-label">Unique Tickets</div></div>
      <div class="import-summary-item"><div class="isi-value">${technical}</div><div class="isi-label">Technical</div></div>
      <div class="import-summary-item"><div class="isi-value">${admin}</div><div class="isi-label">Administrative</div></div>
      <div class="import-summary-item"><div class="isi-value">${open}</div><div class="isi-label">Open / Active</div></div>
      <div class="import-summary-item"><div class="isi-value">${closed}</div><div class="isi-label">Closed / Resolved</div></div>
      <div class="import-summary-item"><div class="isi-value">${repeated}</div><div class="isi-label">Repeated</div></div>
      <div class="import-summary-item"><div class="isi-value">${result.dataQuality.unmappedGpCodes}</div><div class="isi-label">Unmapped GP</div></div>
      <div class="import-summary-item"><div class="isi-value">${result.dataQuality.issues.reduce((s, i) => s + i.affectedCount, 0)}</div><div class="isi-label">Data-Quality Warnings</div></div>
    </div>
  `, `
    <button class="btn-ghost" data-modal-close>Close</button>
    <button class="btn-primary-solid" id="btn-open-dashboard"><i class="bi bi-speedometer2"></i> Open Dashboard</button>
  `);

  document.getElementById('btn-open-dashboard')?.addEventListener('click', () => {
    closeModal();
    navigate(['dashboard']);
    showToast('Dashboard updated with the newly imported dataset.', 'success');
  });
}

// ---------------------------------- Shared helpers ----------------------------------

function loadingHtml(label) {
  return `<div class="loading-block"><div class="spinner-ring"></div><span>${escapeHtml(label)}</span></div>`;
}

function showStepError(message) {
  updateModalBody(`
    <div class="import-error-box"><strong>Unable to process this file</strong>${message}</div>
    ${renderStep1()}
  `);
  const modalBody = document.querySelector('.app-modal-body');
  wireStep1(modalBody.parentElement);
}

function updateModalBody(bodyHtml, footerHtml = '') {
  const modal = document.querySelector('.app-modal');
  if (!modal) return;
  modal.querySelector('.app-modal-body').innerHTML = bodyHtml;
  let footer = modal.querySelector('.app-modal-footer');
  if (footerHtml) {
    if (!footer) {
      footer = document.createElement('div');
      footer.className = 'app-modal-footer';
      modal.appendChild(footer);
    }
    footer.innerHTML = footerHtml;
    footer.querySelector('[data-modal-close]')?.addEventListener('click', closeModal);
  } else if (footer) {
    footer.remove();
  }
}

function countDuplicateTicketIds(rows, columnMap) {
  if (!columnMap.ticketId) return 0;
  const seen = new Map();
  for (const r of rows) {
    const id = String(r[columnMap.ticketId] ?? '').trim();
    if (!id) continue;
    seen.set(id, (seen.get(id) || 0) + 1);
  }
  return Array.from(seen.values()).filter((c) => c > 1).length;
}

function countMissing(rows, columnMap, field) {
  if (!columnMap[field]) return rows.length;
  return rows.filter((r) => {
    const v = r[columnMap[field]];
    return v === null || v === undefined || String(v).trim() === '';
  }).length;
}
