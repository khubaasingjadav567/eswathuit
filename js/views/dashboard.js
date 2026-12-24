// ==========================================================================
// Dashboard view — KPIs, filters, charts, quick actions.
// ==========================================================================

import { getState, setState, getFilteredDataset, hasDataset } from '../state.js?v=20260917a';
import { computeKpis, highestBacklog } from '../analytics/kpiEngine.js?v=20260917a';
import { divisionReport, districtReport, talukReport, topGpByVolume } from '../analytics/geographyEngine.js?v=20260917a';
import { monthlyTrend } from '../analytics/trendEngine.js?v=20260917a';
import { assignmentReport } from '../analytics/assignmentEngine.js?v=20260917a';
import { buildRepeatGroups } from '../processing/repeatEngine.js?v=20260917a';
import { AGING_GROUPS } from '../processing/agingEngine.js?v=20260917a';
import { renderFilterBar } from '../components/filters.js?v=20260917a';
import { renderKpiCards, renderSecondaryKpis } from '../components/kpiCards.js?v=20260917a';
import { renderChart, barConfig, horizontalBarConfig, pieConfig, doughnutConfig, lineConfig, paletteColor } from '../components/charts.js?v=20260917a';
import { navigate, escapeHtml, debounce, formatDate } from '../utils.js?v=20260917a';
import { openImportCenter } from './import.js?v=20260917a';
import { loadDatasetFromBrowser, loadDatasetFromServer } from '../persistence.js?v=20260917a';
import { processDataset } from '../processing/index.js?v=20260917a';
import { showToast } from '../components/toast.js?v=20260917a';
import { isSuperAdmin } from '../auth.js?v=20260917a';

let dashboardSearch = '';

function filterByDashboardSearch(tickets, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return tickets;
  return tickets.filter((t) => {
    const fields = [
      t.ticketId,
      t.summary,
      t.description,
      t.issueType,
      t.originalStatus,
      t.statusGroup,
      t.assignedTo || 'Unassigned',
      t.raisedDate ? formatDate(t.raisedDate) : '',
      t.closedDate ? formatDate(t.closedDate) : '',
      t.ageDays !== null ? `${t.ageDays}d` : '',
      t.agingGroup,
      t.division,
      t.district,
      t.taluk,
      t.gp,
      t.gpCode,
      t.loginId,
      t.repeatStatus === 'Repeated' ? `Repeated (${t.repeatCount})` : 'Unique',
    ];
    return fields.some((v) => String(v ?? '').toLowerCase().includes(q));
  });
}

