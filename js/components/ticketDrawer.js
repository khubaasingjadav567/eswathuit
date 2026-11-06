// ==========================================================================
// Ticket detail modal — centered dialog with a multi-column, horizontal
// layout for full identification, classification, geography, timeline,
// assignment, issue, and repeat info.
// ==========================================================================

import { getState, setState, findTicketById } from '../state.js?v=20260917a';
import { formatDate, escapeHtml } from '../utils.js?v=20260917a';
import { GP_MAPPING_STATUS } from '../processing/gpMapper.js?v=20260917a';

export function openTicketDrawer(ticketId) {
  setState({ selectedTicketId: ticketId });
}

export function closeTicketDrawer() {
  setState({ selectedTicketId: null });
}

function row(label, value) {
  return `<div class="drawer-row"><span class="dr-label">${label}</span><span class="dr-value">${value ?? '—'}</span></div>`;
}

function badgeForStatusGroup(sg) {
  return sg === 'Closed / Resolved' ? `<span class="badge-pill badge-green">${sg}</span>` : `<span class="badge-pill badge-red">${sg}</span>`;
}

function badgeForIssueType(t) {
  return t === 'Administrative' ? `<span class="badge-pill badge-orange">${t}</span>` : `<span class="badge-pill badge-blue">${t}</span>`;
}

function badgeForGpMapping(status) {
  if (status === GP_MAPPING_STATUS.MAPPED) return `<span class="badge-pill badge-green">Mapped</span>`;
  if (status === GP_MAPPING_STATUS.UNMAPPED) return `<span class="badge-pill badge-amber">Unmapped GP Code</span>`;
  return `<span class="badge-pill badge-gray">Not Applicable</span>`;
}

