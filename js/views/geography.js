// ==========================================================================
// Geographic drill-down: Division / District / Taluk / GP report + detail
// pages, each with working breadcrumbs and clickable rows into the level
// below (spec sections 27-30, 52).
// ==========================================================================

import { getFilteredDataset, hasDataset } from '../state.js?v=20260917a';
import { divisionReport, districtReport, talukReport, gpReport, withTotalsRow } from '../analytics/geographyEngine.js?v=20260917a';
import { computeKpis } from '../analytics/kpiEngine.js?v=20260917a';
import { renderFilterBar } from '../components/filters.js?v=20260917a';
import { renderDataTable } from '../components/tables.js?v=20260917a';
import { renderChart, horizontalBarConfig, paletteColor } from '../components/charts.js?v=20260917a';
import { breadcrumbsHtml, wireBreadcrumbs } from '../components/breadcrumbs.js?v=20260917a';
import { openTicketDrawer } from '../components/ticketDrawer.js?v=20260917a';
import { navigate, escapeHtml, formatDate, ticketIdLinkHtml } from '../utils.js?v=20260917a';
import { emptyStateBlock, statMini } from './shared.js?v=20260917a';

const LEVEL_LABEL = { division: 'Division', district: 'District', taluk: 'Taluk', gp: 'Gram Panchayat' };

export function renderGeographyView(root, level, name) {
  if (!hasDataset()) {
    root.innerHTML = `<div class="view-heading"><div><h1>${LEVEL_LABEL[level]} Report</h1></div></div>` +
      emptyStateBlock('No issue data loaded', 'Upload the latest Excel/CSV file to begin.');
    return;
  }

  if (name) renderDetailPage(root, level, decodeURIComponent(name));
  else renderReportPage(root, level);
}

// ---------------------------------- Report (list) pages ----------------------------------

function renderReportPage(root, level) {
  const tickets = getFilteredDataset();
  const reportFns = { division: divisionReport, district: districtReport, taluk: talukReport, gp: gpReport };
  const rows = reportFns[level](tickets);
  const totals = rows.length ? withTotalsRow(rows).pop() : null;

  root.innerHTML = `
    <div class="view-heading"><div><h1>${LEVEL_LABEL[level]} Report</h1><p class="view-subtitle">${rows.length} ${LEVEL_LABEL[level].toLowerCase()}(s) in current view.</p></div></div>
    <div id="filter-bar-slot"></div>
    ${totals ? `
      <div class="grid grid-cols-7" style="margin-bottom:16px;">
        ${statMini('Total (all rows)', totals.total, 0)}
        ${statMini('Technical', totals.technical, 1)}
        ${statMini('Administrative', totals.administrative, 2)}
        ${statMini('Open', totals.open, 3)}
        ${statMini('Closed / Resolved', totals.closed, 4)}
        ${statMini('Closure %', totals.closurePct + '%', 5)}
        ${statMini('Repeated', totals.repeated, 6)}
      </div>
    ` : ''}
    <div class="section-card"><div id="table-slot"></div></div>
  `;

  renderFilterBar(document.getElementById('filter-bar-slot'), { collapsible: true, defaultExpanded: false, key: 'geography' });

  const columns = buildReportColumns(level);
  renderDataTable(document.getElementById('table-slot'), `geo-report-${level}`, rows, columns, {
    // These rows are per-geography summaries, not individual tickets, so
    // there's no Status Group / Age to sort by directly — "Open" count
    // descending is the aggregate equivalent of "show me what's currently
    // active first" for this kind of table.
    defaultSortKey: 'open',
    onRowClick: (row) => navigate(['geography', level, row.name]),
    emptyTitle: 'No records match the selected filters.',
    emptyMessage: 'Try adjusting or clearing your filters.',
    exportFilename: `eswathu-${level}-report`,
  });
}

function buildReportColumns(level) {
  const base = [];
  if (level !== 'division') base.push({ key: 'division', label: 'Division', render: (r) => escapeHtml(r.division || '—') });
  if (level === 'taluk' || level === 'gp') base.push({ key: 'district', label: 'District', render: (r) => escapeHtml(r.district || '—') });
  if (level === 'gp') base.push({ key: 'taluk', label: 'Taluk', render: (r) => escapeHtml(r.taluk || '—') });
  base.push({ key: 'name', label: LEVEL_LABEL[level], render: (r) => `<strong>${escapeHtml(r.name)}</strong>` });
  if (level === 'gp') base.push({ key: 'gpCode', label: 'GP Code', render: (r) => escapeHtml(r.gpCode || '—') });
  base.push(
    { key: 'total', label: 'Total Issues' },
    { key: 'technical', label: 'Technical' },
    { key: 'administrative', label: 'Administrative' },
    { key: 'open', label: 'Open' },
    { key: 'closed', label: 'Closed / Resolved' },
    { key: 'closurePct', label: 'Closure %', render: (r) => `${r.closurePct}%` },
    { key: 'repeated', label: 'Repeated' },
  );
  return base;
}

// ---------------------------------- Detail (drill-down) pages ----------------------------------

