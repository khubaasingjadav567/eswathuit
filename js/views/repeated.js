// ==========================================================================
// Repeated Issues page — summary, geographic distribution, drill into a
// group's tickets.
// ==========================================================================

import { getFilteredDataset, hasDataset } from '../state.js?v=20260917a';
import { buildRepeatGroups } from '../processing/repeatEngine.js?v=20260917a';
import { renderFilterBar } from '../components/filters.js?v=20260917a';
import { renderDataTable } from '../components/tables.js?v=20260917a';
import { openTicketDrawer } from '../components/ticketDrawer.js?v=20260917a';
import { breadcrumbsHtml, wireBreadcrumbs } from '../components/breadcrumbs.js?v=20260917a';
import { escapeHtml, formatDate, ticketIdLinkHtml } from '../utils.js?v=20260917a';
import { emptyStateBlock, statMini } from './shared.js?v=20260917a';

// Some repeat groups key on an empty normalized summary (blank or non-Latin
// script text — see repeatEngine.js). An empty string can't survive as a
// URL hash segment (the router strips empty segments), so it is encoded
// with this sentinel token for deep-linking instead.
const BLANK_KEY_TOKEN = '__blank__';

function encodeGroupKey(key) {
  return key === '' ? BLANK_KEY_TOKEN : encodeURIComponent(key);
}
function decodeGroupKey(encoded) {
  return encoded === BLANK_KEY_TOKEN ? '' : decodeURIComponent(encoded);
}

export function renderRepeatedView(root, groupKeyEncoded) {
  if (!hasDataset()) {
    root.innerHTML = `<div class="view-heading"><div><h1>Repeated Issues</h1></div></div>` + emptyStateBlock('No issue data loaded', 'Upload the latest Excel/CSV file to begin.');
    return;
  }

  const tickets = getFilteredDataset();
  const groups = buildRepeatGroups(tickets);

  if (groupKeyEncoded) {
    renderGroupDetail(root, groups, decodeGroupKey(groupKeyEncoded));
    return;
  }

  if (!groups.length) {
    root.innerHTML = `<div class="view-heading"><div><h1>Repeated Issues</h1></div></div><div id="filter-bar-slot"></div>` +
      emptyStateBlock('No repeated issues found', 'No two tickets in the current view share an identical normalized summary.', 'bi-arrow-repeat');
    document.querySelector('#filter-bar-slot') && renderFilterBar(document.getElementById('filter-bar-slot'), { collapsible: true, defaultExpanded: false, key: 'repeated' });
    return;
  }

  const topGp = mostAffected(groups, 'gps');
  const topDistrict = mostAffected(groups, 'districts');
  const topDivision = mostAffected(groups, 'divisions');

  root.innerHTML = `
    <div class="view-heading">
      <div><h1>Repeated Issues</h1><p class="view-subtitle">${groups.length} repeat group(s), ${groups.reduce((s, g) => s + g.repeatCount, 0)} tickets total.</p></div>
    </div>
    <div id="filter-bar-slot"></div>

    <div class="grid grid-cols-4" style="margin-bottom:18px;">
      ${statMini('Top Repeated Issue', groups[0]?.repeatCount + '× — ' + truncate(groups[0]?.sampleSummary, 30), 0)}
      ${statMini('Most Affected GP', topGp, 1)}
      ${statMini('Most Affected District', topDistrict, 2)}
      ${statMini('Most Affected Division', topDivision, 3)}
    </div>

    <div class="section-card"><div id="table-slot"></div></div>
  `;

  renderFilterBar(document.getElementById('filter-bar-slot'), { collapsible: true, defaultExpanded: false, key: 'repeated' });

  renderDataTable(document.getElementById('table-slot'), 'repeated-groups', groups, [
    { key: 'sampleSummary', label: 'Issue / Summary', className: 'wrap-cell', render: (r) => escapeHtml(r.sampleSummary || '(blank / non-Latin summary)') },
    { key: 'repeatCount', label: 'Repeat Count', render: (r) => `<span class="badge-pill badge-purple">${r.repeatCount}×</span>` },
    { key: 'divisions', label: 'Division', render: (r) => escapeHtml(r.divisions.join(', ') || '—') },
    { key: 'districts', label: 'District', render: (r) => escapeHtml(r.districts.join(', ') || '—') },
    { key: 'taluks', label: 'Taluk', render: (r) => escapeHtml(r.taluks.join(', ') || '—') },
    { key: 'gps', label: 'Gram Panchayat', render: (r) => escapeHtml(r.gps.join(', ') || '—') },
    { key: 'openCount', label: 'Open', render: (r) => r.openCount },
    { key: 'closedCount', label: 'Closed', render: (r) => r.closedCount },
  ], {
    defaultSortKey: 'repeatCount',
    onRowClick: (row) => { window.location.hash = `#/repeated/${encodeGroupKey(row.key)}`; },
    emptyTitle: 'No repeated issues found', emptyMessage: 'No two tickets share an identical normalized summary.',
    exportFilename: 'eswathu-repeated-issues',
  });
}

function renderGroupDetail(root, groups, key) {
  const group = groups.find((g) => g.key === key);
  root.innerHTML = breadcrumbsHtml([{ label: 'Repeated Issues', segments: ['repeated'] }, { label: group ? truncate(group.sampleSummary, 40) : 'Group' }]);
  wireBreadcrumbs(root);

  if (!group) {
    root.innerHTML += emptyStateBlock('Repeat group not found', 'It may no longer exist under the current filters.');
    return;
  }

  const slot = document.createElement('div');
  root.appendChild(slot);
  slot.innerHTML = `
    <div class="view-heading"><div><h1>Repeated Issue Group</h1><p class="view-subtitle">${group.repeatCount} ticket(s) share this normalized summary.</p></div></div>
    <div class="section-card">
      <div class="drawer-summary-block" style="margin-bottom:16px;">${escapeHtml(group.sampleSummary || '(blank / non-Latin summary — see Data Quality)')}</div>
      <div id="table-slot"></div>
    </div>
  `;

  renderDataTable(slot.querySelector('#table-slot'), `repeated-group-${key}`, group.tickets, [
    { key: 'ticketId', label: 'Ticket ID', render: (r) => ticketIdLinkHtml(r.ticketId, `#${escapeHtml(r.ticketId)}`) },
    { key: 'statusGroup', label: 'Status', render: (r) => escapeHtml(r.statusGroup) },
    { key: 'division', label: 'Division', render: (r) => escapeHtml(r.division || '—') },
    { key: 'district', label: 'District', render: (r) => escapeHtml(r.district || '—') },
    { key: 'gp', label: 'GP', render: (r) => escapeHtml(r.gp || '—') },
    { key: 'assignedTo', label: 'Assigned To', render: (r) => escapeHtml(r.assignedTo) },
    { key: 'raisedDate', label: 'Raised', render: (r) => formatDate(r.raisedDate) },
  ], {
    onRowClick: (row) => openTicketDrawer(row.ticketId),
    exportFilename: 'eswathu-repeat-group',
  });
}

function mostAffected(groups, field) {
  const counts = new Map();
  for (const g of groups) {
    for (const v of g[field]) counts.set(v, (counts.get(v) || 0) + g.repeatCount);
  }
  let top = '—', topCount = 0;
  for (const [k, c] of counts.entries()) if (c > topCount) { top = k; topCount = c; }
  return top === '—' ? '—' : `${top} (${topCount})`;
}

function truncate(str, n) {
  const s = String(str || '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
