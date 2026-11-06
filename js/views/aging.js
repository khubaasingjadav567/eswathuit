// ==========================================================================
// Aging Analysis page — spec section 35.
// ==========================================================================

import { getFilteredDataset, hasDataset } from '../state.js?v=20260917a';
import { AGING_GROUPS } from '../processing/agingEngine.js?v=20260917a';
import { renderFilterBar } from '../components/filters.js?v=20260917a';
import { renderDataTable } from '../components/tables.js?v=20260917a';
import { renderChart, barConfig, paletteColor } from '../components/charts.js?v=20260917a';
import { breadcrumbsHtml, wireBreadcrumbs } from '../components/breadcrumbs.js?v=20260917a';
import { openTicketDrawer } from '../components/ticketDrawer.js?v=20260917a';
import { escapeHtml, formatDate, pct, ticketIdLinkHtml } from '../utils.js?v=20260917a';
import { emptyStateBlock } from './shared.js?v=20260917a';

export function renderAgingView(root, groupEncoded) {
  if (!hasDataset()) {
    root.innerHTML = `<div class="view-heading"><div><h1>Aging Analysis</h1></div></div>` + emptyStateBlock('No issue data loaded', 'Upload the latest Excel/CSV file to begin.');
    return;
  }

  const tickets = getFilteredDataset();
  const openTickets = tickets.filter((t) => t.statusGroup === 'Open / Active' && t.ageDays !== null);

  if (groupEncoded) {
    renderGroupDetail(root, openTickets, decodeURIComponent(groupEncoded));
    return;
  }

  root.innerHTML = `
    <div class="view-heading"><div><h1>Aging Analysis</h1><p class="view-subtitle">${openTickets.length} open/active ticket(s) with a known raised date.</p></div></div>
    <div id="filter-bar-slot"></div>

    <div class="section-card">
      <div class="section-card-head"><h2>Aging Buckets</h2></div>
      <div class="grid grid-cols-3" id="aging-cards-slot" style="margin-bottom:6px;"></div>
    </div>

    <div class="chart-card" style="margin-bottom:18px;">
      <h2>Open Aging Distribution</h2>
      <div class="chart-canvas-wrap"><canvas id="chart-aging-detail"></canvas></div>
    </div>
  `;

  renderFilterBar(document.getElementById('filter-bar-slot'), { collapsible: true, defaultExpanded: false, key: 'aging' });

  if (!openTickets.length) {
    document.getElementById('aging-cards-slot').innerHTML = emptyStateBlock('No open issues', 'There are no open/active tickets in the current view.');
    return;
  }

  /*
   * FIXED 2026-09-11: every bucket card used the same plain white
   * .section-card background, with only a red/blue badge distinguishing
   * "critical" (61+ days) from everything else — so all 6 cards read as
   * visually identical at a glance. The bar chart just below already
   * color-codes each bucket distinctly; cards now use that exact same
   * per-bucket color (via paletteColor(), imported from charts.js) as a
   * left-border accent + a light background tint, so a card and its bar
   * in the chart are visibly "the same bucket."
   */
  const bucketColor = (i) => (i >= 4 ? '#dc3545' : paletteColor(i));
  const tint = (hex, alpha) => {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  const cardsHtml = AGING_GROUPS.map((g, i) => {
    const inGroup = openTickets.filter((t) => t.agingGroup === g);
    const avgAge = inGroup.length ? Math.round(inGroup.reduce((s, t) => s + t.ageDays, 0) / inGroup.length) : 0;
    const oldest = inGroup.reduce((max, t) => (!max || t.ageDays > max.ageDays ? t : max), null);
    const color = bucketColor(i);
    return `
      <div class="section-card clickable-list-row" data-aging-group="${encodeURIComponent(g)}"
           style="cursor:pointer; border-left: 4px solid ${color}; background: ${tint(color, 0.07)};">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div style="font-size:20px;font-weight:800;color:${color};">${inGroup.length}</div>
            <div class="text-muted-sm" style="text-transform:uppercase;font-weight:700;">${g}</div>
          </div>
          <span class="badge-pill" style="background:${color};color:#fff;">${pct(inGroup.length, openTickets.length)}%</span>
        </div>
        <div class="text-muted-sm" style="margin-top:8px;">Avg age: ${avgAge}d &nbsp;•&nbsp; Oldest: ${oldest ? oldest.ageDays + 'd (#' + oldest.ticketId + ')' : '—'}</div>
      </div>
    `;
  }).join('');
  document.getElementById('aging-cards-slot').innerHTML = cardsHtml;

  document.querySelectorAll('[data-aging-group]').forEach((el) => {
    el.addEventListener('click', () => { window.location.hash = `#/aging/${el.dataset.agingGroup}`; });
  });

  renderChart('chart-aging-detail', barConfig(
    AGING_GROUPS,
    [{ label: 'Open Issues', data: AGING_GROUPS.map((g) => openTickets.filter((t) => t.agingGroup === g).length), backgroundColor: AGING_GROUPS.map((_, i) => i >= 4 ? '#dc3545' : paletteColor(i)) }]
  ), (idx, label) => { window.location.hash = `#/aging/${encodeURIComponent(label)}`; });
}

function renderGroupDetail(root, openTickets, group) {
  const inGroup = openTickets.filter((t) => t.agingGroup === group);
  root.innerHTML = breadcrumbsHtml([{ label: 'Aging Analysis', segments: ['aging'] }, { label: group }]);
  wireBreadcrumbs(root);

  const slot = document.createElement('div');
  root.appendChild(slot);
  slot.innerHTML = `
    <div class="view-heading"><div><h1>Aging Group: ${escapeHtml(group)}</h1><p class="view-subtitle">${inGroup.length} open ticket(s).</p></div></div>
    <div class="section-card"><div id="table-slot"></div></div>
  `;

  renderDataTable(slot.querySelector('#table-slot'), `aging-${group}`, inGroup, [
    { key: 'ticketId', label: 'Ticket ID', render: (r) => ticketIdLinkHtml(r.ticketId, `#${escapeHtml(r.ticketId)}`) },
    { key: 'summary', label: 'Summary', className: 'wrap-cell', render: (r) => escapeHtml(r.summary || '—') },
    // This page only ever lists Open/Active tickets (see the openTickets
    // filter above), so this column will always read "Open / Active" —
    // included anyway since it was explicitly asked for, and it keeps
    // this table's columns consistent with the other issue tables.
    { key: 'statusGroup', label: 'Status Group', render: (r) => `<span class="badge-pill badge-red">${escapeHtml(r.statusGroup)}</span>` },
    { key: 'division', label: 'Division', render: (r) => escapeHtml(r.division || '—') },
    { key: 'district', label: 'District', render: (r) => escapeHtml(r.district || '—') },
    { key: 'taluk', label: 'Taluk', render: (r) => escapeHtml(r.taluk || '—') },
    { key: 'gp', label: 'GP', render: (r) => escapeHtml(r.gp || '—') },
    { key: 'assignedTo', label: 'Assigned To', render: (r) => escapeHtml(r.assignedTo) },
    { key: 'raisedDate', label: 'Raised', render: (r) => formatDate(r.raisedDate) },
    { key: 'ageDays', label: 'Age (Days)', render: (r) => `${r.ageDays}d` },
  ], {
    defaultSortKey: 'ageDays',
    onRowClick: (row) => openTicketDrawer(row.ticketId),
    exportFilename: `eswathu-aging-${group}`,
  });
}