export function renderTicketDrawer() {
  const root = document.getElementById('ticket-drawer-root');
  const state = getState();

  if (!state.selectedTicketId) {
    root.innerHTML = '';
    return;
  }

  const t = findTicketById(state.selectedTicketId);
  if (!t) {
    root.innerHTML = '';
    return;
  }

  root.innerHTML = `
    <div class="ticket-modal-backdrop" id="ticket-drawer-backdrop">
      <div class="ticket-modal" role="dialog" aria-modal="true" aria-label="Ticket details">
        <div class="ticket-drawer-header">
          <div>
            <div class="td-title">Ticket #${escapeHtml(t.ticketId)}</div>
            <div class="td-sub">${badgeForIssueType(t.issueType)} &nbsp; ${badgeForStatusGroup(t.statusGroup)}</div>
          </div>
          <button class="td-close" id="ticket-drawer-close" aria-label="Close"><i class="bi bi-x-lg"></i></button>
        </div>
        <div class="ticket-drawer-body">

          <div class="ticket-modal-grid">
            <div class="drawer-section">
              <h3>Identification</h3>
              ${row('Ticket ID', escapeHtml(t.ticketId))}
              ${row('LoginID', escapeHtml(t.loginId || '—'))}
              ${row('GP Code', escapeHtml(t.gpCode || '—'))}
              ${row('GP Mapping Status', badgeForGpMapping(t.gpMappingStatus))}
            </div>

            <div class="drawer-section">
              <h3>Classification</h3>
              ${row('Issue Type', badgeForIssueType(t.issueType))}
              ${row('Original Status', escapeHtml(t.originalStatus || '—'))}
              ${row('Status Group', badgeForStatusGroup(t.statusGroup))}
              ${row('Resolution (source)', escapeHtml(t.resolution || '—'))}
            </div>

            <div class="drawer-section">
              <h3>Geography</h3>
              ${row('Division', escapeHtml(t.division || '—'))}
              ${row('District', escapeHtml(t.district || '—'))}
              ${row('Taluk', escapeHtml(t.taluk || '—'))}
              ${row('Gram Panchayat', escapeHtml(t.gp || '—'))}
            </div>

            <div class="drawer-section">
              <h3>Timeline</h3>
              ${row('Raised Date', formatDate(t.raisedDate))}
              ${row('Closed / Resolved Date', t.closedDate ? formatDate(t.closedDate) : '—')}
              ${row('Age (Days)', t.ageDays !== null ? t.ageDays : '—')}
              ${row('Aging Group', t.agingGroup || (t.statusGroup === 'Closed / Resolved' ? 'N/A (Closed)' : '—'))}
            </div>

            <div class="drawer-section">
              <h3>Assignment</h3>
              ${row('Assigned To', escapeHtml(t.assignedTo || 'Unassigned'))}
            </div>

            <div class="drawer-section">
              <h3>Repeat</h3>
              ${row('Repeat Status', t.repeatStatus === 'Repeated' ? `<span class="badge-pill badge-purple">Repeated</span>` : `<span class="badge-pill badge-gray">Unique</span>`)}
              ${row('Repeat Count', t.repeatCount)}
              ${t.relatedTicketIds.length ? `
                <div style="margin-top:8px;">
                  ${t.relatedTicketIds.map((id) => `<button class="related-ticket-chip" data-related-ticket="${escapeHtml(id)}"><i class="bi bi-ticket-perforated"></i> #${escapeHtml(id)}</button>`).join('')}
                </div>
              ` : ''}
            </div>
          </div>

          <div class="drawer-section drawer-section-full">
            <h3>Issue</h3>
            <div class="drawer-summary-block">${escapeHtml(t.summary || '(no summary provided)')}</div>
            ${t.description ? `
              <div class="dr-label" style="margin-top:14px;display:block;">Description</div>
              <div class="drawer-summary-block" style="margin-top:6px;white-space:pre-wrap;">${escapeHtml(t.description)}</div>
            ` : ''}
          </div>

          ${t.attachedFiles ? `
          <div class="drawer-section drawer-section-full">
            <h3>Attachments</h3>
            <div>
              ${t.attachedFiles.split(';').map((f) => f.trim()).filter(Boolean).map((f) => `
                <span class="badge-pill badge-gray" style="margin:0 6px 6px 0;display:inline-flex;align-items:center;gap:6px;">
                  <i class="bi bi-paperclip"></i> ${escapeHtml(f)}
                </span>
              `).join('')}
            </div>
            <p style="margin:8px 0 0;font-size:12px;color:var(--text-muted,#888);">
              File name(s) only — the actual file is stored on the live eSwathu site behind a login and isn't downloaded here, so it can't be previewed or opened from this dashboard yet.
            </p>
          </div>` : ''}

          ${t.issueHistory ? `
          <div class="drawer-section drawer-section-full">
            <h3>Issue History</h3>
            <div class="drawer-summary-block" style="white-space:normal;">
              <ul style="margin:0;padding-left:18px;">
                ${t.issueHistory.split('|').map((h) => h.trim()).filter(Boolean).map((h) => `<li style="margin-bottom:4px;">${escapeHtml(h)}</li>`).join('')}
              </ul>
            </div>
          </div>` : ''}

          ${t.dataQualityFlags.length ? `
          <div class="drawer-section drawer-section-full">
            <h3>Data Quality Flags</h3>
            <div>${t.dataQualityFlags.map((f) => `<span class="badge-pill badge-amber" style="margin:0 6px 6px 0;">${escapeHtml(f)}</span>`).join('')}</div>
          </div>` : ''}

        </div>
      </div>
    </div>
  `;

  const backdrop = document.getElementById('ticket-drawer-backdrop');
  document.getElementById('ticket-drawer-close')?.addEventListener('click', closeTicketDrawer);
  backdrop?.addEventListener('mousedown', (e) => { if (e.target === backdrop) closeTicketDrawer(); });
  root.querySelectorAll('[data-related-ticket]').forEach((btn) => {
    btn.addEventListener('click', () => openTicketDrawer(btn.dataset.relatedTicket));
  });

  const escHandler = (e) => {
    if (e.key === 'Escape') {
      closeTicketDrawer();
      document.removeEventListener('keydown', escHandler);
    }
  };
  document.addEventListener('keydown', escHandler);
}
