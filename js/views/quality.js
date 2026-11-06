// ==========================================================================
// Data Quality page — spec section 39.
// ==========================================================================

import { getState, hasDataset, findTicketById } from '../state.js?v=20260917a';
import { severityBadgeClass } from '../analytics/qualityEngine.js?v=20260917a';
import { renderDataTable } from '../components/tables.js?v=20260917a';
import { breadcrumbsHtml, wireBreadcrumbs } from '../components/breadcrumbs.js?v=20260917a';
import { openTicketDrawer } from '../components/ticketDrawer.js?v=20260917a';
import { escapeHtml, formatDate, ticketIdLinkHtml } from '../utils.js?v=20260917a';
import { emptyStateBlock, statMini } from './shared.js?v=20260917a';

export function renderQualityView(root, flagEncoded) {
  if (!hasDataset()) {
    root.innerHTML = `<div class="view-heading"><div><h1>Data Quality</h1></div></div>` + emptyStateBlock('No issue data loaded', 'Upload the latest Excel/CSV file to begin.');
    return;
  }

  const dq = getState().dataQuality;

  if (flagEncoded) {
    renderFlagDetail(root, dq, decodeURIComponent(flagEncoded));
    return;
  }

  if (!dq.hasProblems) {
    root.innerHTML = `<div class="view-heading"><div><h1>Data Quality</h1></div></div>` +
      emptyStateBlock('No data-quality problems detected', 'All records passed the automated checks.', 'bi-shield-check');
    return;
  }

  root.innerHTML = `
    <div class="view-heading"><div><h1>Data Quality</h1><p class="view-subtitle">${dq.incompleteRecords} of ${dq.totalSourceRows} record(s) have at least one flag.</p></div></div>

    <div class="grid grid-cols-4" style="margin-bottom:18px;">
      ${statMini('Total Source Rows', dq.totalSourceRows, 0)}
      ${statMini('Unique Ticket IDs', dq.uniqueTicketIds, 1)}
      ${statMini('Duplicate Ticket IDs', dq.duplicateTicketIds, 2)}
      ${statMini('Unmapped GP Codes', dq.unmappedGpCodes, 3)}
    </div>

    <div class="section-card">
      <div class="section-card-head"><h2>Warnings by Type</h2><span class="section-sub">Click a row to review affected records</span></div>
      <div id="table-slot"></div>
    </div>
  `;

  renderDataTable(document.getElementById('table-slot'), 'quality-issues', dq.issues, [
    { key: 'severity', label: 'Severity', render: (r) => `<span class="badge-pill ${severityBadgeClass(r.severity)}">${r.severity.toUpperCase()}</span>` },
    { key: 'type', label: 'Issue Type', render: (r) => `<strong>${escapeHtml(r.type)}</strong>` },
    { key: 'affectedCount', label: 'Affected Count' },
  ], {
    defaultSortKey: 'affectedCount',
    onRowClick: (row) => { window.location.hash = `#/quality/${encodeURIComponent(row.type)}`; },
    exportFilename: 'eswathu-data-quality',
  });
}

function renderFlagDetail(root, dq, flagType) {
  const issue = dq.issues.find((i) => i.type === flagType);
  root.innerHTML = breadcrumbsHtml([{ label: 'Data Quality', segments: ['quality'] }, { label: flagType }]);
  wireBreadcrumbs(root);

  const slot = document.createElement('div');
  root.appendChild(slot);

  if (!issue) {
    slot.innerHTML = emptyStateBlock('No affected records', 'This warning type is not present in the current dataset.');
    return;
  }

  const tickets = issue.affectedTicketIds.map((id) => findTicketById(id)).filter(Boolean);

  slot.innerHTML = `
    <div class="view-heading"><div><h1>${escapeHtml(flagType)}</h1><p class="view-subtitle">${issue.affectedCount} affected record(s).</p></div></div>
    <div class="section-card"><div id="table-slot"></div></div>
  `;

  renderDataTable(slot.querySelector('#table-slot'), `quality-detail-${flagType}`, tickets, [
    { key: 'ticketId', label: 'Ticket ID', render: (r) => ticketIdLinkHtml(r.ticketId, `#${escapeHtml(r.ticketId)}`) },
    { key: 'summary', label: 'Summary', className: 'wrap-cell', render: (r) => escapeHtml(r.summary || '—') },
    { key: 'division', label: 'Division', render: (r) => escapeHtml(r.division || '—') },
    { key: 'district', label: 'District', render: (r) => escapeHtml(r.district || '—') },
    { key: 'raisedDate', label: 'Raised', render: (r) => formatDate(r.raisedDate) },
    { key: 'dataQualityFlags', label: 'All Flags', className: 'wrap-cell', render: (r) => r.dataQualityFlags.map((f) => `<span class="badge-pill badge-amber" style="margin:2px 4px 2px 0;">${escapeHtml(f)}</span>`).join('') },
  ], {
    onRowClick: (row) => openTicketDrawer(row.ticketId),
    exportFilename: `eswathu-quality-${flagType}`,
  });
}
