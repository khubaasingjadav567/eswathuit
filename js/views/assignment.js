// ==========================================================================
// Assignment / Handler workload page — spec section 37.
// ==========================================================================

import { getFilteredDataset, hasDataset } from '../state.js?v=20260917a';
import { assignmentReport } from '../analytics/assignmentEngine.js?v=20260929a';
import { renderFilterBar } from '../components/filters.js?v=20260917a';
import { renderDataTable } from '../components/tables.js?v=20260917a';
import { renderChart, horizontalBarConfig, paletteColor } from '../components/charts.js?v=20260917a';
import { breadcrumbsHtml, wireBreadcrumbs } from '../components/breadcrumbs.js?v=20260917a';
import { openTicketDrawer } from '../components/ticketDrawer.js?v=20260917a';
import { escapeHtml, formatDate, ticketIdLinkHtml } from '../utils.js?v=20260917a';
import { emptyStateBlock } from './shared.js?v=20260917a';

export function renderAssignmentView(root, nameEncoded) {
  if (!hasDataset()) {
    root.innerHTML = `<div class="view-heading"><div><h1>Assignment / Handler</h1></div></div>` + emptyStateBlock('No issue data loaded', 'Upload the latest Excel/CSV file to begin.');
    return;
  }

  const tickets = getFilteredDataset();

  if (nameEncoded) {
    renderHandlerDetail(root, tickets, decodeURIComponent(nameEncoded));
    return;
  }

  const rows = assignmentReport(tickets);

  root.innerHTML = `
    <div class="view-heading"><div><h1>Assignment / Handler</h1><p class="view-subtitle">${rows.length} handler(s) with assigned tickets in the current view.</p></div></div>
    <div id="filter-bar-slot"></div>
    <div class="chart-card" style="margin-bottom:18px;">
      <h2>Workload by Handler (Top 15)</h2>
      <div class="chart-canvas-wrap" style="height:320px;"><canvas id="chart-assignment-detail"></canvas></div>
    </div>
    <div class="section-card"><div id="table-slot"></div></div>
  `;

  renderFilterBar(document.getElementById('filter-bar-slot'), { collapsible: true, defaultExpanded: false, key: 'assignment' });

  const top = rows.slice(0, 15);
  renderChart('chart-assignment-detail', horizontalBarConfig(
    top.map((r) => r.assignedTo), [{ label: 'Issues', data: top.map((r) => r.total), backgroundColor: paletteColor(6) }]
  ), (idx, label) => { window.location.hash = `#/assignment/${encodeURIComponent(label)}`; });

  renderDataTable(document.getElementById('table-slot'), 'assignment-report', rows, [
    { key: 'assignedTo', label: 'Assigned To', render: (r) => `<strong>${escapeHtml(r.assignedTo)}</strong>` },
    { key: 'districtName', label: 'District Name', render: (r) => escapeHtml(r.districtName || '—') },
    { key: 'total', label: 'Total Issues' },
    { key: 'open', label: 'Open' },
    { key: 'closed', label: 'Closed / Resolved' },
    { key: 'closurePct', label: 'Closure %', render: (r) => `${r.closurePct}%` },
    { key: 'avgOpenAge', label: 'Avg Open Age', render: (r) => `${r.avgOpenAge}d` },
  ], {
    defaultSortKey: 'total',
    onRowClick: (row) => { window.location.hash = `#/assignment/${encodeURIComponent(row.assignedTo)}`; },
    exportFilename: 'eswathu-assignment-report',
  });
}

function renderHandlerDetail(root, tickets, name) {
  const scoped = tickets.filter((t) => (t.assignedTo || 'Unassigned') === name);
  root.innerHTML = breadcrumbsHtml([{ label: 'Assignment / Handler', segments: ['assignment'] }, { label: name }]);
  wireBreadcrumbs(root);

  const slot = document.createElement('div');
  root.appendChild(slot);
  slot.innerHTML = `
    <div class="view-heading"><div><h1>${escapeHtml(name)}</h1><p class="view-subtitle">${scoped.length} assigned ticket(s).</p></div></div>
    <div class="section-card"><div id="table-slot"></div></div>
  `;

  renderDataTable(slot.querySelector('#table-slot'), `assignment-tickets-${name}`, scoped, [
    { key: 'ticketId', label: 'Ticket ID', render: (r) => ticketIdLinkHtml(r.ticketId, `#${escapeHtml(r.ticketId)}`) },
    { key: 'summary', label: 'Summary', className: 'wrap-cell', render: (r) => escapeHtml(r.summary || '—') },
    { key: 'loginId', label: 'Reporter', render: (r) => escapeHtml(r.loginId || '—') },
    { key: 'assignedTo', label: 'Assigned To', render: (r) => escapeHtml(r.assignedTo || 'Unassigned') },
    { key: 'propertyId', label: 'Property ID', render: (r) => escapeHtml(r.propertyId || r.raw?.['Property ID'] || '—'), exportValue: (r) => r.propertyId || r.raw?.['Property ID'] || '' },
    { key: 'statusGroup', label: 'Status', render: (r) => escapeHtml(r.statusGroup) },
    { key: 'division', label: 'Division', render: (r) => escapeHtml(r.division || '—') },
    { key: 'district', label: 'District', render: (r) => escapeHtml(r.district || '—') },
    { key: 'taluk', label: 'Taluk', render: (r) => escapeHtml(r.taluk || '—') },
    { key: 'gp', label: 'Gram Panchayat', render: (r) => escapeHtml(r.gp || '—') },
    { key: 'raisedDate', label: 'Raised', render: (r) => formatDate(r.raisedDate) },
    { key: 'ageDays', label: 'Age', render: (r) => r.ageDays !== null ? `${r.ageDays}d` : '—' },
  ], {
    defaultSortKey: 'ageDays', defaultSortDir: 'desc',
    onRowClick: (row) => openTicketDrawer(row.ticketId),
    exportFilename: `eswathu-assignment-${name}`,
  });
}
