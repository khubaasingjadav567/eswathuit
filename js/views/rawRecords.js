// ==========================================================================
// Raw Records view — spec section 40. Shows the imported source data
// without silently modifying it; source vs derived fields are clearly
// distinguished.
// ==========================================================================

import { getFilteredDataset, hasDataset } from '../state.js?v=20260917a';
import { renderFilterBar } from '../components/filters.js?v=20260917a';
import { renderDataTable } from '../components/tables.js?v=20260917a';
import { openTicketDrawer } from '../components/ticketDrawer.js?v=20260917a';
import { escapeHtml, ticketIdLinkHtml } from '../utils.js?v=20260917a';
import { emptyStateBlock } from './shared.js?v=20260917a';

export function renderRawRecordsView(root) {
  if (!hasDataset()) {
    root.innerHTML = `<div class="view-heading"><div><h1>Raw Records</h1></div></div>` + emptyStateBlock('No issue data loaded', 'Upload the latest Excel/CSV file to begin.');
    return;
  }

  const tickets = getFilteredDataset();
  const sourceHeaders = tickets.length ? Object.keys(tickets[0].raw || {}) : [];

  root.innerHTML = `
    <div class="view-heading">
      <div><h1>Raw Records</h1><p class="view-subtitle">Untouched source values exactly as imported, alongside key derived fields for reference.</p></div>
    </div>
    <div id="filter-bar-slot"></div>
    <div class="section-card">
      <div class="section-card-head">
        <h2>Source Data <span class="field-source-tag source">source</span> + Reference <span class="field-source-tag derived">derived</span></h2>
      </div>
      <div id="table-slot"></div>
    </div>
  `;

  renderFilterBar(document.getElementById('filter-bar-slot'), { collapsible: true, defaultExpanded: false, key: 'raw' });

  const columns = [
    { key: '__ticketId', label: 'Ticket ID', className: 'derived-col', searchable: true, render: (r) => ticketIdLinkHtml(r.ticketId, `<span class="field-source-tag derived" style="margin:0;">#${escapeHtml(r.ticketId)}</span>`) },
    ...sourceHeaders.map((h) => ({
      key: `__raw_${h}`,
      label: h,
      render: (r) => escapeHtml(r.raw?.[h] ?? '—'),
    })),
  ];

  renderDataTable(document.getElementById('table-slot'), 'raw-records', tickets, columns, {
    onRowClick: (row) => openTicketDrawer(row.ticketId),
    emptyTitle: 'No records match the selected filters.',
    emptyMessage: 'Try adjusting or clearing your filters.',
    exportFilename: 'eswathu-raw-records',
    rowKey: 'ticketId',
  });
}
