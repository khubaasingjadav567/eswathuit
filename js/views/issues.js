// ==========================================================================
// Ticket workbench — Total / Technical / Administrative / Open / Closed.
// ==========================================================================

import { getFilteredDataset, hasDataset } from '../state.js?v=20260917a';
import { renderFilterBar } from '../components/filters.js?v=20260917a';
import { renderDataTable } from '../components/tables.js?v=20260917a';
import { openTicketDrawer } from '../components/ticketDrawer.js?v=20260917a';
import { formatDate, escapeHtml, ticketIdLinkHtml } from '../utils.js?v=20260917a';
import { emptyStateBlock } from './shared.js?v=20260917a';

const SCOPE_CONFIG = {
  all: { title: 'Total Issues', filter: () => true },
  technical: { title: 'Technical Issues', filter: (t) => t.issueType === 'Technical' },
  administrative: { title: 'Administrative Issues', filter: (t) => t.issueType === 'Administrative' },
  open: { title: 'Open / Active Issues', filter: (t) => t.statusGroup === 'Open / Active' },
  closed: { title: 'Closed / Resolved Issues', filter: (t) => t.statusGroup === 'Closed / Resolved' },
};

const COLUMNS = [
  { key: 'ticketId', label: 'Ticket ID', render: (r) => ticketIdLinkHtml(r.ticketId, `#${escapeHtml(r.ticketId)}`) },
  { key: 'summary', label: 'Summary', className: 'wrap-cell', render: (r) => escapeHtml(r.summary || '—') },
  { key: 'issueType', label: 'Issue Type', render: (r) => badge(r.issueType === 'Administrative' ? 'orange' : 'blue', r.issueType) },
  { key: 'originalStatus', label: 'Original Status', render: (r) => escapeHtml(r.originalStatus || '—') },
  { key: 'statusGroup', label: 'Status Group', render: (r) => badge(r.statusGroup === 'Closed / Resolved' ? 'green' : 'red', r.statusGroup) },
  { key: 'assignedTo', label: 'Assigned To', render: (r) => escapeHtml(r.assignedTo || 'Unassigned') },
  { key: 'raisedDate', label: 'Raised Date', render: (r) => formatDate(r.raisedDate) },
  { key: 'closedDate', label: 'Closed Date', render: (r) => r.closedDate ? formatDate(r.closedDate) : '—' },
  { key: 'ageDays', label: 'Age', render: (r) => r.ageDays !== null ? `${r.ageDays}d` : '—' },
  { key: 'agingGroup', label: 'Aging Group', render: (r) => r.agingGroup ? badge('amber', r.agingGroup) : '—' },
  { key: 'division', label: 'Division', render: (r) => escapeHtml(r.division || '—') },
  { key: 'district', label: 'District', render: (r) => escapeHtml(r.district || '—') },
  { key: 'taluk', label: 'Taluk', render: (r) => escapeHtml(r.taluk || '—') },
  { key: 'gp', label: 'Gram Panchayat', render: (r) => escapeHtml(r.gp || '—') },
  { key: 'gpCode', label: 'GP Code', render: (r) => escapeHtml(r.gpCode || '—') },
  { key: 'loginId', label: 'LoginID', render: (r) => escapeHtml(r.loginId || '—') },
  { key: 'repeatStatus', label: 'Repeat Status', render: (r) => r.repeatStatus === 'Repeated' ? badge('purple', `Repeated (${r.repeatCount})`) : badge('gray', 'Unique') },
];

function badge(color, text) {
  return `<span class="badge-pill badge-${color}">${escapeHtml(text)}</span>`;
}

/*
 * Default row order for every scope EXCEPT Closed/Resolved: Open/Active
 * tickets first, Closed/Resolved always last, and within each group the
 * oldest tickets (highest Age) first — so the most urgent backlog is what
 * you see without touching a filter. This only sets the INITIAL order;
 * clicking any column header still re-sorts by that column as normal
 * (renderDataTable only applies this ordering when no sort column has
 * been picked yet for this table).
 */
function sortOpenFirstThenOldest(tickets) {
  return [...tickets].sort((a, b) => {
    const aOpen = a.statusGroup === 'Open / Active' ? 0 : 1;
    const bOpen = b.statusGroup === 'Open / Active' ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    const aAge = a.ageDays ?? -Infinity;
    const bAge = b.ageDays ?? -Infinity;
    return bAge - aAge;
  });
}

export function renderIssuesView(root, scopeKey = 'all') {
  const scope = SCOPE_CONFIG[scopeKey] || SCOPE_CONFIG.all;

  if (!hasDataset()) {
    root.innerHTML = `<div class="view-heading"><div><h1>${scope.title}</h1></div></div>` + emptyStateBlock('No issue data loaded', 'Upload the latest Excel/CSV file to begin.');
    return;
  }

  let tickets = getFilteredDataset().filter(scope.filter);
  if (scopeKey !== 'closed') tickets = sortOpenFirstThenOldest(tickets);

  root.innerHTML = `
    <div class="view-heading">
      <div>
        <h1>${scope.title}</h1>
        <p class="view-subtitle">${tickets.length.toLocaleString()} record(s) matching current filters.</p>
      </div>
    </div>
    <div id="filter-bar-slot"></div>
    <div class="section-card">
      <div id="table-slot"></div>
    </div>
  `;

  renderFilterBar(document.getElementById('filter-bar-slot'), { collapsible: true, defaultExpanded: false, key: 'issues' });

  renderDataTable(document.getElementById('table-slot'), `issues-${scopeKey}`, tickets, COLUMNS, {
    // No defaultSortKey for the non-closed scopes: leaving it unset means
    // renderDataTable shows `tickets` in the order given (the Open-first /
    // oldest-first order set above) until the user clicks a column header
    // to sort by something else. Closed/Resolved keeps its original
    // newest-first behavior, per "except closed/resolved".
    ...(scopeKey === 'closed' ? { defaultSortKey: 'raisedDate', defaultSortDir: 'desc' } : {}),
    onRowClick: (row) => openTicketDrawer(row.ticketId),
    emptyTitle: 'No records match the selected filters.',
    emptyMessage: 'Try adjusting or clearing your filters.',
    exportFilename: `eswathu-${scopeKey}-issues`,
    rowKey: 'ticketId',
  });
}
