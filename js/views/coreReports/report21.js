// ==========================================================================
// eSwathu Core Report_21 — Bhu-Guarantee District-wise Progress
//
// Features:
//   - District -> Taluk/Block (including "All Gram Panchayats") -> GP drill-down
//   - Working From Date & To Date filters:
//       * Full scheme range (schemeStartDate..asOfDate): fast /report21/geo
//       * Single day (fromDate === toDate): /report20/geo snapshot
//       * Custom range (<= 31 days): aggregates real /report20/geo daily rows
//         (sum of received/approved/rejected; ending inProgress from toDate)
//         with in-memory caching and progress feedback.
//   - All charts placed BELOW the progress table.
//   - Zero table layout changes (same Gramathana | 11-A | 11-B | Total columns).
//   - Role locking for SUPER_ADMIN, DIVISION, and DISTRICT (dpmu_*).
// ==========================================================================

import { eswathuApi } from '../../api/eswathuReportClient.js?v=20261227c';
import { getState } from '../../state.js?v=20260917a';
import { showToast } from '../../components/toast.js?v=20260917a';
import { escapeHtml } from '../../utils.js?v=20260917a';
import {
  DIVISION_CODE_BY_NAME,
  districtDivisionInfo,
  resolveCoreReportScope,
  normalizeDivisionName,
  fmtNum,
  fmtDateDMY,
  toIsoDay,
  isDayInRange,
  exportRowsToXlsx,
  destroyCharts,
  renderCoreReportBreadcrumbs,
  loadingBlock,
  errorBlock,
} from './shared.js?v=20261227a';

const ALL_GP_VALUE = '__ALL_GP__';
const MAX_CUSTOM_RANGE_DAYS = 31;

const GROUPS = [
  { key: 'gramathana', label: 'Gramathana' },
  { key: 'form11A', label: '11-A' },
  { key: 'form11B', label: '11-B' },
  { key: 'total', label: 'Total' },
];

const COLUMNS = [
  { key: 'received', label: 'Received', short: 'Rcvd' },
  { key: 'approvedNew', label: 'Approved (from launch)', short: 'Appr. (New)' },
  { key: 'approvedOld', label: 'Approved (before launch)', short: 'Appr. (Old)' },
  { key: 'rejectedNew', label: 'Rejected (from launch)', short: 'Rej.' },
  { key: 'inProgress', label: 'In Progress', short: 'In Prog.' },
];

function emptyBucket() {
  return { received: 0, approvedNew: 0, approvedOld: 0, rejectedNew: 0, inProgress: 0 };
}

function addBucket(target, src, includeInProgress = false) {
  if (!src) return;
  target.received += Number(src.received || 0);
  target.approvedNew += Number(src.approvedNew || 0);
  target.approvedOld += Number(src.approvedOld || 0);
  target.rejectedNew += Number(src.rejectedNew || 0);
  if (includeInProgress) {
    target.inProgress = Number(src.inProgress || 0);
  }
}

function computeTotals(rows) {
  const totals = {
    gramathana: emptyBucket(),
    form11A: emptyBucket(),
    form11B: emptyBucket(),
    total: emptyBucket(),
  };
  for (const r of rows) {
    for (const g of GROUPS) {
      totals[g.key].received += Number(r[g.key]?.received || 0);
      totals[g.key].approvedNew += Number(r[g.key]?.approvedNew || 0);
      totals[g.key].approvedOld += Number(r[g.key]?.approvedOld || 0);
      totals[g.key].rejectedNew += Number(r[g.key]?.rejectedNew || 0);
      totals[g.key].inProgress += Number(r[g.key]?.inProgress || 0);
    }
  }
  return totals;
}

