// ==========================================================================
// Top header bar.
// ==========================================================================

import { getState, setState, getFilteredDataset, hasDataset } from '../state.js?v=20260917a';
import { formatDateTime, navigate, escapeHtml } from '../utils.js?v=20260917a';
import { openImportCenter } from '../views/import.js?v=20260917a';
import { logout, isSuperAdmin } from '../auth.js?v=20260917a';

const ROLE_LABELS = { SUPER_ADMIN: 'Super Admin', DIVISION: 'Division', DISTRICT: 'District' };

let notifOpen = false;

// Registered once (not per-render) to avoid leaking a new document listener
// on every header re-render — looks up the current dropdown/button by id
// each time it fires, since renderHeader() replaces the DOM each render.
document.addEventListener('click', (e) => {
  const dropdown = document.getElementById('header-notif-dropdown');
  const btn = document.getElementById('header-notif-btn');
  if (!dropdown || dropdown.hidden) return;
  if (dropdown.contains(e.target) || e.target === btn || btn?.contains(e.target)) return;
  notifOpen = false;
  dropdown.hidden = true;
});

export function renderHeader() {
  const header = document.getElementById('app-header');
  const state = getState();

  const filtered = hasDataset() ? getFilteredDataset() : [];
  const meta = state.importMeta;
  const dq = state.dataQuality;
  const hasWarnings = Boolean(dq?.hasProblems);
  const warningCount = hasWarnings ? dq.issues.reduce((s, i) => s + i.affectedCount, 0) : 0;
  const warningMessage = hasWarnings
    ? `${warningCount} data-quality warning(s) detected across ${dq.incompleteRecords} record(s). Review before relying on geographic breakdowns.`
    : '';

  /*
   * ADDED 2026-09-16: the live-sync cron job can only reach
   * eSwathu with a valid ESWATHU_COOKIE. When it expires, every run
   * fails the same way until someone pastes a fresh one in Master
   * Data / Settings — previously the only way to notice was checking
   * the Hostinger cron log by hand. liveSyncStatus is polled by
   * app.js (see pollLiveSyncStatus()) from api/report-sync-status.php,
   * written by cron/sync_to_dashboard.php after every run. Only
   * Super Admin sees this — Division accounts can't act on it, and
   * Master Data / Settings (where it's fixed) is already Super-Admin-only.
   */
  const cookieExpired = Boolean(
    isSuperAdmin(state.session)
    && state.liveSyncStatus
    && state.liveSyncStatus.ok === false
    && state.liveSyncStatus.cookieExpired
  );
  const hasNotifs = hasWarnings || cookieExpired;

  const lastCheckedDate = state.liveSyncStatus?.checkedAt ? new Date(state.liveSyncStatus.checkedAt) : null;
  const displayUpdatedAt = (lastCheckedDate && !isNaN(lastCheckedDate.getTime()) && (!meta.importedAt || lastCheckedDate > meta.importedAt))
    ? lastCheckedDate
    : meta.importedAt;
  const updatedTooltip = (meta.importedAt && displayUpdatedAt !== meta.importedAt)
    ? ` title="Last data change: ${escapeHtml(formatDateTime(meta.importedAt))}"`
    : '';

  header.innerHTML = `
    <button class="header-menu-btn" id="header-menu-btn" aria-label="Open menu"><i class="bi bi-list"></i></button>
    <div class="header-titles">
      <div class="header-title">eSwathu Issue Tracking Reporter</div>
      <div class="header-meta">
        <span><i class="bi bi-file-earmark"></i>${meta.filename ? meta.filename : 'No file imported'}</span>
        ${displayUpdatedAt ? `<span${updatedTooltip}><i class="bi bi-clock-history"></i>Updated ${formatDateTime(displayUpdatedAt)}</span>` : ''}
        ${hasDataset() ? `<span><i class="bi bi-hash"></i>${state.processedDataset.length} records</span>` : ''}
        ${hasDataset() ? `<span><i class="bi bi-funnel"></i>${filtered.length} in view</span>` : ''}
      </div>
    </div>
    <div class="header-spacer"></div>
    <div class="header-actions">
      <div class="header-notif-wrap">
        <button class="header-notif-btn" id="header-notif-btn" aria-label="Notifications" ${!hasNotifs ? 'disabled' : ''}>
          <i class="bi bi-bell"></i>
          ${hasNotifs ? `<span class="notif-dot"></span>` : ''}
        </button>
        ${hasNotifs ? `
          <div class="header-notif-dropdown" id="header-notif-dropdown" hidden>
            ${cookieExpired ? `
              <div class="header-notif-item" id="header-notif-item-cookie">
                <i class="bi bi-key-fill"></i>
                <span>Live sync can't reach eSwathu — the session cookie has expired. Click to update it in Master Data / Settings.</span>
              </div>
            ` : ''}
            ${hasWarnings ? `
              <div class="header-notif-item" id="header-notif-item">
                <i class="bi bi-exclamation-triangle-fill"></i>
                <span>${warningMessage}</span>
              </div>
            ` : ''}
          </div>
        ` : ''}
      </div>
      ${isSuperAdmin(state.session) ? `<button class="btn-import" id="header-import-btn"><i class="bi bi-cloud-upload"></i><span class="btn-label">Import Latest Data</span></button>` : ''}
      ${state.session ? `
        <div class="user-chip" title="${
          state.session.role === 'DIVISION' ? 'Scoped to ' + state.session.division
          : state.session.role === 'DISTRICT' ? 'Scoped to ' + state.session.district
          : 'Full access'
        }">
          <i class="bi bi-person-circle"></i>
          <span class="user-chip-name">${state.session.username}</span>
          <span class="user-chip-role">${
            state.session.role === 'DIVISION' ? escapeHtml(state.session.division || 'Division')
            : state.session.role === 'DISTRICT' ? escapeHtml(state.session.district || 'District')
            : (ROLE_LABELS[state.session.role] || state.session.role)
          }</span>
        </div>
        <button class="btn-logout" id="header-logout-btn" aria-label="Logout"><i class="bi bi-box-arrow-right"></i><span class="btn-label">Logout</span></button>
      ` : ''}
    </div>
  `;

  document.getElementById('header-menu-btn')?.addEventListener('click', () => setState({ sidebarOpen: true }));
  document.getElementById('header-import-btn')?.addEventListener('click', () => openImportCenter());
  document.getElementById('header-logout-btn')?.addEventListener('click', () => logout());

  const notifBtn = document.getElementById('header-notif-btn');
  const notifDropdown = document.getElementById('header-notif-dropdown');
  if (notifBtn && notifDropdown) {
    notifDropdown.hidden = !notifOpen;
    notifBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      notifOpen = !notifOpen;
      notifDropdown.hidden = !notifOpen;
    });
    document.getElementById('header-notif-item')?.addEventListener('click', () => {
      notifOpen = false;
      navigate(['quality']);
    });
    document.getElementById('header-notif-item-cookie')?.addEventListener('click', () => {
      notifOpen = false;
      navigate(['master-data']);
    });
  }
}