export function renderDashboardView(root) {
  if (!hasDataset()) {
    root.innerHTML = emptyDashboardHtml();
    document.getElementById('empty-import-btn')?.addEventListener('click', () => openImportCenter());
    document.getElementById('reload-dataset-btn')?.addEventListener('click', () => reloadSavedDataset());
    return;
  }

  const tickets = filterByDashboardSearch(getFilteredDataset(), dashboardSearch);
  const kpis = computeKpis(tickets);
  const dq = getState().dataQuality;

  root.innerHTML = `
    <div class="view-heading">
      <div>
        <h1>Dashboard</h1>
        <p class="view-subtitle">Live overview of eSwathu issue tracker performance across Karnataka.</p>
      </div>
      <div class="table-search" style="align-self:center;">
        <i class="bi bi-search"></i>
        <input type="text" id="dashboard-search" placeholder="Search..." value="${escapeHtml(dashboardSearch)}" style="background:#fff;">
      </div>
    </div>
    <div id="filter-bar-slot"></div>
    <div id="kpi-cards-slot"></div>
    <div id="secondary-kpi-slot"></div>

    <div class="section-card">
      <div class="section-card-head"><h2>Quick Actions</h2></div>
      <div class="quick-actions-grid" id="quick-actions-slot"></div>
    </div>

    <div class="charts-grid">
      <div class="chart-card"><h2>Issues by Division</h2><div class="chart-canvas-wrap"><canvas id="chart-division"></canvas></div></div>
      <div class="chart-card"><h2>Technical vs Administrative</h2><div class="chart-canvas-wrap"><canvas id="chart-techadmin"></canvas></div></div>
      <div class="chart-card"><h2>Open vs Closed / Resolved</h2><div class="chart-canvas-wrap"><canvas id="chart-openclosed"></canvas></div></div>
      <div class="chart-card"><h2>Status Distribution (Original Status)</h2><div class="chart-canvas-wrap"><canvas id="chart-status"></canvas></div></div>
      <div class="chart-card"><h2>Top Districts by Issue Volume</h2><div class="chart-canvas-wrap"><canvas id="chart-district"></canvas></div></div>
      <div class="chart-card"><h2>Top Taluks by Issue Volume</h2><div class="chart-canvas-wrap"><canvas id="chart-taluk"></canvas></div></div>
      <div class="chart-card"><h2>Top 10 Gram Panchayats</h2><div class="chart-canvas-wrap"><canvas id="chart-gp"></canvas></div></div>
      <div class="chart-card"><h2>Monthly Issue Trend</h2><div class="chart-canvas-wrap"><canvas id="chart-trend"></canvas></div></div>
      <div class="chart-card"><h2>Open Aging Distribution</h2><div class="chart-canvas-wrap"><canvas id="chart-aging"></canvas></div></div>
      <div class="chart-card"><h2>Assignment / Handler Workload (Top 10)</h2><div class="chart-canvas-wrap"><canvas id="chart-assignment"></canvas></div></div>
      <div class="chart-card"><h2>Top Repeated Issues</h2><div class="chart-canvas-wrap"><canvas id="chart-repeated"></canvas></div></div>
      <div class="chart-card"><h2>Closure % by Division</h2><div class="chart-canvas-wrap"><canvas id="chart-closurepct"></canvas></div></div>
    </div>
  `;

  // Data-quality warning is now surfaced via the header notification bell
  // (see components/header.js) instead of a banner on this page.

  const searchInput = document.getElementById('dashboard-search');
  const debouncedSearch = debounce((val) => {
    dashboardSearch = val;
    renderDashboardView(root);
    const el = document.getElementById('dashboard-search');
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, 260);
  searchInput?.addEventListener('input', (e) => debouncedSearch(e.target.value));

  renderFilterBar(document.getElementById('filter-bar-slot'), { collapsible: true, defaultExpanded: false, key: 'dashboard' });
  renderKpiCards(document.getElementById('kpi-cards-slot'), kpis);
  renderSecondaryKpis(document.getElementById('secondary-kpi-slot'), kpis);
  renderQuickActions(document.getElementById('quick-actions-slot'), dq, isSuperAdmin(getState().session));

  // --- Charts ---
  const divRows = divisionReport(tickets);
  renderChart('chart-division', barConfig(
    divRows.map((r) => r.name),
    [{ label: 'Issues', data: divRows.map((r) => r.total), backgroundColor: paletteColor(0) }]
  ), (idx, label) => navigate(['geography', 'division', label]));

  renderChart('chart-techadmin', pieConfig(
    ['Technical', 'Administrative'], [kpis.technical, kpis.administrative], [paletteColor(0), paletteColor(1)]
  ), (idx, label) => navigate(['issues', label.toLowerCase()]));

  renderChart('chart-openclosed', doughnutConfig(
    ['Open / Active', 'Closed / Resolved'], [kpis.open, kpis.closed], ['#dc3545', '#16a34a']
  ), (idx, label) => navigate(['issues', label.startsWith('Open') ? 'open' : 'closed']));

  const statusCounts = countBy(tickets, (t) => t.originalStatus || 'Unknown');
  renderChart('chart-status', doughnutConfig(
    Object.keys(statusCounts), Object.values(statusCounts), Object.keys(statusCounts).map((_, i) => paletteColor(i))
  ));

  const distRows = districtReport(tickets).slice(0, 10);
  renderChart('chart-district', horizontalBarConfig(
    distRows.map((r) => r.name), [{ label: 'Issues', data: distRows.map((r) => r.total), backgroundColor: paletteColor(4) }]
  ), (idx, label) => navigate(['geography', 'district', label]));

  const talukRows = talukReport(tickets).slice(0, 10);
  renderChart('chart-taluk', horizontalBarConfig(
    talukRows.map((r) => r.name), [{ label: 'Issues', data: talukRows.map((r) => r.total), backgroundColor: paletteColor(5) }]
  ), (idx, label) => navigate(['geography', 'taluk', label]));

  const gpRows = topGpByVolume(tickets, 10);
  renderChart('chart-gp', horizontalBarConfig(
    gpRows.map((r) => r.name), [{ label: 'Issues', data: gpRows.map((r) => r.total), backgroundColor: paletteColor(3) }]
  ), (idx, label) => navigate(['geography', 'gp', label]));

  const trend = monthlyTrend(tickets);
  renderChart('chart-trend', lineConfig(
    trend.map((r) => r.label),
    [
      { label: 'Raised', data: trend.map((r) => r.raised), borderColor: paletteColor(0), backgroundColor: paletteColor(0) },
      { label: 'Closed', data: trend.map((r) => r.closed), borderColor: paletteColor(2), backgroundColor: paletteColor(2) },
    ]
  ));

  const agingCounts = AGING_GROUPS.map((g) => tickets.filter((t) => t.agingGroup === g).length);
  renderChart('chart-aging', barConfig(
    AGING_GROUPS, [{ label: 'Open Issues', data: agingCounts, backgroundColor: AGING_GROUPS.map((_, i) => i >= 4 ? '#dc3545' : paletteColor(i)) }]
  ), () => navigate(['aging']));

  const assignRows = assignmentReport(tickets).slice(0, 10);
  renderChart('chart-assignment', horizontalBarConfig(
    assignRows.map((r) => r.assignedTo), [{ label: 'Issues', data: assignRows.map((r) => r.total), backgroundColor: paletteColor(6) }]
  ), (idx, label) => navigate(['assignment', label]));

  const repeatGroups = buildRepeatGroups(tickets).slice(0, 10);
  renderChart('chart-repeated', horizontalBarConfig(
    repeatGroups.map((g) => truncate(g.sampleSummary, 28)), [{ label: 'Repeat Count', data: repeatGroups.map((g) => g.repeatCount), backgroundColor: paletteColor(3) }]
  ));

  renderChart('chart-closurepct', barConfig(
    divRows.map((r) => r.name), [{ label: 'Closure %', data: divRows.map((r) => r.closurePct), backgroundColor: paletteColor(2) }],
    { scales: { y: { beginAtZero: true, max: 100 } } }
  ));
}

function renderQuickActions(container, dq, canImport) {
  const actions = [
    { icon: 'bi-collection', label: 'View All Tickets', dest: ['issues', 'all'] },
    { icon: 'bi-exclamation-circle', label: 'Work Open Backlog', dest: ['issues', 'open'] },
    { icon: 'bi-file-earmark-text', label: 'Review Admin Issues', dest: ['issues', 'administrative'] },
    { icon: 'bi-arrow-repeat', label: 'Check Repeated Issues', dest: ['repeated'] },
    { icon: 'bi-diagram-3', label: 'Division Monitoring', dest: ['geography', 'division'] },
    { icon: 'bi-hourglass-split', label: 'Aging Analysis', dest: ['aging'] },
    { icon: 'bi-person-badge', label: 'Assignment Monitoring', dest: ['assignment'] },
    { icon: 'bi-shield-exclamation', label: `Data Quality${dq?.hasProblems ? ' ⚠' : ''}`, dest: ['quality'] },
    ...(canImport ? [{ icon: 'bi-cloud-upload', label: 'Import Latest Data', dest: null, action: 'import' }] : []),
  ];

  container.innerHTML = actions.map((a, i) => `
    <button class="quick-action-btn" data-qa="${i}"><i class="bi ${a.icon}"></i> ${escapeHtml(a.label)}</button>
  `).join('');

  container.querySelectorAll('[data-qa]').forEach((btn, i) => {
    btn.addEventListener('click', () => {
      const a = actions[i];
      if (a.action === 'import') openImportCenter();
      else navigate(a.dest);
    });
  });
}

function countBy(arr, keyFn) {
  const map = {};
  for (const item of arr) {
    const k = keyFn(item);
    map[k] = (map[k] || 0) + 1;
  }
  return map;
}

function truncate(str, n) {
  const s = String(str || '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function emptyDashboardHtml() {
  const canImport = isSuperAdmin(getState().session);
  return `
    <div class="view-heading"><div><h1>Dashboard</h1></div></div>
    <div class="section-card">
      <div class="empty-state">
        <i class="bi bi-cloud-upload"></i>
        <h3>No issue data loaded</h3>
        <p>${canImport ? 'Upload the latest Excel/CSV file to begin.' : 'Waiting for the Super Admin to import the latest data.'}</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          ${canImport ? `<button class="btn-import" id="empty-import-btn"><i class="bi bi-cloud-upload"></i><span class="btn-label">Import Latest Data</span></button>` : ''}
          <button class="btn-outline-sm" id="reload-dataset-btn"><i class="bi bi-arrow-clockwise"></i> Reload Latest Data</button>
        </div>
      </div>
    </div>
  `;
}

async function reloadSavedDataset() {
  showToast('Checking for the latest imported data...', 'info', 2000);
  const saved = (await loadDatasetFromServer()) || loadDatasetFromBrowser();
  if (!saved) { showToast('No dataset has been imported yet — ask the Super Admin to import one.', 'warning'); return; }
  const state = getState();
  if (!state.masterData.loaded) { showToast('Master data unavailable — cannot reprocess the saved dataset.', 'error'); return; }
  const { processedDataset, dataQuality } = processDataset(saved.rawDataset, saved.columnMap, state.masterData, new Date());
  setState({ rawDataset: saved.rawDataset, processedDataset, dataQuality, columnMap: saved.columnMap, importMeta: saved.importMeta });
  showToast('Latest dataset loaded.', 'success');
}