function getPropertyFilterDate(prop, columnKey) {
  if (columnKey === 'approvedNew' || columnKey === 'approvedOld') {
    return toIsoDay(prop.approvedOn || prop.receivedOn);
  }
  if (columnKey === 'rejectedNew') {
    return toIsoDay(prop.rejectedOn || prop.receivedOn);
  }
  return toIsoDay(prop.receivedOn);
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function enumerateDays(fromIso, toIso) {
  const out = [];
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const cur = new Date(Date.UTC(fy, fm - 1, fd));
  const end = new Date(Date.UTC(ty, tm - 1, td));
  while (cur <= end) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

function aggregateGeoSnapshots(dayResults) {
  // dayResults is ordered chronologically (fromDate -> toDate)
  const map = new Map();
  for (let i = 0; i < dayResults.length; i++) {
    const isLastDay = i === dayResults.length - 1;
    const rows = dayResults[i] || [];
    for (const r of rows) {
      const code = String(r.geoCode ?? '');
      let entry = map.get(code);
      if (!entry) {
        entry = {
          geoCode: code,
          geoName: r.geoName,
          gramathana: emptyBucket(),
          form11A: emptyBucket(),
          form11B: emptyBucket(),
          total: emptyBucket(),
        };
        if (r._blockCode) entry._blockCode = r._blockCode;
        if (r._blockName) entry._blockName = r._blockName;
        map.set(code, entry);
      }
      addBucket(entry.gramathana, r.gramathana, isLastDay);
      addBucket(entry.form11A, r.form11A, isLastDay);
      addBucket(entry.form11B, r.form11B, isLastDay);
      addBucket(entry.total, r.total, isLastDay);
    }
  }
  return [...map.values()].sort((a, b) => String(a.geoName).localeCompare(String(b.geoName)));
}

export async function renderReport21View(root) {
  const charts = [];
  let destroyed = false;
  let activeModal = null;

  // In-memory caches so repeat date/All-GP toggles are instant and avoid unnecessary API load
  const dayGeoCache = new Map();
  const allGpsReport21Cache = new Map();

  // Component-local state (never mutates global app state)
  const ui = {
    fromDate: '',
    toDate: '',
    districtCode: '',
    districtName: '',
    blockCode: '',        // '' | ALL_GP_VALUE | '<blockCode>'
    blockName: '',
    gpCode: '',
    gpName: '',
    tableSearch: '',
    rankBy: 'received',      // 'received' | 'approved' | 'rejected'
    rankGroup: 'total',      // 'total' | 'gramathana' | 'form11A' | 'form11B'
    rankShowAll: false,
    loading: true,
    loadingMessage: 'Loading live data from eSwathu…',
    error: null,
    rangeNotice: null,
    schemeStartDate: '2026-10-12',
    asOfDate: todayIso(),
    allDistricts: [],
    liveDistrictMetaMap: new Map(),
    blocks: [],
    gps: [],
    rows: [],
    scope: null,
    scopeInitialized: false,
    renderToken: 0,
  };

  root.innerHTML = `
    <div class="cr-page" id="cr-r21-page">
      <div class="cr-header">
        <div>
          <h1 class="cr-title">
            <i class="bi bi-bar-chart-steps"></i>
            Report_21 — Bhu-Guarantee District-wise Progress
          </h1>
          <p class="cr-subtitle" id="cr-r21-subtitle">Loading live progress from eSwathu Karnataka…</p>
        </div>
        <div class="cr-header-actions">
          <span class="cr-dot" id="cr-r21-live-dot" title="Connected to live eSwathu API" aria-label="Live API connected"></span>
        </div>
      </div>

      <section class="cr-filter-card" aria-label="Report 21 filters">
        <div class="cr-filter-grid">
          <div class="cr-field">
            <label for="cr-district">District</label>
            <select id="cr-district" class="form-select form-select-sm">
              <option value="">All Districts (Karnataka)</option>
            </select>
          </div>
          <div class="cr-field">
            <label for="cr-block">Taluk / Block</label>
            <select id="cr-block" class="form-select form-select-sm" disabled>
              <option value="">Select a district first</option>
            </select>
          </div>
          <div class="cr-field">
            <label for="cr-gp">Gram Panchayat</label>
            <select id="cr-gp" class="form-select form-select-sm" disabled>
              <option value="">Select a taluk first</option>
            </select>
          </div>
          <div class="cr-field">
            <label for="cr-from-date">From Date</label>
            <input type="date" id="cr-from-date" class="form-control form-control-sm" min="2026-10-12" />
          </div>
          <div class="cr-field">
            <label for="cr-to-date">To Date</label>
            <input type="date" id="cr-to-date" class="form-control form-control-sm" min="2026-10-12" />
          </div>
        </div>
        <div class="cr-filter-actions">
          <div class="cr-filter-note" id="cr-filter-note"></div>
          <div class="cr-btn-group">
            <button type="button" class="btn btn-sm btn-outline-primary" id="cr-apply-dates-btn">
              <i class="bi bi-calendar-check"></i> Apply Dates
            </button>
            <button type="button" class="btn btn-sm btn-outline-secondary" id="cr-reset-btn">
              <i class="bi bi-arrow-counterclockwise"></i> Reset
            </button>
            <button type="button" class="btn btn-sm btn-primary" id="cr-refresh-btn">
              <i class="bi bi-arrow-clockwise"></i> Refresh
            </button>
          </div>
        </div>
      </section>

      <div id="cr-r21-warning"></div>
      <div id="cr-r21-error"></div>
      <div id="cr-r21-kpis" class="cr-kpi-grid"></div>

      <!-- Top 5 & Bottom 5 Progress (directly under KPI cards; exportable JPG / Excel / PDF) -->
      <section class="cr-card" id="cr-topbot-section">
        <div class="cr-card-header">
          <div>
            <h2 class="cr-card-title" id="cr-topbot-title">Top 5 &amp; Bottom 5 Progress</h2>
            <div class="cr-card-meta" id="cr-topbot-meta">Application Received, Approved &amp; Rejected — based on current filter.</div>
          </div>
          <div class="cr-rank-controls">
            <select id="cr-rank-group" class="form-select form-select-sm" aria-label="Property type">
              <option value="total">Type: Total</option>
              <option value="gramathana">Type: Gramathana</option>
              <option value="form11A">Type: 11-A</option>
              <option value="form11B">Type: 11-B</option>
            </select>
            <select id="cr-rank-by" class="form-select form-select-sm" aria-label="Rank by metric">
              <option value="received">Rank by: Received</option>
              <option value="approved">Rank by: Approved</option>
              <option value="rejected">Rank by: Rejected</option>
            </select>
            <button type="button" class="btn btn-sm btn-outline-primary" id="cr-rank-toggle-all" hidden></button>
            <button type="button" class="btn btn-sm btn-outline-secondary" id="cr-tb-jpg" title="Download JPG">
              <i class="bi bi-filetype-jpg"></i> JPG
            </button>
            <button type="button" class="btn btn-sm btn-success" id="cr-tb-xlsx" title="Download Excel">
              <i class="bi bi-file-earmark-excel"></i> Excel
            </button>
            <button type="button" class="btn btn-sm btn-danger" id="cr-tb-pdf" title="Download PDF">
              <i class="bi bi-file-earmark-pdf"></i> PDF
            </button>
          </div>
        </div>
        <div class="cr-card-body" id="cr-topbot-wrap">
          ${loadingBlock()}
        </div>
      </section>

      <!-- Progress Table (kept unchanged in structure, with Export Excel button in header) -->
      <section class="cr-card" id="cr-table-section">
        <div class="cr-card-header">
          <div>
            <h2 class="cr-card-title" id="cr-table-title">Progress Table</h2>
            <div class="cr-card-meta" id="cr-table-meta">Click a row name to drill down, or any count to view the property list.</div>
          </div>
          <div class="cr-table-tools">
            <input type="search" id="cr-table-search" class="form-control form-control-sm" placeholder="Filter rows…" />
            <button type="button" class="btn btn-sm btn-success" id="cr-export-btn">
              <i class="bi bi-file-earmark-excel"></i> Export Excel
            </button>
          </div>
        </div>
        <div class="cr-card-body p-0" id="cr-table-wrap">
          ${loadingBlock()}
        </div>
      </section>

      <!-- All Charts below -->
      <div class="cr-chart-grid">
        <section class="cr-card">
          <div class="cr-card-header">
            <h2 class="cr-card-title" id="cr-activity-title">Activity Breakdown</h2>
          </div>
          <div class="cr-card-body">
            <div class="cr-chart-box">
              <canvas id="cr-activity-chart"></canvas>
            </div>
          </div>
        </section>
        <section class="cr-card">
          <div class="cr-card-header">
            <h2 class="cr-card-title" id="cr-inprogress-title">In Progress by Property Type</h2>
          </div>
          <div class="cr-card-body">
            <div class="cr-chart-box">
              <canvas id="cr-inprogress-chart"></canvas>
            </div>
          </div>
        </section>
      </div>
    </div>
  `;

  function isAlive() {
    return !destroyed && Boolean(document.getElementById('cr-r21-page'));
  }

  function isFullSchemeRange() {
    if (!ui.fromDate && !ui.toDate) return true;
    const f = ui.fromDate || ui.schemeStartDate;
    const t = ui.toDate || ui.asOfDate;
    return f <= ui.schemeStartDate && t >= ui.asOfDate;
  }

  function isAllGpsMode() {
    return ui.blockCode === ALL_GP_VALUE;
  }

  function canViewPropertyList() {
    if (!ui.scope || ui.scope.isSuperAdmin) return true;
    // Division / District users may open property lists only when:
    //   District = specific district, Taluk / Block = specific taluk,
    //   Gram Panchayat = All Gram Panchayats (!ui.gpCode).
    return Boolean(ui.districtCode) && Boolean(ui.blockCode) && ui.blockCode !== ALL_GP_VALUE && !ui.gpCode;
  }

  function levelLabel() {
    if (ui.gpCode || ui.blockCode) return 'Gram Panchayat';
    if (ui.districtCode) return 'Taluk / Block';
    return 'District';
  }

  function locationLabel() {
    if (ui.gpName) return ui.gpName;
    if (isAllGpsMode()) return `${ui.districtName} — All Gram Panchayats`;
    if (ui.blockName) return ui.blockName;
    if (ui.districtName) return ui.districtName;
    return ui.scope?.isDivisionLocked ? `${ui.scope.lockedDivision} Division` : 'Karnataka';
  }

  function visibleDistricts() {
    if (!ui.scope || !ui.scope.allowedDistrictCodes) return ui.allDistricts;
    return ui.allDistricts.filter((d) => ui.scope.allowedDistrictCodes.has(String(d.geoCode)));
  }

  function setLoadingProgress(msg) {
    ui.loadingMessage = msg;
    const wrap = document.getElementById('cr-table-wrap');
    if (wrap && ui.loading) wrap.innerHTML = loadingBlock(msg);
  }

  function populateDropdowns() {
    const distSel = document.getElementById('cr-district');
    const blockSel = document.getElementById('cr-block');
    const gpSel = document.getElementById('cr-gp');
    const fromInput = document.getElementById('cr-from-date');
    const toInput = document.getElementById('cr-to-date');

    if (!distSel || !blockSel || !gpSel) return;

    const districts = visibleDistricts();
    const isDistrictLocked = Boolean(ui.scope?.isDistrictLocked);
    const defaultDistLabel = ui.scope?.isDivisionLocked
      ? `All Districts (${ui.scope.lockedDivision})`
      : 'All Districts (Karnataka)';

    distSel.innerHTML = (isDistrictLocked ? '' : `<option value="">${escapeHtml(defaultDistLabel)}</option>`) +
      districts.map((d) => `<option value="${escapeHtml(d.geoCode)}">${escapeHtml(d.geoName)}</option>`).join('');
    distSel.value = ui.districtCode;
    distSel.disabled = isDistrictLocked;

    blockSel.disabled = !ui.districtCode || ui.blocks.length === 0;
    blockSel.innerHTML = ui.districtCode
      ? `<option value="">All Taluks / Blocks</option>` +
        `<option value="${ALL_GP_VALUE}">All Gram Panchayats</option>` +
        ui.blocks.map((b) => `<option value="${escapeHtml(b.geoCode)}">${escapeHtml(b.geoName)}</option>`).join('')
      : `<option value="">Select a district first</option>`;
    blockSel.value = ui.blockCode;

    gpSel.disabled = !ui.blockCode || ui.gps.length === 0;
    gpSel.innerHTML = ui.blockCode
      ? `<option value="">All Gram Panchayats</option>` +
        ui.gps.map((g) => `<option value="${escapeHtml(g.geoCode)}">${escapeHtml(g.geoName)}</option>`).join('')
      : `<option value="">Select a taluk first</option>`;
    gpSel.value = ui.gpCode;

    if (fromInput) {
      fromInput.min = ui.schemeStartDate || '2026-10-12';
      fromInput.max = ui.asOfDate || todayIso();
      fromInput.value = ui.fromDate;
    }
    if (toInput) {
      toInput.min = ui.schemeStartDate || '2026-10-12';
      toInput.max = ui.asOfDate || todayIso();
      toInput.value = ui.toDate;
    }

    const liveDot = document.getElementById('cr-r21-live-dot');
    if (liveDot) {
      const scopeTxt = ui.scope?.isDistrictLocked
        ? `District: ${ui.scope.lockedDistrict}`
        : ui.scope?.isDivisionLocked
          ? `Division: ${ui.scope.lockedDivision}`
          : 'All Karnataka';
      liveDot.title = `Live eSwathu API · ${scopeTxt}`;
    }

    const noteEl = document.getElementById('cr-filter-note');
    if (noteEl) {
      if (ui.rangeNotice) {
        noteEl.innerHTML = `<i class="bi bi-exclamation-circle text-warning"></i> ${escapeHtml(ui.rangeNotice)}`;
      } else if (isFullSchemeRange()) {
        noteEl.innerHTML = `<i class="bi bi-info-circle"></i> Showing <strong>full Report_21 cumulative totals</strong> (${fmtDateDMY(ui.schemeStartDate)} to ${fmtDateDMY(ui.asOfDate)}). Pick a custom range (up to ${MAX_CUSTOM_RANGE_DAYS} days) to filter KPIs, table &amp; charts.`;
      } else if (ui.fromDate === ui.toDate) {
        noteEl.innerHTML = `<i class="bi bi-calendar-event text-primary"></i> Filtered to <strong>${fmtDateDMY(ui.fromDate)}</strong> (Report_20 single-day data).`;
      } else {
        const dayCount = enumerateDays(ui.fromDate, ui.toDate).length;
        noteEl.innerHTML = `<i class="bi bi-calendar-range text-primary"></i> Filtered to <strong>${fmtDateDMY(ui.fromDate)} – ${fmtDateDMY(ui.toDate)}</strong> (${dayCount} days summed from Report_20; In Progress = ending balance on ${fmtDateDMY(ui.toDate)}).`;
      }
    }
  }

  function renderBreadcrumbs() {
    // Breadcrumb row intentionally removed per UI preference.
  }

  function filteredRows() {
    const q = ui.tableSearch.trim().toLowerCase();
    if (!q) return ui.rows;
    return ui.rows.filter((r) =>
      String(r.geoName || '').toLowerCase().includes(q) ||
      String(r.geoCode || '').toLowerCase().includes(q) ||
      String(r._blockName || '').toLowerCase().includes(q)
    );
  }

  function renderKpis(rows) {
    const el = document.getElementById('cr-r21-kpis');
    if (!el) return;
    if (ui.loading) {
      el.innerHTML = Array.from({ length: 5 }).map(() => `
        <div class="cr-kpi-card cr-kpi-muted">
          <div class="cr-kpi-label">Loading…</div>
          <div class="cr-kpi-value">—</div>
        </div>
      `).join('');
      return;
    }
    const totals = computeTotals(rows).total;
    const customRange = !isFullSchemeRange();
    const cards = [
      { label: 'Received', value: totals.received, cls: 'primary', icon: 'bi-inbox' },
      { label: 'Approved (from launch)', value: totals.approvedNew, cls: 'good', icon: 'bi-check2-circle' },
      { label: 'Approved (before launch)', value: totals.approvedOld, cls: 'good', icon: 'bi-check-all' },
      { label: 'Rejected (from launch)', value: totals.rejectedNew, cls: 'critical', icon: 'bi-x-circle' },
      { label: customRange ? `In Progress (${fmtDateDMY(ui.toDate)})` : 'In Progress Today', value: totals.inProgress, cls: 'warning', icon: 'bi-hourglass-split' },
    ];
    el.innerHTML = cards.map((c) => `
      <div class="cr-kpi-card cr-kpi-${c.cls}">
        <div class="cr-kpi-top">
          <span class="cr-kpi-label">${escapeHtml(c.label)}</span>
          <i class="bi ${c.icon}"></i>
        </div>
        <div class="cr-kpi-value">${fmtNum(c.value)}</div>
      </div>
    `).join('');
  }

  function renderTable() {
    const wrap = document.getElementById('cr-table-wrap');
    const titleEl = document.getElementById('cr-table-title');
    const metaEl = document.getElementById('cr-table-meta');
    if (!wrap) return;

    const allowProps = canViewPropertyList();
    if (metaEl) {
      if (allowProps) {
        metaEl.textContent = ui.blockCode
          ? 'Click any count to view the property list.'
          : 'Click a row name to drill down, or any count to view the property list.';
      } else {
        metaEl.textContent = 'To view the property list, select a specific District and Taluk / Block with Gram Panchayat set to "All Gram Panchayats".';
      }
    }

    const lvl = levelLabel();
    const dateSuffix = isFullSchemeRange()
      ? `${fmtDateDMY(ui.schemeStartDate)} to ${fmtDateDMY(ui.asOfDate)}`
      : ui.fromDate === ui.toDate
        ? fmtDateDMY(ui.fromDate)
        : `${fmtDateDMY(ui.fromDate)} to ${fmtDateDMY(ui.toDate)}`;

    if (titleEl) {
      titleEl.textContent = `${lvl}-wise Progress — ${locationLabel()} (${dateSuffix})`;
    }

    if (ui.loading) {
      wrap.innerHTML = loadingBlock(ui.loadingMessage);
      return;
    }

    const rows = filteredRows();
    if (!rows.length) {
      wrap.innerHTML = `<div class="cr-state-box">No records match the current filters.</div>`;
      return;
    }

    const totals = computeTotals(rows);
    const canDrill = !ui.blockCode; // District -> Taluk, Taluk -> GP
    const showTalukCol = isAllGpsMode();

    const headerGroupRow = GROUPS.map((g) => `<th colspan="5" class="text-center cr-group-th cr-group-${g.key}">${escapeHtml(g.label)}</th>`).join('');
    const headerSubRow = GROUPS.map((g) =>
      COLUMNS.map((c) => `<th class="text-end cr-sub-th" title="${escapeHtml(c.label)}">${escapeHtml(c.short)}</th>`).join('')
    ).join('');

    const leadHeaders = showTalukCol
      ? `<th rowspan="2" class="cr-sticky-col align-middle">Taluk / Block</th><th rowspan="2" class="cr-sticky-col-2 align-middle">Gram Panchayat</th>`
      : `<th rowspan="2" class="cr-sticky-col align-middle">${escapeHtml(lvl)}</th>`;

    const bodyRows = rows.map((r) => {
      const nameCell = canDrill
        ? `<button type="button" class="cr-row-link" data-drill-code="${escapeHtml(r.geoCode)}" data-drill-name="${escapeHtml(r.geoName)}">${escapeHtml(r.geoName)}</button>`
        : `<span>${escapeHtml(r.geoName)}</span>`;
      const leadCells = showTalukCol
        ? `<td class="cr-sticky-col">${escapeHtml(r._blockName || '—')}</td><td class="cr-sticky-col-2">${nameCell}</td>`
        : `<td class="cr-sticky-col">${nameCell}</td>`;
      const cells = GROUPS.map((g) =>
        COLUMNS.map((c) => {
          const val = Number(r[g.key]?.[c.key] || 0);
          const groupCls = g.key === 'total' ? 'cr-total-col' : '';
          if (val > 0 && allowProps) {
            return `<td class="text-end ${groupCls}"><button type="button" class="cr-cell-btn" data-prop-code="${escapeHtml(r.geoCode)}" data-prop-name="${escapeHtml(r.geoName)}" data-prop-block-code="${escapeHtml(r._blockCode || '')}" data-prop-block-name="${escapeHtml(r._blockName || '')}" data-group="${g.key}" data-col="${c.key}">${fmtNum(val)}</button></td>`;
          }
          if (val > 0) {
            return `<td class="text-end ${groupCls}" title="Select a specific District and Taluk / Block (Gram Panchayat: All Gram Panchayats) to view the property list.">${fmtNum(val)}</td>`;
          }
          return `<td class="text-end text-muted ${groupCls}">0</td>`;
        }).join('')
      ).join('');
      return `<tr>${leadCells}${cells}</tr>`;
    }).join('');

    const footLead = showTalukCol
      ? `<td class="cr-sticky-col fw-bold">Total (${rows.length})</td><td class="cr-sticky-col-2 fw-bold">All GPs</td>`
      : `<td class="cr-sticky-col fw-bold">Total (${rows.length})</td>`;
    const footCells = GROUPS.map((g) =>
      COLUMNS.map((c) => `<td class="text-end fw-semibold ${g.key === 'total' ? 'cr-total-col' : ''}">${fmtNum(totals[g.key]?.[c.key] || 0)}</td>`).join('')
    ).join('');

    wrap.innerHTML = `
      <div class="cr-table-scroll">
        <table class="table table-sm table-bordered cr-table ${showTalukCol ? 'cr-table-all-gp' : ''} mb-0">
          <thead>
            <tr>
              ${leadHeaders}
              ${headerGroupRow}
            </tr>
            <tr>${headerSubRow}</tr>
          </thead>
          <tbody>${bodyRows}</tbody>
          <tfoot>
            <tr class="cr-totals-row">
              ${footLead}
              ${footCells}
            </tr>
          </tfoot>
        </table>
      </div>
    `;

    wrap.querySelectorAll('[data-drill-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.dataset.drillCode;
        const name = btn.dataset.drillName;
        if (!ui.districtCode) {
          applyGeoSelection({ districtCode: code, districtName: name, blockCode: '', blockName: '', gpCode: '', gpName: '' });
        } else if (!ui.blockCode) {
          applyGeoSelection({ districtCode: ui.districtCode, districtName: ui.districtName, blockCode: code, blockName: name, gpCode: '', gpName: '' });
        }
      });
    });

    wrap.querySelectorAll('[data-prop-code]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openPropertyModal({
          geoCode: btn.dataset.propCode,
          geoName: btn.dataset.propName,
          rowBlockCode: btn.dataset.propBlockCode || '',
          rowBlockName: btn.dataset.propBlockName || '',
          group: btn.dataset.group,
          column: btn.dataset.col,
        });
      });
    });
  }

  function dateRangeLabel() {
    return isFullSchemeRange()
      ? `${fmtDateDMY(ui.schemeStartDate)} to ${fmtDateDMY(ui.asOfDate)}`
      : ui.fromDate === ui.toDate
        ? fmtDateDMY(ui.fromDate)
        : `${fmtDateDMY(ui.fromDate)} to ${fmtDateDMY(ui.toDate)}`;
  }

  function computeTopBottomRows(rows) {
    const groupKey = ui.rankGroup || 'total';
    const groupLabel = GROUPS.find((g) => g.key === groupKey)?.label || 'Total';
    const mapped = rows.map((r) => {
      const bucket = r[groupKey] || {};
      const received = Number(bucket.received || 0);
      const approved = Number(bucket.approvedNew || 0) + Number(bucket.approvedOld || 0);
      const rejected = Number(bucket.rejectedNew || 0);
      return {
        taluk: r._blockName || '',
        name: r.geoName || r.geoCode,
        received,
        approved,
        rejected,
      };
    });
    const key = ui.rankBy || 'received';
    const desc = [...mapped].sort((a, b) => (b[key] - a[key]) || (b.received - a.received) || a.name.localeCompare(b.name));
    const asc = [...mapped].sort((a, b) => (a[key] - b[key]) || (a.received - b.received) || a.name.localeCompare(b.name));
    return {
      allRanked: desc,
      top5: desc.slice(0, 5),
      bottom5: asc.slice(0, 5),
      metricLabel: key === 'approved' ? 'Approved' : key === 'rejected' ? 'Rejected' : 'Received',
      groupLabel,
      groupKey,
    };
  }

  function renderTopBottomSection(rows) {
    const wrap = document.getElementById('cr-topbot-wrap');
    const titleEl = document.getElementById('cr-topbot-title');
    const metaEl = document.getElementById('cr-topbot-meta');
    const rankSel = document.getElementById('cr-rank-by');
    const grpSel = document.getElementById('cr-rank-group');
    if (!wrap) return;

    if (rankSel) rankSel.value = ui.rankBy;
    if (grpSel) grpSel.value = ui.rankGroup;
    const lvl = levelLabel();
    const { allRanked, top5, bottom5, metricLabel, groupLabel } = computeTopBottomRows(rows);
    const showTaluk = isAllGpsMode();

    if (titleEl) {
      titleEl.textContent = ui.rankShowAll
        ? `All ${lvl} Progress (${groupLabel}) — ${locationLabel()}`
        : `Top 5 & Bottom 5 ${lvl} Progress (${groupLabel}) — ${locationLabel()}`;
    }
    if (metaEl) {
      metaEl.textContent = `${groupLabel} · Ranked by ${metricLabel} (${dateRangeLabel()}) · Application Received, Approved & Rejected.`;
    }

    const disableExports = ui.loading || !rows.length;
    ['cr-tb-jpg', 'cr-tb-xlsx', 'cr-tb-pdf'].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = disableExports;
    });

    const toggleBtn = document.getElementById('cr-rank-toggle-all');
    if (toggleBtn) {
      if (!ui.loading && rows.length > 5) {
        toggleBtn.hidden = false;
        toggleBtn.innerHTML = ui.rankShowAll
          ? `<i class="bi bi-chevron-up"></i> Only 5`
          : `<i class="bi bi-plus-circle"></i> All (${fmtNum(rows.length)})`;
      } else {
        toggleBtn.hidden = true;
      }
    }

    if (ui.loading) {
      wrap.innerHTML = loadingBlock(ui.loadingMessage);
      return;
    }
    if (!rows.length) {
      wrap.innerHTML = `<div class="cr-state-box">No records available for ranking.</div>`;
      return;
    }

    const sumList = (list) => list.reduce(
      (acc, item) => {
        acc.received += item.received;
        acc.approved += item.approved;
        acc.rejected += item.rejected;
        return acc;
      },
      { received: 0, approved: 0, rejected: 0 }
    );

    const renderMini = (list, heading, isTop, scrollAll = false) => {
      const tot = sumList(list);
      return `
      <div class="cr-rank-box">
        <div class="cr-rank-head ${isTop ? 'cr-rank-head-top' : 'cr-rank-head-bot'}">
          <span><i class="bi ${isTop ? 'bi-trophy-fill' : 'bi-arrow-down-circle-fill'}"></i> ${escapeHtml(heading)}</span>
          <span class="small fw-semibold">${escapeHtml(groupLabel)} · By ${escapeHtml(metricLabel)}</span>
        </div>
        <div class="table-responsive ${scrollAll ? 'cr-rank-all-scroll' : ''}">
          <table class="table table-sm table-bordered mb-0 cr-rank-table">
            <thead>
              <tr>
                <th class="text-center" style="width:40px;">#</th>
                ${showTaluk ? '<th>Taluk / Block</th>' : ''}
                <th>${escapeHtml(lvl)}</th>
                <th class="text-end">Received</th>
                <th class="text-end">Approved</th>
                <th class="text-end">Rejected</th>
              </tr>
            </thead>
            <tbody>
              ${list.map((item, i) => `
                <tr>
                  <td class="text-center fw-semibold">${i + 1}</td>
                  ${showTaluk ? `<td>${escapeHtml(item.taluk || '—')}</td>` : ''}
                  <td class="fw-semibold">${escapeHtml(item.name)}</td>
                  <td class="text-end text-primary fw-semibold">${fmtNum(item.received)}</td>
                  <td class="text-end text-success fw-semibold">${fmtNum(item.approved)}</td>
                  <td class="text-end text-danger fw-semibold">${fmtNum(item.rejected)}</td>
                </tr>
              `).join('')}
            </tbody>
            <tfoot>
              <tr class="cr-rank-tfoot">
                <td class="text-center">—</td>
                ${showTaluk ? `<td colspan="2">Total (${list.length})</td>` : `<td>Total (${list.length})</td>`}
                <td class="text-end text-primary">${fmtNum(tot.received)}</td>
                <td class="text-end text-success">${fmtNum(tot.approved)}</td>
                <td class="text-end text-danger">${fmtNum(tot.rejected)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `;
    };

    wrap.innerHTML = ui.rankShowAll
      ? renderMini(allRanked, `All ${lvl} (${allRanked.length})`, true, true)
      : `<div class="cr-topbot-grid">
          ${renderMini(top5, `Top 5 ${lvl}`, true)}
          ${renderMini(bottom5, `Bottom 5 ${lvl}`, false)}
        </div>`;
  }

  function computeTopBottomColWidths(measureFn, list, lvl, showTaluk, tot) {
    const idxW = 34;
    const numPad = 20;
    const recvW = Math.max(measureFn('Received', true), measureFn(fmtNum(tot.received), true)) + numPad;
    const apprW = Math.max(measureFn('Approved', true), measureFn(fmtNum(tot.approved), true)) + numPad;
    const rejW = Math.max(measureFn('Rejected', true), measureFn(fmtNum(tot.rejected), true)) + numPad;

    const talukNeeded = showTaluk
      ? Math.max(measureFn('Taluk / Block', true), ...list.map((i) => measureFn(i.taluk || '—', false)), measureFn(`Total (${list.length})`, true)) + 22
      : 0;
    const talukW = showTaluk ? Math.min(Math.max(talukNeeded, 92), 200) : 0;

    const nameNeeded = Math.max(
      measureFn(lvl, true),
      ...list.map((i) => measureFn(i.name || '', true)),
      !showTaluk ? measureFn(`Total (${list.length})`, true) : 0
    ) + 24;
    const nameW = Math.min(Math.max(nameNeeded, 110), 270);

    const cols = showTaluk
      ? [
          { label: '#', w: idxW, align: 'center' },
          { label: 'Taluk / Block', w: talukW, align: 'left' },
          { label: lvl, w: nameW, align: 'left' },
          { label: 'Received', w: recvW, align: 'right' },
          { label: 'Approved', w: apprW, align: 'right' },
          { label: 'Rejected', w: rejW, align: 'right' },
        ]
      : [
          { label: '#', w: idxW, align: 'center' },
          { label: lvl, w: nameW, align: 'left' },
          { label: 'Received', w: recvW, align: 'right' },
          { label: 'Approved', w: apprW, align: 'right' },
          { label: 'Rejected', w: rejW, align: 'right' },
        ];
    const totalW = cols.reduce((s, c) => s + c.w, 0);
    return { cols, totalW };
  }

  function sumRankRows(list) {
    return list.reduce(
      (acc, it) => {
        acc.received += it.received;
        acc.approved += it.approved;
        acc.rejected += it.rejected;
        return acc;
      },
      { received: 0, approved: 0, rejected: 0 }
    );
  }

  function buildTopBottomCanvas(rows) {
    const lvl = levelLabel();
    const showTaluk = isAllGpsMode();
    const { allRanked, top5, bottom5, metricLabel, groupLabel } = computeTopBottomRows(rows);
    const isAllMode = ui.rankShowAll;

    // Measure text accurately using a scratch context so table width auto-fits tightly to content
    const mCanvas = document.createElement('canvas');
    const mCtx = mCanvas.getContext('2d');
    const measureFn = (txt, bold) => {
      mCtx.font = `${bold ? 'bold ' : ''}12px system-ui, -apple-system, Segoe UI, sans-serif`;
      return mCtx.measureText(String(txt ?? '')).width;
    };

    const refList = isAllMode ? allRanked : [...top5, ...bottom5];
    const refTot = isAllMode ? sumRankRows(allRanked) : {
      received: Math.max(sumRankRows(top5).received, sumRankRows(bottom5).received),
      approved: Math.max(sumRankRows(top5).approved, sumRankRows(bottom5).approved),
      rejected: Math.max(sumRankRows(top5).rejected, sumRankRows(bottom5).rejected),
    };
    const { cols, totalW } = computeTopBottomColWidths(measureFn, refList, lvl, showTaluk, refTot);

    const pad = 24;
    const tableW = Math.max(totalW, 430);
    // Distribute any minimal extra width evenly into name column only
    if (tableW > totalW) {
      const nameColIdx = showTaluk ? 2 : 1;
      cols[nameColIdx].w += (tableW - totalW);
    }

    const scale = 2;
    const width = tableW + pad * 2;
    const rowH = isAllMode && allRanked.length > 35 ? 24 : 30;
    const headH = 29;
    const bannerH = 34;
    const totalH = 29;
    const headerBlockH = 76;
    const gapBetweenTables = 18;

    const sectionHeight = (count) => bannerH + headH + Math.max(count, 1) * rowH + totalH;
    const totalBodyH = isAllMode
      ? sectionHeight(allRanked.length)
      : sectionHeight(top5.length) + gapBetweenTables + sectionHeight(bottom5.length);
    const height = headerBlockH + totalBodyH + pad + 20;

    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#1e40af';
    ctx.fillRect(0, 0, width, 5);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 17px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(
      isAllMode
        ? `eSwathu Report_21 — All ${lvl} (${groupLabel})`
        : `eSwathu Report_21 — Top 5 & Bottom 5 ${lvl} (${groupLabel})`,
      pad,
      32
    );

    ctx.fillStyle = '#475569';
    ctx.font = '11.5px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(`${locationLabel()}  |  ${dateRangeLabel()}  |  ${groupLabel} · By ${metricLabel}`, pad, 52);

    const trunc = (txt, maxW) => {
      const s = String(txt ?? '');
      if (ctx.measureText(s).width <= maxW) return s;
      let out = s;
      while (out.length > 1 && ctx.measureText(out + '…').width > maxW) out = out.slice(0, -1);
      return out + '…';
    };

    const drawTable = (list, x, y, title, bannerBg, bannerFg, borderCol) => {
      const tH = sectionHeight(list.length);
      const tot = sumRankRows(list);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, tableW, tH);

      ctx.fillStyle = bannerBg;
      ctx.fillRect(x, y, tableW, bannerH);
      ctx.fillStyle = bannerFg;
      ctx.font = 'bold 13.5px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(title, x + 10, y + 22);
      ctx.font = '600 11px system-ui, -apple-system, Segoe UI, sans-serif';
      const byTxt = `${groupLabel} · By ${metricLabel}`;
      ctx.fillText(byTxt, x + tableW - ctx.measureText(byTxt).width - 10, y + 21);

      const hy = y + bannerH;
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(x, hy, tableW, headH);
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 11.5px system-ui, -apple-system, Segoe UI, sans-serif';
      let cx = x;
      for (const c of cols) {
        if (c.align === 'right') ctx.fillText(c.label, cx + c.w - ctx.measureText(c.label).width - 8, hy + 19);
        else if (c.align === 'center') ctx.fillText(c.label, cx + (c.w - ctx.measureText(c.label).width) / 2, hy + 19);
        else ctx.fillText(c.label, cx + 8, hy + 19);
        cx += c.w;
      }

      list.forEach((item, idx) => {
        const ry = hy + headH + idx * rowH;
        ctx.fillStyle = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
        ctx.fillRect(x, ry, tableW, rowH);

        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(x, ry);
        ctx.lineTo(x + tableW, ry);
        ctx.stroke();

        const vals = showTaluk
          ? [String(idx + 1), item.taluk || '—', item.name, fmtNum(item.received), fmtNum(item.approved), fmtNum(item.rejected)]
          : [String(idx + 1), item.name, fmtNum(item.received), fmtNum(item.approved), fmtNum(item.rejected)];
        const colors = showTaluk
          ? ['#334155', '#334155', '#0f172a', '#1d4ed8', '#15803d', '#b91c1c']
          : ['#334155', '#0f172a', '#1d4ed8', '#15803d', '#b91c1c'];

        let dx = x;
        const textY = ry + Math.round(rowH * 0.64);
        cols.forEach((c, ci) => {
          ctx.fillStyle = colors[ci];
          ctx.font = (ci === (showTaluk ? 2 : 1) || ci >= (showTaluk ? 3 : 2))
            ? '600 11.5px system-ui, -apple-system, Segoe UI, sans-serif'
            : '11.5px system-ui, -apple-system, Segoe UI, sans-serif';
          const text = trunc(vals[ci], c.w - 14);
          if (c.align === 'right') ctx.fillText(text, dx + c.w - ctx.measureText(text).width - 8, textY);
          else if (c.align === 'center') ctx.fillText(text, dx + (c.w - ctx.measureText(text).width) / 2, textY);
          else ctx.fillText(text, dx + 8, textY);
          dx += c.w;
        });
      });

      const ty = hy + headH + list.length * rowH;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(x, ty, tableW, totalH);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, ty);
      ctx.lineTo(x + tableW, ty);
      ctx.stroke();

      const totVals = showTaluk
        ? ['—', `Total (${list.length})`, '', fmtNum(tot.received), fmtNum(tot.approved), fmtNum(tot.rejected)]
        : ['—', `Total (${list.length})`, fmtNum(tot.received), fmtNum(tot.approved), fmtNum(tot.rejected)];
      const totColors = showTaluk
        ? ['#0f172a', '#0f172a', '#0f172a', '#1d4ed8', '#15803d', '#b91c1c']
        : ['#0f172a', '#0f172a', '#1d4ed8', '#15803d', '#b91c1c'];

      let tx = x;
      cols.forEach((c, ci) => {
        ctx.fillStyle = totColors[ci];
        ctx.font = 'bold 11.5px system-ui, -apple-system, Segoe UI, sans-serif';
        const text = totVals[ci];
        if (c.align === 'right') ctx.fillText(text, tx + c.w - ctx.measureText(text).width - 8, ty + 19);
        else if (c.align === 'center') ctx.fillText(text, tx + (c.w - ctx.measureText(text).width) / 2, ty + 19);
        else ctx.fillText(text, tx + 8, ty + 19);
        tx += c.w;
      });

      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, tableW, tH);
      return tH;
    };

    if (isAllMode) {
      drawTable(allRanked, pad, headerBlockH, `All ${lvl} (${allRanked.length})`, '#dcfce7', '#166534', '#86efac');
    } else {
      const h1 = drawTable(top5, pad, headerBlockH, `Top 5 ${lvl}`, '#dcfce7', '#166534', '#86efac');
      drawTable(bottom5, pad, headerBlockH + h1 + gapBetweenTables, `Bottom 5 ${lvl}`, '#fee2e2', '#991b1b', '#fca5a5');
    }

    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(`eSwathu Command Center · ${new Date().toLocaleString('en-IN')}`, pad, height - 9);

    return canvas;
  }

  function downloadDataUrl(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function topBottomFilename(ext) {
    const loc = locationLabel().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const mode = ui.rankShowAll ? 'all' : 'top5-bottom5';
    const tag = isFullSchemeRange() ? `asof-${ui.asOfDate}` : `${ui.fromDate}-to-${ui.toDate}`;
    return `report21-${mode}-${ui.rankGroup}-${loc}-${ui.rankBy}-${tag}.${ext}`;
  }

  function exportTopBottomImage() {
    const rows = filteredRows();
    if (!rows.length) return;
    const canvas = buildTopBottomCanvas(rows);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    downloadDataUrl(dataUrl, topBottomFilename('jpg'));
    showToast('Downloaded JPG image.', 'success', 2200);
  }

  function exportTopBottomExcel() {
    const rows = filteredRows();
    if (!rows.length) return;
    if (!window.XLSX) {
      showToast('SheetJS (XLSX) library is not loaded.', 'error');
      return;
    }
    const lvl = levelLabel();
    const showTaluk = isAllGpsMode();
    const { allRanked, top5, bottom5, groupLabel } = computeTopBottomRows(rows);

    const buildSheet = (list) => {
      const tot = list.reduce(
        (acc, it) => {
          acc.received += it.received;
          acc.approved += it.approved;
          acc.rejected += it.rejected;
          return acc;
        },
        { received: 0, approved: 0, rejected: 0 }
      );
      const out = list.map((item, i) => (
        showTaluk
          ? { Rank: i + 1, 'Taluk / Block': item.taluk, [lvl]: item.name, Received: item.received, Approved: item.approved, Rejected: item.rejected }
          : { Rank: i + 1, [lvl]: item.name, Received: item.received, Approved: item.approved, Rejected: item.rejected }
      ));
      out.push(
        showTaluk
          ? { Rank: '', 'Taluk / Block': `Total (${list.length})`, [lvl]: '', Received: tot.received, Approved: tot.approved, Rejected: tot.rejected }
          : { Rank: '', [lvl]: `Total (${list.length})`, Received: tot.received, Approved: tot.approved, Rejected: tot.rejected }
      );
      const ws = window.XLSX.utils.json_to_sheet(out);
      // Auto-fit column widths to content
      const headers = Object.keys(out[0] || {});
      ws['!cols'] = headers.map((h) => {
        let max = h.length;
        for (const r of out) {
          const len = String(r[h] ?? '').length;
          if (len > max) max = len;
        }
        return { wch: Math.min(Math.max(max + 3, 10), 42) };
      });
      return ws;
    };

    const wb = window.XLSX.utils.book_new();
    if (ui.rankShowAll) {
      window.XLSX.utils.book_append_sheet(wb, buildSheet(allRanked), `All (${groupLabel})`.slice(0, 31));
    } else {
      window.XLSX.utils.book_append_sheet(wb, buildSheet(top5), `Top 5 (${groupLabel})`.slice(0, 31));
      window.XLSX.utils.book_append_sheet(wb, buildSheet(bottom5), `Bottom 5 (${groupLabel})`.slice(0, 31));
    }
    window.XLSX.writeFile(wb, topBottomFilename('xlsx'));
    showToast('Downloaded Excel file.', 'success', 2200);
  }

  async function ensureJsPdf() {
    if (window.jspdf?.jsPDF) return window.jspdf.jsPDF;
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load jsPDF library'));
      document.head.appendChild(s);
    });
    return window.jspdf.jsPDF;
  }

  async function exportTopBottomPdf() {
    const rows = filteredRows();
    if (!rows.length) return;
    const lvl = levelLabel();
    const showTaluk = isAllGpsMode();
    const { allRanked, top5, bottom5, metricLabel, groupLabel } = computeTopBottomRows(rows);
    const isAllMode = ui.rankShowAll;

    try {
      const JsPDF = await ensureJsPdf();
      // Pure vector A4 Portrait PDF -> crisp selectable text, tiny file size (~15-40 KB instead of 14.9 MB!)
      const doc = new JsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();   // 595.28 pt
      const pageH = doc.internal.pageSize.getHeight();  // 841.89 pt
      const margin = 32;
      const maxTableW = pageW - margin * 2;
      const rowH = 19;
      const headH = 20;
      const bannerH = 22;

      const pdfMeasure = (txt, bold) => {
        doc.setFont('helvetica', bold ? 'bold' : 'normal');
        doc.setFontSize(8.5);
        return doc.getTextWidth(String(txt ?? ''));
      };

      const refList = isAllMode ? allRanked : [...top5, ...bottom5];
      const refTot = isAllMode ? sumRankRows(allRanked) : {
        received: Math.max(sumRankRows(top5).received, sumRankRows(bottom5).received),
        approved: Math.max(sumRankRows(top5).approved, sumRankRows(bottom5).approved),
        rejected: Math.max(sumRankRows(top5).rejected, sumRankRows(bottom5).rejected),
      };
      const { cols, totalW } = computeTopBottomColWidths(pdfMeasure, refList, lvl, showTaluk, refTot);

      // Fit proportionally if wider than printable A4 width
      const scaleW = totalW > maxTableW ? (maxTableW / totalW) : 1;
      cols.forEach((c) => { c.w = c.w * scaleW; });
      const drawTableW = Math.min(totalW, maxTableW);
      const startX = (pageW - drawTableW) / 2;

      const drawPageHeader = () => {
        doc.setFillColor(30, 64, 175);
        doc.rect(0, 0, pageW, 5, 'F');
        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13.5);
        doc.text(
          isAllMode
            ? `eSwathu Report_21 - All ${lvl} Progress (${groupLabel})`
            : `eSwathu Report_21 - Top 5 & Bottom 5 ${lvl} Progress (${groupLabel})`,
          startX,
          28
        );
        doc.setTextColor(71, 85, 105);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.text(`${locationLabel()}  |  Period: ${dateRangeLabel()}  |  Type: ${groupLabel}  |  Ranked by: ${metricLabel}`, startX, 43);
      };

      const drawCellText = (text, x, y, w, align, colorRgb, bold) => {
        doc.setFont('helvetica', bold ? 'bold' : 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(colorRgb[0], colorRgb[1], colorRgb[2]);
        let s = String(text ?? '');
        const maxT = w - 8;
        if (doc.getTextWidth(s) > maxT) {
          while (s.length > 1 && doc.getTextWidth(s + '...') > maxT) s = s.slice(0, -1);
          s += '...';
        }
        if (align === 'right') doc.text(s, x + w - 5, y, { align: 'right' });
        else if (align === 'center') doc.text(s, x + w / 2, y, { align: 'center' });
        else doc.text(s, x + 5, y);
      };

      const drawSection = (list, yStart, title, bgRgb, fgRgb, borderRgb) => {
        let y = yStart;
        const tot = sumRankRows(list);

        const drawBannerAndHead = () => {
          doc.setFillColor(...bgRgb);
          doc.setDrawColor(...borderRgb);
          doc.rect(startX, y, drawTableW, bannerH, 'FD');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(...fgRgb);
          doc.text(title, startX + 7, y + 14.5);
          doc.setFontSize(8);
          doc.text(`${groupLabel} · By ${metricLabel}`, startX + drawTableW - 7, y + 14, { align: 'right' });
          y += bannerH;

          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(203, 213, 225);
          doc.rect(startX, y, drawTableW, headH, 'FD');
          let hx = startX;
          for (const c of cols) {
            drawCellText(c.label, hx, y + 13, c.w, c.align, [51, 65, 85], true);
            hx += c.w;
          }
          y += headH;
        };

        if (y + bannerH + headH + rowH * 2 > pageH - margin) {
          doc.addPage();
          drawPageHeader();
          y = 58;
        }
        drawBannerAndHead();

        list.forEach((item, idx) => {
          if (y + rowH > pageH - margin - 20) {
            doc.addPage();
            drawPageHeader();
            y = 58;
            drawBannerAndHead();
          }
          doc.setFillColor(idx % 2 === 1 ? 248 : 255, idx % 2 === 1 ? 250 : 255, idx % 2 === 1 ? 252 : 255);
          doc.setDrawColor(226, 232, 240);
          doc.rect(startX, y, drawTableW, rowH, 'FD');

          const vals = showTaluk
            ? [String(idx + 1), item.taluk || '-', item.name, fmtNum(item.received), fmtNum(item.approved), fmtNum(item.rejected)]
            : [String(idx + 1), item.name, fmtNum(item.received), fmtNum(item.approved), fmtNum(item.rejected)];
          const colors = showTaluk
            ? [[51, 65, 85], [51, 65, 85], [15, 23, 42], [29, 78, 216], [21, 128, 61], [185, 28, 28]]
            : [[51, 65, 85], [15, 23, 42], [29, 78, 216], [21, 128, 61], [185, 28, 28]];

          let dx = startX;
          cols.forEach((c, ci) => {
            const bold = ci === (showTaluk ? 2 : 1) || ci >= (showTaluk ? 3 : 2);
            drawCellText(vals[ci], dx, y + 12.5, c.w, c.align, colors[ci], bold);
            dx += c.w;
          });
          y += rowH;
        });

        // Total row
        if (y + headH > pageH - margin - 14) {
          doc.addPage();
          drawPageHeader();
          y = 58;
        }
        doc.setFillColor(226, 232, 240);
        doc.setDrawColor(100, 116, 139);
        doc.rect(startX, y, drawTableW, headH, 'FD');
        const totVals = showTaluk
          ? ['-', `Total (${list.length})`, '', fmtNum(tot.received), fmtNum(tot.approved), fmtNum(tot.rejected)]
          : ['-', `Total (${list.length})`, fmtNum(tot.received), fmtNum(tot.approved), fmtNum(tot.rejected)];
        const totColors = showTaluk
          ? [[15, 23, 42], [15, 23, 42], [15, 23, 42], [29, 78, 216], [21, 128, 61], [185, 28, 28]]
          : [[15, 23, 42], [15, 23, 42], [29, 78, 216], [21, 128, 61], [185, 28, 28]];
        let tx = startX;
        cols.forEach((c, ci) => {
          drawCellText(totVals[ci], tx, y + 13, c.w, c.align, totColors[ci], true);
          tx += c.w;
        });
        return y + headH;
      };

      drawPageHeader();
      if (isAllMode) {
        drawSection(allRanked, 58, `All ${lvl} (${allRanked.length})`, [220, 252, 231], [22, 101, 52], [134, 239, 172]);
      } else {
        const yAfterTop = drawSection(top5, 58, `Top 5 ${lvl}`, [220, 252, 231], [22, 101, 52], [134, 239, 172]);
        drawSection(bottom5, yAfterTop + 20, `Bottom 5 ${lvl}`, [254, 226, 226], [153, 27, 27], [252, 165, 165]);
      }

      const pages = doc.internal.getNumberOfPages();
      for (let p = 1; p <= pages; p++) {
        doc.setPage(p);
        doc.setTextColor(148, 163, 184);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.text(`eSwathu Command Center · ${new Date().toLocaleString('en-IN')}`, startX, pageH - 14);
        doc.text(`Page ${p} of ${pages}`, pageW - startX, pageH - 14, { align: 'right' });
      }

      doc.save(topBottomFilename('pdf'));
      showToast('Downloaded PDF file (A4 Portrait).', 'success', 2200);
    } catch {
      const canvas = buildTopBottomCanvas(rows);
      const imgData = canvas.toDataURL('image/jpeg', 0.88);
      const w = window.open('', '_blank', 'width=850,height=1000');
      if (w) {
        w.document.write(`<!doctype html><html><head><title>Top 5 & Bottom 5 Report</title><style>@page{size:A4 portrait;margin:10mm;}</style></head><body style="margin:0;text-align:center;"><img src="${imgData}" style="max-width:100%;height:auto;" onload="window.print();"/></body></html>`);
        w.document.close();
      } else {
        showToast('Pop-up blocked — allow pop-ups or use JPG export.', 'warning');
      }
    }
  }

  function renderCharts(rows) {
    destroyCharts(charts);
    renderTopBottomSection(rows);

    const actTitle = document.getElementById('cr-activity-title');
    const inpTitle = document.getElementById('cr-inprogress-title');
    const lvl = levelLabel();
    if (actTitle) actTitle.textContent = `${lvl}-wise Activity (${locationLabel()})`;
    if (inpTitle) inpTitle.textContent = `${lvl}-wise In Progress by Property Type`;

    if (!window.Chart || ui.loading || !rows.length) return;

    const topRows = [...rows].sort((a, b) => (b.total?.received || 0) - (a.total?.received || 0)).slice(0, 15);
    const labels = topRows.map((r) => r.geoName || r.geoCode);

    const actCanvas = document.getElementById('cr-activity-chart');
    if (actCanvas) {
      charts.push(new window.Chart(actCanvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'Received', data: topRows.map((r) => r.total?.received || 0), backgroundColor: '#2563eb' },
            { label: 'Approved (all)', data: topRows.map((r) => (r.total?.approvedNew || 0) + (r.total?.approvedOld || 0)), backgroundColor: '#16a34a' },
            { label: 'Rejected', data: topRows.map((r) => r.total?.rejectedNew || 0), backgroundColor: '#dc2626' },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'top', labels: { boxWidth: 12 } } },
          scales: {
            x: { ticks: { maxRotation: 45, minRotation: 0, font: { size: 10 } } },
            y: { beginAtZero: true, ticks: { callback: (v) => Number(v).toLocaleString('en-IN') } },
          },
        },
      }));
    }

    const inpCanvas = document.getElementById('cr-inprogress-chart');
    if (inpCanvas) {
      charts.push(new window.Chart(inpCanvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'Gramathana', data: topRows.map((r) => r.gramathana?.inProgress || 0), backgroundColor: '#3b82f6' },
            { label: '11-A', data: topRows.map((r) => r.form11A?.inProgress || 0), backgroundColor: '#8b5cf6' },
            { label: '11-B', data: topRows.map((r) => r.form11B?.inProgress || 0), backgroundColor: '#f59e0b' },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'top', labels: { boxWidth: 12 } } },
          scales: {
            x: { stacked: true, ticks: { maxRotation: 45, minRotation: 0, font: { size: 10 } } },
            y: { stacked: true, beginAtZero: true, ticks: { callback: (v) => Number(v).toLocaleString('en-IN') } },
          },
        },
      }));
    }
  }

  function renderAll() {
    if (!isAlive()) return;
    const subEl = document.getElementById('cr-r21-subtitle');
    if (subEl) {
      subEl.textContent = isFullSchemeRange()
        ? `Bhu-Guarantee progress from ${fmtDateDMY(ui.schemeStartDate)} to ${fmtDateDMY(ui.asOfDate)} — ${locationLabel()}`
        : `Bhu-Guarantee filtered progress (${fmtDateDMY(ui.fromDate)} to ${fmtDateDMY(ui.toDate)}) — ${locationLabel()}`;
    }

    const warnEl = document.getElementById('cr-r21-warning');
    if (warnEl) warnEl.innerHTML = ui.scope?.warning ? errorBlock(ui.scope.warning) : '';

    const errEl = document.getElementById('cr-r21-error');
    if (errEl) errEl.innerHTML = ui.error ? errorBlock(ui.error) : '';

    populateDropdowns();
    renderBreadcrumbs();
    const rows = filteredRows();
    renderKpis(rows);
    renderTable();
    renderCharts(rows);
  }

  async function fetchReport20GeoForDay(dateStr) {
    const cacheKey = `${dateStr}|${ui.districtCode || 'ALL'}|${ui.blockCode || ''}|${ui.gpCode || ''}|${ui.scope?.lockedDivisionCode || ''}`;
    if (dayGeoCache.has(cacheKey)) return dayGeoCache.get(cacheKey);

    let rows = [];
    if (isAllGpsMode() && ui.districtCode) {
      const meta = districtDivisionInfo(ui.districtCode, ui.districtName, ui.liveDistrictMetaMap);
      const blockChunks = await runWithConcurrency(ui.blocks, 3, async (b) => {
        const res = await eswathuApi.report20.geo({
          date: dateStr,
          divisionCode: meta.divisionCode,
          districtCode: ui.districtCode,
          blockCode: b.geoCode,
        });
        const list = Array.isArray(res) ? res : (res?.rows || []);
        return list.map((g) => ({ ...g, _blockCode: String(b.geoCode), _blockName: b.geoName }));
      });
      rows = blockChunks.flat().sort((a, b) =>
        String(a._blockName || '').localeCompare(String(b._blockName || '')) ||
        String(a.geoName || '').localeCompare(String(b.geoName || ''))
      );
      if (ui.gpCode) rows = rows.filter((r) => String(r.geoCode) === String(ui.gpCode));
    } else if (ui.districtCode) {
      const meta = districtDivisionInfo(ui.districtCode, ui.districtName, ui.liveDistrictMetaMap);
      const params = { date: dateStr, divisionCode: meta.divisionCode, districtCode: ui.districtCode };
      if (ui.blockCode) params.blockCode = ui.blockCode;
      if (ui.gpCode) params.gpCode = ui.gpCode;
      const res = await eswathuApi.report20.geo(params);
      rows = Array.isArray(res) ? res : (res?.rows || []);
      if (ui.blockCode && ui.blockCode !== ALL_GP_VALUE) {
        rows = rows.map((g) => ({ ...g, _blockCode: ui.blockCode, _blockName: ui.blockName }));
      }
    } else if (ui.scope?.isDivisionLocked && ui.scope.lockedDivisionCode) {
      const res = await eswathuApi.report20.geo({ date: dateStr, divisionCode: ui.scope.lockedDivisionCode });
      rows = Array.isArray(res) ? res : (res?.rows || []);
    } else {
      const all = await Promise.all([1, 2, 3, 4].map((dc) => eswathuApi.report20.geo({ date: dateStr, divisionCode: dc })));
      rows = all.flat().sort((a, b) => String(a.geoName).localeCompare(String(b.geoName)));
    }

    dayGeoCache.set(cacheKey, rows);
    return rows;
  }

  async function fetchAllGpsForDistrictReport21(token) {
    const cacheKey = String(ui.districtCode);
    if (allGpsReport21Cache.has(cacheKey)) {
      const cached = allGpsReport21Cache.get(cacheKey);
      ui.gps = cached.map((g) => ({
        geoCode: String(g.geoCode),
        geoName: g.geoName,
        _blockCode: g._blockCode,
        _blockName: g._blockName,
      }));
      return ui.gpCode ? cached.filter((g) => String(g.geoCode) === String(ui.gpCode)) : cached;
    }

    // Ensure blocks are known first
    if (!ui.blocks.length) {
      const bRes = await eswathuApi.report21.geo({ districtCode: ui.districtCode });
      if (token !== ui.renderToken || !isAlive()) return [];
      ui.blocks = (bRes.rows || [])
        .map((r) => ({ geoCode: String(r.geoCode), geoName: r.geoName }))
        .sort((a, b) => a.geoName.localeCompare(b.geoName));
    }

    let done = 0;
    const total = ui.blocks.length;
    setLoadingProgress(`Loading all Gram Panchayats (${done} / ${total} taluks)…`);

    // Lower concurrency (3) + client-side retry avoids transient "Failed to fetch" on large districts
    const chunks = await runWithConcurrency(ui.blocks, 3, async (b) => {
      const res = await eswathuApi.report21.geo({ districtCode: ui.districtCode, blockCode: b.geoCode });
      done++;
      if (token === ui.renderToken && isAlive()) {
        setLoadingProgress(`Loading all Gram Panchayats (${done} / ${total} taluks)…`);
      }
      return (res.rows || []).map((g) => ({ ...g, _blockCode: String(b.geoCode), _blockName: b.geoName }));
    });

    const allGps = chunks.flat().sort((a, b) =>
      String(a._blockName || '').localeCompare(String(b._blockName || '')) ||
      String(a.geoName || '').localeCompare(String(b.geoName || ''))
    );
    allGpsReport21Cache.set(cacheKey, allGps);
    ui.gps = allGps.map((g) => ({
      geoCode: String(g.geoCode),
      geoName: g.geoName,
      _blockCode: g._blockCode,
      _blockName: g._blockName,
    }));
    if (ui.gpCode) {
      return allGps.filter((g) => String(g.geoCode) === String(ui.gpCode));
    }
    return allGps;
  }

  async function ensureDistrictCatalogAndScope() {
    if (ui.scopeInitialized) return;
    const [r21Res, r8Res] = await Promise.all([
      eswathuApi.report21.geo({}),
      eswathuApi.report8.districts().catch(() => []),
    ]);

    if (Array.isArray(r8Res)) {
      for (const d of r8Res) {
        if (d.districtCode == null) continue;
        const divNorm = normalizeDivisionName(d.divisionName);
        ui.liveDistrictMetaMap.set(String(d.districtCode), {
          name: d.district,
          divisionName: divNorm,
          divisionCode: DIVISION_CODE_BY_NAME[divNorm] || null,
        });
      }
    }

    ui.schemeStartDate = r21Res.schemeStartDate || '2026-10-12';
    ui.asOfDate = r21Res.asOfDate || todayIso();
    if (!ui.fromDate) ui.fromDate = ui.schemeStartDate;
    if (!ui.toDate) ui.toDate = ui.asOfDate;

    ui.allDistricts = (r21Res.rows || [])
      .map((r) => ({ geoCode: String(r.geoCode), geoName: r.geoName }))
      .sort((a, b) => a.geoName.localeCompare(b.geoName));

    ui.scope = resolveCoreReportScope(getState().session, ui.allDistricts, ui.liveDistrictMetaMap);
    ui.scopeInitialized = true;

    if (ui.scope.isDistrictLocked && ui.scope.lockedDistrictCode) {
      ui.districtCode = ui.scope.lockedDistrictCode;
      ui.districtName = ui.scope.lockedDistrict;
      const bRes = await eswathuApi.report21.geo({ districtCode: ui.districtCode });
      ui.blocks = (bRes.rows || [])
        .map((r) => ({ geoCode: String(r.geoCode), geoName: r.geoName }))
        .sort((a, b) => a.geoName.localeCompare(b.geoName));
      ui.rows = bRes.rows || [];
    } else if (ui.scope.isDivisionLocked) {
      ui.rows = (r21Res.rows || []).filter((r) => ui.scope.allowedDistrictCodes.has(String(r.geoCode)));
    } else {
      ui.rows = r21Res.rows || [];
    }
  }

  async function fetchGeoData() {
    const token = ++ui.renderToken;
    ui.loading = true;
    ui.loadingMessage = 'Loading live data from eSwathu…';
    ui.error = null;
    ui.rangeNotice = null;
    renderAll();

    try {
      if (!ui.scopeInitialized) {
        await ensureDistrictCatalogAndScope();
        if (token !== ui.renderToken || !isAlive()) return;
        ui.loading = false;
        renderAll();
        return;
      }

      if (!isFullSchemeRange()) {
        const f = ui.fromDate || ui.schemeStartDate;
        const t = ui.toDate || ui.asOfDate;
        const days = enumerateDays(f, t);

        if (days.length > MAX_CUSTOM_RANGE_DAYS) {
          ui.rangeNotice = `Custom table date range is limited to ${MAX_CUSTOM_RANGE_DAYS} days (selected ${days.length} days). Showing full cumulative Report_21 totals.`;
          // Fall through to Report_21 below so table still loads cleanly
        } else {
          // Ensure blocks list is loaded if district is selected and All GPs mode is active
          if (isAllGpsMode() && ui.districtCode && !ui.blocks.length) {
            const bRes = await eswathuApi.report21.geo({ districtCode: ui.districtCode });
            if (token !== ui.renderToken || !isAlive()) return;
            ui.blocks = (bRes.rows || [])
              .map((r) => ({ geoCode: String(r.geoCode), geoName: r.geoName }))
              .sort((a, b) => a.geoName.localeCompare(b.geoName));
          }

          let done = 0;
          setLoadingProgress(days.length === 1
            ? `Loading ${fmtDateDMY(days[0])} from Report_20…`
            : `Aggregating date range (0 / ${days.length} days)…`);

          const dayResults = await runWithConcurrency(days, 3, async (day) => {
            const res = await fetchReport20GeoForDay(day);
            done++;
            if (token === ui.renderToken && isAlive() && days.length > 1) {
              setLoadingProgress(`Aggregating date range (${done} / ${days.length} days)…`);
            }
            return res;
          });
          if (token !== ui.renderToken || !isAlive()) return;
          ui.rows = aggregateGeoSnapshots(dayResults);
          if (isAllGpsMode()) {
            ui.rows.sort((a, b) =>
              String(a._blockName || '').localeCompare(String(b._blockName || '')) ||
              String(a.geoName || '').localeCompare(String(b.geoName || ''))
            );
          }

          // Keep cascading dropdowns populated even during custom date range
          if (ui.districtCode && !ui.blockCode) {
            ui.blocks = ui.rows.map((r) => ({ geoCode: String(r.geoCode), geoName: r.geoName })).sort((a, b) => a.geoName.localeCompare(b.geoName));
          }
          if (ui.blockCode && !ui.gpCode) {
            ui.gps = ui.rows.map((r) => ({
              geoCode: String(r.geoCode),
              geoName: r.geoName,
              _blockCode: r._blockCode,
              _blockName: r._blockName,
            })).sort((a, b) => a.geoName.localeCompare(b.geoName));
          }

          ui.loading = false;
          renderAll();
          return;
        }
      }

      // Full cumulative Report_21 fetch
      if (isAllGpsMode() && ui.districtCode) {
        ui.rows = await fetchAllGpsForDistrictReport21(token);
      } else {
        const params = {};
        if (ui.districtCode) params.districtCode = ui.districtCode;
        if (ui.blockCode && ui.blockCode !== ALL_GP_VALUE) params.blockCode = ui.blockCode;
        if (ui.gpCode) params.gpCode = ui.gpCode;

        const res = await eswathuApi.report21.geo(params);
        if (token !== ui.renderToken || !isAlive()) return;
        ui.schemeStartDate = res.schemeStartDate || ui.schemeStartDate;
        ui.asOfDate = res.asOfDate || ui.asOfDate;

        let rows = res.rows || [];
        if (!ui.districtCode && ui.scope?.isDivisionLocked) {
          rows = rows.filter((r) => ui.scope.allowedDistrictCodes.has(String(r.geoCode)));
        }
        if (ui.blockCode && ui.blockCode !== ALL_GP_VALUE) {
          rows = rows.map((g) => ({ ...g, _blockCode: ui.blockCode, _blockName: ui.blockName }));
        }
        ui.rows = rows;

        if (!ui.districtCode && !ui.scope?.isDivisionLocked) {
          ui.allDistricts = rows.map((r) => ({ geoCode: String(r.geoCode), geoName: r.geoName })).sort((a, b) => a.geoName.localeCompare(b.geoName));
        }
        if (ui.districtCode && !ui.blockCode) {
          ui.blocks = rows.map((r) => ({ geoCode: String(r.geoCode), geoName: r.geoName })).sort((a, b) => a.geoName.localeCompare(b.geoName));
        }
        if (ui.blockCode && !isAllGpsMode() && !ui.gpCode) {
          ui.gps = rows.map((r) => ({
            geoCode: String(r.geoCode),
            geoName: r.geoName,
            _blockCode: ui.blockCode,
            _blockName: ui.blockName,
          })).sort((a, b) => a.geoName.localeCompare(b.geoName));
        }
      }
    } catch (err) {
      if (token !== ui.renderToken || !isAlive()) return;
      console.error('[report21] fetch failed', err);
      ui.error = `Could not load data from eSwathu API: ${err.message}`;
      ui.rows = [];
    } finally {
      if (token === ui.renderToken && isAlive()) {
        ui.loading = false;
        renderAll();
      }
    }
  }

  async function applyGeoSelection(next) {
    if (ui.scope?.isDistrictLocked && ui.scope.lockedDistrictCode) {
      next.districtCode = ui.scope.lockedDistrictCode;
      next.districtName = ui.scope.lockedDistrict;
    }
    const districtChanged = next.districtCode !== ui.districtCode;
    const blockChanged = next.blockCode !== ui.blockCode;

    ui.districtCode = next.districtCode || '';
    ui.districtName = next.districtName || '';
    ui.blockCode = next.blockCode || '';
    ui.blockName = next.blockName || '';
    ui.gpCode = next.gpCode || '';
    ui.gpName = next.gpName || '';
    ui.tableSearch = '';
    const searchInput = document.getElementById('cr-table-search');
    if (searchInput) searchInput.value = '';

    if (districtChanged) {
      ui.blocks = [];
      ui.gps = [];
    } else if (blockChanged) {
      ui.gps = [];
    }

    await fetchGeoData();
  }

  function handleExportTable() {
    const rows = filteredRows();
    if (!rows.length) {
      showToast('No rows available to export.', 'warning');
      return;
    }
    const showTalukCol = isAllGpsMode();
    const totals = computeTotals(rows);
    const flat = rows.map((r) => {
      const obj = showTalukCol
        ? { 'Taluk / Block': r._blockName || '', 'Gram Panchayat': r.geoName }
        : { [levelLabel()]: r.geoName };
      for (const g of GROUPS) {
        for (const c of COLUMNS) {
          obj[`${g.label} - ${c.label}`] = Number(r[g.key]?.[c.key] || 0);
        }
      }
      return obj;
    });

    // Append Total row matching the table footer (no Code column)
    const totalObj = showTalukCol
      ? { 'Taluk / Block': `Total (${rows.length})`, 'Gram Panchayat': 'All GPs' }
      : { [levelLabel()]: `Total (${rows.length})` };
    for (const g of GROUPS) {
      for (const c of COLUMNS) {
        totalObj[`${g.label} - ${c.label}`] = Number(totals[g.key]?.[c.key] || 0);
      }
    }
    flat.push(totalObj);

    const tag = isFullSchemeRange()
      ? `asof-${ui.asOfDate}`
      : `${ui.fromDate}-to-${ui.toDate}`;
    const loc = locationLabel().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    try {
      exportRowsToXlsx(flat, `report21-${loc}-${tag}.xlsx`);
      showToast('Excel file downloaded.', 'success', 2500);
    } catch (err) {
      showToast(`Export failed: ${err.message}`, 'error');
    }
  }

  async function openPropertyModal({ geoCode, geoName, rowBlockCode, rowBlockName, group, column }) {
    if (!canViewPropertyList()) {
      showToast('Select a specific District and Taluk / Block (with Gram Panchayat set to All Gram Panchayats) to view the property list.', 'warning', 3500);
      return;
    }
    const groupLabel = GROUPS.find((g) => g.key === group)?.label || group;
    const colLabel = COLUMNS.find((c) => c.key === column)?.label || column;

    const params = { group, column };
    const placeParts = [];
    if (!ui.districtCode) {
      params.districtCode = geoCode;
      placeParts.push(geoName);
    } else if (!ui.blockCode) {
      params.districtCode = ui.districtCode;
      params.blockCode = geoCode;
      placeParts.push(ui.districtName, geoName);
    } else {
      const resolvedBlockCode = rowBlockCode || (isAllGpsMode() ? '' : ui.blockCode);
      const resolvedBlockName = rowBlockName || (isAllGpsMode() ? '' : ui.blockName);
      params.districtCode = ui.districtCode;
      if (resolvedBlockCode) params.blockCode = resolvedBlockCode;
      params.gpCode = geoCode;
      placeParts.push(ui.districtName, resolvedBlockName, geoName);
    }
    params.location = placeParts.filter(Boolean).join(' / ');

    document.getElementById('cr-prop-modal')?.remove();

    const customDate = !isFullSchemeRange();
    const modalEl = document.createElement('div');
    modalEl.className = 'modal fade';
    modalEl.id = 'cr-prop-modal';
    modalEl.tabIndex = -1;
    modalEl.innerHTML = `
      <div class="modal-dialog modal-xl modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header">
            <div>
              <h5 class="modal-title mb-0">${escapeHtml(geoName)} — ${escapeHtml(groupLabel)}: ${escapeHtml(colLabel)}</h5>
              <small class="text-muted">${escapeHtml(params.location)}${customDate ? ` · ${fmtDateDMY(ui.fromDate)} to ${fmtDateDMY(ui.toDate)}` : ''}</small>
            </div>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <div class="cr-modal-toolbar">
              <input type="search" class="form-control form-control-sm" id="cr-prop-search" placeholder="Search Property ID, Village, Status…" style="max-width:280px;" />
              <div class="form-check form-switch mb-0">
                <input class="form-check-input" type="checkbox" id="cr-prop-date-toggle" ${customDate ? 'checked' : ''} />
                <label class="form-check-label small" for="cr-prop-date-toggle">
                  Filter by date range (${fmtDateDMY(ui.fromDate || ui.schemeStartDate)} to ${fmtDateDMY(ui.toDate || ui.asOfDate)})
                </label>
              </div>
              <span class="ms-auto small text-muted" id="cr-prop-count"></span>
              <button type="button" class="btn btn-sm btn-success" id="cr-prop-export" disabled>
                <i class="bi bi-file-earmark-excel"></i> Export XLSX
              </button>
            </div>
            <div id="cr-prop-body">${loadingBlock('Fetching property list…')}</div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modalEl);

    if (window.bootstrap?.Modal) {
      activeModal = new window.bootstrap.Modal(modalEl);
      modalEl.addEventListener('hidden.bs.modal', () => {
        activeModal = null;
        modalEl.remove();
      });
      activeModal.show();
    }

    let rawProps = [];
    let modalSearch = '';
    let applyDateRange = customDate;
    const isSingleDay = customDate && ui.fromDate === ui.toDate;

    const renderPropRows = () => {
      const body = document.getElementById('cr-prop-body');
      const countEl = document.getElementById('cr-prop-count');
      const expBtn = document.getElementById('cr-prop-export');
      if (!body) return;

      const q = modalSearch.trim().toLowerCase();
      const filtered = rawProps.filter((p) => {
        if (!isSingleDay && applyDateRange && (ui.fromDate || ui.toDate)) {
          const day = getPropertyFilterDate(p, column);
          if (!isDayInRange(day, ui.fromDate, ui.toDate)) return false;
        }
        if (q) {
          const hay = `${p.propertyId || ''} ${p.propertyCode || ''} ${p.villageName || ''} ${p.status || ''} ${p.pendingAt || ''} ${p.propertyClassification || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      if (countEl) countEl.textContent = `${fmtNum(filtered.length)} of ${fmtNum(rawProps.length)} properties`;
      if (expBtn) expBtn.disabled = filtered.length === 0;

      if (!filtered.length) {
        body.innerHTML = `<div class="cr-state-box">No properties match the current filters.</div>`;
        return;
      }

      const displayLimit = 500;
      const shown = filtered.slice(0, displayLimit);
      body.innerHTML = `
        ${filtered.length > displayLimit ? `<div class="alert alert-info py-1 px-2 small mb-2 flex-shrink-0">Showing first ${displayLimit} of ${fmtNum(filtered.length)} rows. Export XLSX to view all rows.</div>` : ''}
        <div class="cr-prop-table-scroll">
          <table class="table table-sm table-striped table-bordered mb-0 cr-prop-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Property ID</th>
                <th>Village</th>
                <th>Received On</th>
                <th>Approved On</th>
                <th>Rejected On</th>
                <th>Status</th>
                <th>Pending At</th>
                <th>Classification</th>
              </tr>
            </thead>
            <tbody>
              ${shown.map((p, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td class="font-monospace">${escapeHtml(p.propertyId ?? p.propertyCode ?? '—')}</td>
                  <td>${escapeHtml(p.villageName || '—')}</td>
                  <td class="text-nowrap">${fmtDateDMY(p.receivedOn)}</td>
                  <td class="text-nowrap">${fmtDateDMY(p.approvedOn)}</td>
                  <td class="text-nowrap">${fmtDateDMY(p.rejectedOn)}</td>
                  <td><button type="button" class="badge cr-status-btn ${p.status === 'Approved' ? 'bg-success' : p.status === 'Rejected' ? 'bg-danger' : 'bg-warning text-dark'}" data-status-idx="${i}" title="Click to view application details &amp; workflow timeline">${escapeHtml(p.status || '—')}</button></td>
                  <td>${escapeHtml(p.pendingAt || '—')}</td>
                  <td class="small">${escapeHtml(p.propertyClassification || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;

      body.querySelectorAll('[data-status-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const prop = shown[Number(btn.dataset.statusIdx)];
          if (prop) openPropertyHistoryModal(prop, params);
        });
      });

      if (expBtn) {
        expBtn.onclick = () => {
          const out = filtered.map((p, i) => ({
            'Sl.No': i + 1,
            'Property ID': p.propertyId ?? p.propertyCode ?? '',
            Village: p.villageName || '',
            'Received On': fmtDateDMY(p.receivedOn),
            'Approved On': fmtDateDMY(p.approvedOn),
            'Rejected On': fmtDateDMY(p.rejectedOn),
            Status: p.status || '',
            'Pending At': p.pendingAt || '',
            Classification: p.propertyClassification || '',
          }));
          exportRowsToXlsx(out, `report21-properties-${geoName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${group}-${column}.xlsx`);
        };
      }
    };

    try {
      if (isSingleDay) {
        const meta = districtDivisionInfo(params.districtCode, ui.districtName || geoName, ui.liveDistrictMetaMap);
        rawProps = await eswathuApi.report20.properties({
          date: ui.fromDate,
          divisionCode: meta.divisionCode,
          ...params,
        });
      } else {
        rawProps = await eswathuApi.report21.properties(params);
      }
      if (!Array.isArray(rawProps)) rawProps = [];
      renderPropRows();
    } catch (err) {
      const body = document.getElementById('cr-prop-body');
      if (body) body.innerHTML = errorBlock(`Failed to load property list: ${err.message}`);
    }

    document.getElementById('cr-prop-search')?.addEventListener('input', (e) => {
      modalSearch = e.target.value;
      renderPropRows();
    });
    document.getElementById('cr-prop-date-toggle')?.addEventListener('change', (e) => {
      applyDateRange = e.target.checked;
      renderPropRows();
    });
  }

  async function openPropertyHistoryModal(prop, geoParams) {
    document.getElementById('cr-hist-modal')?.remove();
    const pid = String(prop.propertyId ?? prop.propertyCode ?? '');
    const modalEl = document.createElement('div');
    modalEl.className = 'modal fade';
    modalEl.id = 'cr-hist-modal';
    modalEl.tabIndex = -1;
    modalEl.innerHTML = `
      <div class="modal-dialog modal-lg modal-dialog-scrollable">
        <div class="modal-content">
          <div class="modal-header">
            <div>
              <h5 class="modal-title mb-0"><i class="bi bi-diagram-3"></i> Property Workflow &amp; Status Details</h5>
              <small class="text-muted font-monospace">${escapeHtml(pid)}${prop.villageName ? ` · ${escapeHtml(prop.villageName)}` : ''}</small>
            </div>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body" id="cr-hist-body">
            ${loadingBlock('Cross-checking live workflow details…')}
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modalEl);
    if (window.bootstrap?.Modal) {
      const m = new window.bootstrap.Modal(modalEl);
      modalEl.addEventListener('hidden.bs.modal', () => modalEl.remove());
      m.show();
    }

    // Cross-reference live pendency & report2 records for the same GP (read-only)
    let pendMatch = null;
    let r2Match = null;
    try {
      const q = {};
      if (geoParams.districtCode) q.districtCode = geoParams.districtCode;
      if (geoParams.blockCode) q.blockCode = geoParams.blockCode;
      if (geoParams.gpCode) q.gpCode = geoParams.gpCode;
      const [pendList, r2List] = await Promise.all([
        eswathuApi.pendency.applications(q).catch(() => []),
        eswathuApi.report2.properties(q).catch(() => []),
      ]);
      const matchByProp = (arr) => (Array.isArray(arr) ? arr.find((x) =>
        (prop.propertyId && String(x.propertyId) === String(prop.propertyId)) ||
        (prop.propertyCode != null && String(x.propertyCode) === String(prop.propertyCode))
      ) : null);
      pendMatch = matchByProp(pendList);
      r2Match = matchByProp(r2List);
    } catch { /* keep base Report_21 fields */ }

    const body = document.getElementById('cr-hist-body');
    if (!body) return;

    const owner = pendMatch?.ownersDisplay || r2Match?.ownersDisplay || '—';
    const appNo = r2Match?.applicationNo || pendMatch?.applicationNo || '—';
    const txnId = r2Match?.transactionId || pendMatch?.transactionId || '—';
    const txnType = pendMatch?.transactionTypeDescription || '—';
    const formLabel = pendMatch?.propertyFormLabel || r2Match?.propertyFormLabel || '—';
    const currentStage = pendMatch?.currentStageLabel || prop.pendingAt || r2Match?.currentStatusLabel || prop.status || '—';
    const pendingSince = pendMatch?.pendingSince ? fmtDateDMY(pendMatch.pendingSince) : '—';
    const calcDaysBetween = (startIso, endIsoOrNow) => {
      const s = toIsoDay(startIso);
      if (!s) return null;
      const e = endIsoOrNow ? toIsoDay(endIsoOrNow) : todayIso();
      const [sy, sm, sd] = s.split('-').map(Number);
      const [ey, em, ed] = e.split('-').map(Number);
      const diff = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
      return Number.isFinite(diff) && diff >= 0 ? diff : null;
    };
    const isApproved = prop.status === 'Approved';
    const isRejected = prop.status === 'Rejected';
    const computedDays = isApproved
      ? calcDaysBetween(prop.receivedOn, prop.approvedOn)
      : isRejected
        ? calcDaysBetween(prop.receivedOn, prop.rejectedOn)
        : (calcDaysBetween(prop.receivedOn, null) ?? (pendMatch?.pendingDays != null ? Number(pendMatch.pendingDays) : null));
    const daysLabel = isApproved ? 'Total Days (to Approval)' : isRejected ? 'Total Days (to Rejection)' : 'Pending Days';
    const pendingDays = computedDays != null ? `${fmtNum(computedDays)} day(s)` : '—';
    const stageDays = pendMatch?.pendingSince
      ? calcDaysBetween(pendMatch.pendingSince, null)
      : (pendMatch?.pendingDays != null ? Number(pendMatch.pendingDays) : null);
    const stageDaysText = stageDays != null ? `${fmtNum(stageDays)} day(s)` : '';
    const cleanRoleId = pendMatch?.roleId ? String(pendMatch.roleId).trim() : '';
    const officer = pendMatch?.officerName
      ? `${pendMatch.officerName.trim()}${cleanRoleId ? ` (${cleanRoleId})` : ''}`
      : '—';

    const statusBadgeCls = isApproved ? 'bg-success' : isRejected ? 'bg-danger' : 'bg-warning text-dark';

    const timelineItems = [
      {
        cls: prop.receivedOn ? 'done' : 'unavail',
        title: 'Citizen Application Submitted / Received',
        date: fmtDateDMY(prop.receivedOn),
        detail: appNo !== '—' ? `Application No: ${appNo}${txnId !== '—' ? ` · Txn ID: ${txnId}` : ''}` : (txnId !== '—' ? `Transaction ID: ${txnId}` : ''),
      },
      {
        cls: 'unavail',
        title: 'Notice Period Date',
        date: 'Not Available',
        detail: '',
      },
      {
        cls: 'unavail',
        title: 'GP Secretary / PDO / EO Actions, Recommendations & Remarks',
        date: 'Not Available',
        detail: '',
      },
      {
        cls: isApproved ? 'done' : isRejected ? 'rejected' : 'active',
        title: isApproved
          ? 'Approved'
          : isRejected
            ? 'Rejected'
            : `Currently Pending at: ${currentStage}`,
        date: isApproved
          ? fmtDateDMY(prop.approvedOn)
          : isRejected
            ? fmtDateDMY(prop.rejectedOn)
            : (pendingSince !== '—'
                ? `Since ${pendingSince}${stageDaysText ? ` (${stageDaysText})` : ''}`
                : 'In progress'),
        detail: officer !== '—' ? `Assigned Officer: ${officer}` : (prop.pendingAt ? `Stage: ${prop.pendingAt}` : ''),
      },
    ];

    body.innerHTML = `
      <div class="cr-detail-grid">
        <div class="cr-detail-kv"><div class="cr-detail-k">Status</div><div class="cr-detail-v"><span class="badge ${statusBadgeCls}">${escapeHtml(prop.status || '—')}</span></div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Owner Name</div><div class="cr-detail-v">${escapeHtml(owner)}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Property ID</div><div class="cr-detail-v font-monospace">${escapeHtml(prop.propertyId || '—')}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Property Code</div><div class="cr-detail-v font-monospace">${escapeHtml(prop.propertyCode ?? '—')}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Application No</div><div class="cr-detail-v">${escapeHtml(appNo)}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Transaction ID</div><div class="cr-detail-v">${escapeHtml(txnId)}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Form / Type</div><div class="cr-detail-v">${escapeHtml(formLabel)}${txnType !== '—' ? ` · ${escapeHtml(txnType)}` : ''}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Village</div><div class="cr-detail-v">${escapeHtml(prop.villageName || '—')}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Pending At / Stage</div><div class="cr-detail-v">${escapeHtml(currentStage)}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">${escapeHtml(daysLabel)}</div><div class="cr-detail-v">${escapeHtml(pendingDays)}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Officer / Role</div><div class="cr-detail-v">${escapeHtml(officer)}</div></div>
        <div class="cr-detail-kv"><div class="cr-detail-k">Classification</div><div class="cr-detail-v">${escapeHtml(prop.propertyClassification || '—')}</div></div>
      </div>

      <div class="d-flex flex-wrap gap-2 mb-3">
        ${prop.propertyId ? `<button type="button" class="btn btn-sm btn-outline-secondary" id="cr-hist-copy-pid"><i class="bi bi-clipboard"></i> Copy Property ID</button>` : ''}
        <a href="https://eswathu.karnataka.gov.in/citizenblz/notice-generated" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-primary">
          <i class="bi bi-file-earmark-text"></i> Open Generated Notices
        </a>
        <a href="https://eswathu.karnataka.gov.in/AA/CheckPropertyStatus_Public.aspx" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-success" id="cr-hist-check-status-link">
          <i class="bi bi-box-arrow-up-right"></i> Check Property Status (Type / Area)
        </a>
        <button type="button" class="btn btn-sm btn-primary" id="cr-notice-verify-btn">
          <i class="bi bi-file-earmark-pdf"></i> View Notice
        </button>
      </div>

      <div class="cr-notice-box" id="cr-notice-box" hidden>
        <div id="cr-notice-status-area" class="mb-1"></div>
        <div id="cr-notice-content" class="small text-muted"></div>
      </div>

      <h6 class="fw-bold mb-2"><i class="bi bi-clock-history"></i> Application Transaction Timeline</h6>
      <ul class="cr-timeline" id="cr-hist-timeline">
        ${timelineItems.map((it) => `
          <li class="cr-timeline-item">
            <span class="cr-timeline-dot ${it.cls}"></span>
            <div class="d-flex justify-content-between gap-2 flex-wrap">
              <strong class="small">${escapeHtml(it.title)}</strong>
              <span class="small text-muted">${escapeHtml(it.date)}</span>
            </div>
            ${it.detail ? `<div class="small text-muted">${escapeHtml(it.detail)}</div>` : ''}
          </li>
        `).join('')}
      </ul>
    `;

    document.getElementById('cr-hist-copy-pid')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(String(prop.propertyId));
        showToast('Property ID copied.', 'success', 1800);
      } catch {
        showToast(`Property ID: ${prop.propertyId}`, 'info', 3000);
      }
    });

    document.getElementById('cr-hist-check-status-link')?.addEventListener('click', () => {
      if (!prop.propertyId) return;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(String(prop.propertyId))
          .then(() => showToast(`Property ID ${prop.propertyId} copied — paste (Ctrl+V) into the Property ID box.`, 'info', 4500))
          .catch(() => {});
      }
    });

    // Wire official human-CAPTCHA notice lookup via api/eswathu_report/notice_proxy.php
    const NOTICE_PASS_KEY = 'eswathu_notice_pass_v1';
    const NOTICE_PROXY = 'api/eswathu_report/notice_proxy.php';

    const getStoredPass = () => {
      try {
        const raw = sessionStorage.getItem(NOTICE_PASS_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed?.pass) return null;
        if (parsed.expiresAtUtc && Date.now() >= new Date(parsed.expiresAtUtc).getTime()) {
          sessionStorage.removeItem(NOTICE_PASS_KEY);
          return null;
        }
        return parsed.pass;
      } catch {
        return null;
      }
    };

    const setStoredPass = (pass, expiresAtUtc) => {
      try {
        sessionStorage.setItem(NOTICE_PASS_KEY, JSON.stringify({ pass, expiresAtUtc }));
      } catch { /* ignore */ }
    };

    const renderNoticeCaptchaPrompt = async (errorMsg = '') => {
      const box = document.getElementById('cr-notice-box');
      const content = document.getElementById('cr-notice-content');
      const statusArea = document.getElementById('cr-notice-status-area');
      if (!content) return;
      if (box) box.hidden = false;
      if (statusArea) statusArea.innerHTML = '';
      content.innerHTML = `
        <div class="d-flex flex-column gap-2">
          ${errorMsg ? `<div class="text-danger small"><i class="bi bi-exclamation-circle"></i> ${escapeHtml(errorMsg)}</div>` : ''}
          <div class="d-flex align-items-center gap-2 flex-wrap" id="cr-captcha-row">
            <span class="small text-muted">Loading official CAPTCHA…</span>
          </div>
        </div>
      `;
      try {
        const res = await fetch(`${NOTICE_PROXY}?action=captcha`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const capId = json?.data?.id;
        const capImg = json?.data?.image;
        if (!capId || !capImg) throw new Error('CAPTCHA unavailable');
        const row = document.getElementById('cr-captcha-row');
        if (!row) return;
        row.innerHTML = `
          <img src="${capImg}" alt="eSwathu CAPTCHA" class="cr-captcha-img" />
          <input type="text" id="cr-captcha-input" class="form-control form-control-sm" placeholder="Enter code" style="width:130px;" autocomplete="off" />
          <button type="button" class="btn btn-sm btn-primary" id="cr-captcha-submit">Unlock Notice</button>
          <button type="button" class="btn btn-sm btn-outline-secondary" id="cr-captcha-refresh" title="Reload CAPTCHA"><i class="bi bi-arrow-clockwise"></i></button>
        `;
        document.getElementById('cr-captcha-refresh')?.addEventListener('click', () => renderNoticeCaptchaPrompt(''));
        const submit = async () => {
          const code = document.getElementById('cr-captcha-input')?.value?.trim() || '';
          if (!code) { renderNoticeCaptchaPrompt('Please enter the code shown in the image.'); return; }
          const btn = document.getElementById('cr-captcha-submit');
          if (btn) { btn.disabled = true; btn.textContent = 'Verifying…'; }
          try {
            const uRes = await fetch(`${NOTICE_PROXY}?action=unlock`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ captchaId: capId, captcha: code }),
            });
            const uJson = await uRes.json();
            if (!uRes.ok || !uJson?.data?.pass) {
              renderNoticeCaptchaPrompt(uJson?.message || 'Invalid code. Please try again.');
              return;
            }
            setStoredPass(uJson.data.pass, uJson.data.expiresAtUtc);
            document.getElementById('cr-notice-verify-btn')?.addEventListener('click', () => loadNoticeData(true));
    loadNoticeData(false);
          } catch (err) {
            renderNoticeCaptchaPrompt(`Verification failed: ${err.message}`);
          }
        };
        document.getElementById('cr-captcha-submit')?.addEventListener('click', submit);
        document.getElementById('cr-captcha-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      } catch {
        content.innerHTML = `<span class="text-muted">Notice lookup requires the PHP relay (<code>api/eswathu_report/notice_proxy.php</code>) on your live server. Use <strong>Open Generated Notices</strong> above.</span>`;
      }
    };

    const loadNoticeData = async (autoPrompt = false) => {
      const box = document.getElementById('cr-notice-box');
      const content = document.getElementById('cr-notice-content');
      const statusArea = document.getElementById('cr-notice-status-area');
      if (!content) return;
      const pass = getStoredPass();
      if (!pass) {
        if (autoPrompt) {
          renderNoticeCaptchaPrompt('');
        } else if (box) {
          box.hidden = true;
        }
        return;
      }

      if (box) box.hidden = false;
      content.innerHTML = `<span class="text-muted"><span class="spinner-border spinner-border-sm"></span> Fetching notice details…</span>`;
      try {
        const res = await fetch(`${NOTICE_PROXY}?action=lookup`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-search-pass': pass },
          body: JSON.stringify({
            districtCode: Number(geoParams.districtCode || 0),
            talukCode: String(geoParams.blockCode || ''),
            gpCode: String(geoParams.gpCode || ''),
            villageCode: '',
            propertyId: String(prop.propertyId || ''),
            byPropertyId: Boolean(prop.propertyId),
          }),
        });
        if (res.status === 428) {
          sessionStorage.removeItem(NOTICE_PASS_KEY);
          renderNoticeCaptchaPrompt('Session expired — please enter the new code.');
          return;
        }
        const json = await res.json();
        const list = Array.isArray(json?.data) ? json.data : [];
        const match = list.find((n) =>
          (prop.propertyId && String(n.propertyId) === String(prop.propertyId)) ||
          (prop.propertyCode != null && String(n.propertyCode) === String(prop.propertyCode))
        ) || list[0];

        if (!match) {
          content.innerHTML = `<span class="text-muted">No generated notice found for this property.</span>`;
          return;
        }

        if (statusArea) {
          statusArea.innerHTML = `<span class="badge bg-info text-dark">${escapeHtml(match.noticeStatus || 'Generated')}</span>`;
        }
        content.innerHTML = `
          <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
            <div>
              <div><strong>Notice Date:</strong> ${escapeHtml(match.noticeGeneratedDate || '—')} &nbsp;·&nbsp; <strong>App No:</strong> ${escapeHtml(match.ctzn_ApplicationNo || '—')}</div>
              ${match.ownerName ? `<div><strong>Owner:</strong> ${escapeHtml(match.ownerName)}</div>` : ''}
            </div>
            <button type="button" class="btn btn-sm btn-danger" id="cr-notice-pdf-btn">
              <i class="bi bi-file-earmark-pdf"></i> View Notice PDF
            </button>
          </div>
        `;

        // Also update the "Notice Period Date" item in the timeline live!
        const tlItems = document.querySelectorAll('#cr-hist-timeline .cr-timeline-item');
        if (tlItems[1]) {
          const dot = tlItems[1].querySelector('.cr-timeline-dot');
          if (dot) dot.className = 'cr-timeline-dot done';
          const dateSpan = tlItems[1].querySelector('.text-muted');
          if (dateSpan) dateSpan.textContent = match.noticeGeneratedDate || 'Generated';
          let detailEl = tlItems[1].querySelector('.cr-tl-notice-detail');
          if (!detailEl) {
            detailEl = document.createElement('div');
            detailEl.className = 'small text-muted cr-tl-notice-detail';
            tlItems[1].appendChild(detailEl);
          }
          detailEl.textContent = match.noticeStatus || '';
        }

        document.getElementById('cr-notice-pdf-btn')?.addEventListener('click', async () => {
          const btn = document.getElementById('cr-notice-pdf-btn');
          if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Opening…'; }
          try {
            const pUrl = `${NOTICE_PROXY}?action=pdf&propertyCode=${encodeURIComponent(match.propertyCode)}&applicationNo=${encodeURIComponent(match.ctzn_ApplicationNo)}&propertyId=${encodeURIComponent(match.propertyId)}`;
            const pRes = await fetch(pUrl, { headers: { 'x-search-pass': getStoredPass() || '' } });
            if (pRes.status === 428) {
              sessionStorage.removeItem(NOTICE_PASS_KEY);
              renderNoticeCaptchaPrompt('Session expired — please re-verify to open PDF.');
              return;
            }
            if (!pRes.ok) throw new Error(`HTTP ${pRes.status}`);
            const blob = await pRes.blob();
            const objUrl = URL.createObjectURL(blob);
            window.open(objUrl, '_blank', 'noopener,noreferrer');
            setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
          } catch (err) {
            showToast(`Could not open Notice PDF: ${err.message}`, 'error');
          } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="bi bi-file-earmark-pdf"></i> View Notice PDF'; }
          }
        });
      } catch (err) {
        content.innerHTML = `<span class="text-muted">Notice lookup requires the live PHP server (<code>notice_proxy.php</code>). Use <strong>Open Generated Notices</strong> above.</span>`;
      }
    };

    document.getElementById('cr-notice-verify-btn')?.addEventListener('click', () => loadNoticeData(true));
    loadNoticeData(false);
  }

  function applyDateInputs() {
    const f = document.getElementById('cr-from-date')?.value || ui.schemeStartDate;
    const t = document.getElementById('cr-to-date')?.value || ui.asOfDate;
    if (f && t && f > t) {
      ui.fromDate = t;
      ui.toDate = f;
    } else {
      ui.fromDate = f;
      ui.toDate = t;
    }
    fetchGeoData();
  }

  // ---- Wire filter events ----
  document.getElementById('cr-district')?.addEventListener('change', (e) => {
    const code = e.target.value;
    const match = visibleDistricts().find((d) => String(d.geoCode) === String(code));
    applyGeoSelection({
      districtCode: code,
      districtName: match?.geoName || '',
      blockCode: '',
      blockName: '',
      gpCode: '',
      gpName: '',
    });
  });

  document.getElementById('cr-block')?.addEventListener('change', (e) => {
    const code = e.target.value;
    if (code === ALL_GP_VALUE) {
      applyGeoSelection({
        districtCode: ui.districtCode,
        districtName: ui.districtName,
        blockCode: ALL_GP_VALUE,
        blockName: 'All Gram Panchayats',
        gpCode: '',
        gpName: '',
      });
      return;
    }
    const match = ui.blocks.find((b) => String(b.geoCode) === String(code));
    applyGeoSelection({
      districtCode: ui.districtCode,
      districtName: ui.districtName,
      blockCode: code,
      blockName: match?.geoName || '',
      gpCode: '',
      gpName: '',
    });
  });

  document.getElementById('cr-gp')?.addEventListener('change', (e) => {
    const code = e.target.value;
    const match = ui.gps.find((g) => String(g.geoCode) === String(code));
    applyGeoSelection({
      districtCode: ui.districtCode,
      districtName: ui.districtName,
      blockCode: ui.blockCode,
      blockName: ui.blockName,
      gpCode: code,
      gpName: match?.geoName || '',
    });
  });

  document.getElementById('cr-from-date')?.addEventListener('change', applyDateInputs);
  document.getElementById('cr-to-date')?.addEventListener('change', applyDateInputs);
  document.getElementById('cr-apply-dates-btn')?.addEventListener('click', applyDateInputs);

  document.getElementById('cr-table-search')?.addEventListener('input', (e) => {
    ui.tableSearch = e.target.value;
    const rows = filteredRows();
    renderTable();
    renderTopBottomSection(rows);
  });

  document.getElementById('cr-rank-group')?.addEventListener('change', (e) => {
    ui.rankGroup = e.target.value;
    renderTopBottomSection(filteredRows());
  });
  document.getElementById('cr-rank-by')?.addEventListener('change', (e) => {
    ui.rankBy = e.target.value;
    renderTopBottomSection(filteredRows());
  });
  document.getElementById('cr-rank-toggle-all')?.addEventListener('click', () => {
    ui.rankShowAll = !ui.rankShowAll;
    renderTopBottomSection(filteredRows());
  });
  document.getElementById('cr-tb-jpg')?.addEventListener('click', () => exportTopBottomImage('jpg'));
  document.getElementById('cr-tb-xlsx')?.addEventListener('click', exportTopBottomExcel);
  document.getElementById('cr-tb-pdf')?.addEventListener('click', exportTopBottomPdf);

  document.getElementById('cr-reset-btn')?.addEventListener('click', () => {
    ui.fromDate = ui.schemeStartDate;
    ui.toDate = ui.asOfDate;
    ui.tableSearch = '';
    const searchInput = document.getElementById('cr-table-search');
    if (searchInput) searchInput.value = '';
    applyGeoSelection({
      districtCode: ui.scope?.isDistrictLocked ? ui.scope.lockedDistrictCode : '',
      districtName: ui.scope?.isDistrictLocked ? ui.scope.lockedDistrict : '',
      blockCode: '',
      blockName: '',
      gpCode: '',
      gpName: '',
    });
  });

  document.getElementById('cr-refresh-btn')?.addEventListener('click', () => {
    dayGeoCache.clear();
    allGpsReport21Cache.clear();
    fetchGeoData();
  });

  document.getElementById('cr-export-btn')?.addEventListener('click', handleExportTable);

  // Initial load
  await fetchGeoData();

  return () => {
    destroyed = true;
    destroyCharts(charts);
    if (activeModal) activeModal.hide();
  };
}