function renderDetailPage(root, level, name) {
  const allFiltered = getFilteredDataset();
  const fieldMap = { division: 'division', district: 'district', taluk: 'taluk', gp: 'gp' };
  const scoped = allFiltered.filter((t) => t[fieldMap[level]] === name);
  const kpis = computeKpis(scoped);

  const crumbItems = buildCrumbs(level, name, scoped);

  root.innerHTML = `
    ${breadcrumbsHtml(crumbItems)}
    <div class="view-heading"><div><h1>${escapeHtml(name)}</h1><p class="view-subtitle">${LEVEL_LABEL[level]} monitoring — ${scoped.length} record(s).</p></div></div>

    <div class="grid grid-cols-8" style="margin-bottom:18px;">
      ${statMini('Total', kpis.total, 0)}
      ${statMini('Technical', kpis.technical, 1)}
      ${statMini('Administrative', kpis.administrative, 2)}
      ${statMini('Open', kpis.open, 3)}
      ${statMini('Closed / Resolved', kpis.closed, 4)}
      ${statMini('Closure %', kpis.closurePct + '%', 5)}
      ${statMini('Repeated', kpis.repeated, 6)}
      ${statMini('Avg Open Age', kpis.avgOpenAge + 'd', 0)}
    </div>

    ${level !== 'gp' ? `
      <div class="section-card">
        <div class="section-card-head"><h2>${childLevelLabel(level)} within this ${LEVEL_LABEL[level]}</h2></div>
        <div id="children-table-slot" style="margin-bottom:16px;"></div>
        <div class="chart-canvas-wrap" style="height:260px;"><canvas id="chart-children"></canvas></div>
      </div>
    ` : `
      <div class="section-card">
        <div class="section-card-head"><h2>Tickets in ${escapeHtml(name)}</h2></div>
        <div id="ticket-table-slot"></div>
      </div>
    `}
  `;

  wireBreadcrumbs(root);

  if (level !== 'gp') {
    const childLevel = childLevelKey(level);
    const reportFns = { district: districtReport, taluk: talukReport, gp: gpReport };
    const childRows = reportFns[childLevel](scoped);

    renderDataTable(document.getElementById('children-table-slot'), `geo-children-${level}-${name}`, childRows, buildReportColumns(childLevel), {
      defaultSortKey: 'total',
      onRowClick: (row) => navigate(['geography', childLevel, row.name]),
      exportFilename: `eswathu-${childLevel}-under-${name}`,
    });

    renderChart('chart-children', horizontalBarConfig(
      childRows.slice(0, 15).map((r) => r.name),
      [{ label: 'Issues', data: childRows.slice(0, 15).map((r) => r.total), backgroundColor: paletteColor(1) }]
    ), (idx, label) => navigate(['geography', childLevel, label]));
  } else {
    renderDataTable(document.getElementById('ticket-table-slot'), `geo-tickets-${name}`, scoped, ticketColumns(), {
      defaultSortKey: 'raisedDate', defaultSortDir: 'desc',
      onRowClick: (row) => openTicketDrawer(row.ticketId),
      exportFilename: `eswathu-tickets-${name}`,
    });
  }
}

function childLevelKey(level) {
  return { division: 'district', district: 'taluk', taluk: 'gp' }[level];
}
function childLevelLabel(level) {
  return LEVEL_LABEL[childLevelKey(level)] + 's';
}

function buildCrumbs(level, name, scoped) {
  const items = [];
  if (level === 'division') {
    items.push({ label: 'Division Report', segments: ['geography', 'division'] });
    items.push({ label: name });
  } else if (level === 'district') {
    const division = scoped[0]?.division;
    items.push({ label: 'Division Report', segments: ['geography', 'division'] });
    if (division) items.push({ label: division, segments: ['geography', 'division', division] });
    items.push({ label: name });
  } else if (level === 'taluk') {
    const division = scoped[0]?.division, district = scoped[0]?.district;
    items.push({ label: 'Division Report', segments: ['geography', 'division'] });
    if (division) items.push({ label: division, segments: ['geography', 'division', division] });
    if (district) items.push({ label: district, segments: ['geography', 'district', district] });
    items.push({ label: name });
  } else {
    const division = scoped[0]?.division, district = scoped[0]?.district, taluk = scoped[0]?.taluk;
    items.push({ label: 'Division Report', segments: ['geography', 'division'] });
    if (division) items.push({ label: division, segments: ['geography', 'division', division] });
    if (district) items.push({ label: district, segments: ['geography', 'district', district] });
    if (taluk) items.push({ label: taluk, segments: ['geography', 'taluk', taluk] });
    items.push({ label: name });
  }
  return items;
}

function ticketColumns() {
  return [
    { key: 'ticketId', label: 'Ticket ID', render: (r) => ticketIdLinkHtml(r.ticketId, `#${escapeHtml(r.ticketId)}`) },
    { key: 'summary', label: 'Summary', className: 'wrap-cell', render: (r) => escapeHtml(r.summary || '—') },
    { key: 'issueType', label: 'Type', render: (r) => escapeHtml(r.issueType) },
    { key: 'statusGroup', label: 'Status', render: (r) => escapeHtml(r.statusGroup) },
    { key: 'assignedTo', label: 'Assigned To', render: (r) => escapeHtml(r.assignedTo || 'Unassigned') },
    { key: 'raisedDate', label: 'Raised', render: (r) => formatDate(r.raisedDate) },
    { key: 'ageDays', label: 'Age', render: (r) => r.ageDays !== null ? `${r.ageDays}d` : '—' },
  ];
}
