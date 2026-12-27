// ==========================================================================
// Persistent sidebar navigation. Every link maps to a working route — no
// placeholders.
// ==========================================================================

import { getState, setState } from '../state.js?v=20260917a';
import { buildHash } from '../utils.js?v=20260917a';

const NAV_SECTIONS = [
  {
    label: 'Main',
    items: [
      { icon: 'bi-speedometer2', label: 'Dashboard', segments: ['dashboard'] },
      { icon: 'bi-collection', label: 'Total Issues', segments: ['issues', 'all'] },
      { icon: 'bi-tools', label: 'Technical Issues', segments: ['issues', 'technical'] },
      { icon: 'bi-file-earmark-text', label: 'Administrative Issues', segments: ['issues', 'administrative'] },
      { icon: 'bi-exclamation-circle', label: 'Open / Active', segments: ['issues', 'open'] },
      { icon: 'bi-check-circle', label: 'Closed / Resolved', segments: ['issues', 'closed'] },
    ],
  },
  {
    label: 'Geographic Monitoring',
    items: [
      { icon: 'bi-diagram-3', label: 'Division Report', segments: ['geography', 'division'] },
      { icon: 'bi-map', label: 'District Report', segments: ['geography', 'district'] },
      { icon: 'bi-signpost-split', label: 'Taluk Report', segments: ['geography', 'taluk'] },
      { icon: 'bi-geo-alt', label: 'Gram Panchayat Report', segments: ['geography', 'gp'] },
    ],
  },
  {
    label: 'Analysis',
    items: [
      { icon: 'bi-arrow-repeat', label: 'Repeated Issues', segments: ['repeated'] },
      { icon: 'bi-hourglass-split', label: 'Aging Analysis', segments: ['aging'] },
      { icon: 'bi-graph-up', label: 'Trends', segments: ['trends'] },
      { icon: 'bi-person-badge', label: 'Assignment / Handler', segments: ['assignment'] },
    ],
  },
  {
    label: 'eSwathu Live Reports',
    items: [
      { icon: 'bi-bar-chart-steps', label: 'Bhu-Guarantee Progress', segments: ['core-reports', 'report21'] },
    ],
  },
  {
    label: 'Team Management',
    items: [
      { icon: 'bi-grid-1x2', label: 'Team Dashboard', segments: ['team', 'dashboard'] },
      { icon: 'bi-pencil-square', label: 'My Daily Activities', segments: ['team', 'my-activities'] },
      { icon: 'bi-list-check', label: 'All Team Activities', segments: ['team', 'all-activities'] },
      { icon: 'bi-calendar3', label: 'Activity Calendar', segments: ['team', 'calendar'] },
      { icon: 'bi-file-earmark-bar-graph', label: 'Activity Reports', segments: ['team', 'reports'] },
      { icon: 'bi-people', label: 'Team Members', segments: ['team', 'members'], adminOnly: true },
      { icon: 'bi-tags', label: 'Activity Categories', segments: ['team', 'categories'], adminOnly: true },
      { icon: 'bi-gear', label: 'Activity Settings', segments: ['team', 'settings'], adminOnly: true },
    ],
  },
  {
    label: 'Data',
    items: [
      { icon: 'bi-cloud-upload', label: 'Import Latest Data', segments: ['import'], adminOnly: true },
      { icon: 'bi-shield-exclamation', label: 'Data Quality', segments: ['quality'], badgeKey: 'quality' },
      { icon: 'bi-table', label: 'Raw Records', segments: ['raw'] },
      { icon: 'bi-database-gear', label: 'Master Data / Settings', segments: ['master-data'], adminOnly: true },
    ],
  },
];

export function renderSidebar() {
  const sidebar = document.getElementById('sidebar');
  const state = getState();

  const activeTop = state.route.segments[0] || 'dashboard';
  const isAdmin = !state.session || state.session.role === 'SUPER_ADMIN';

  const sectionsHtml = NAV_SECTIONS.map((section) => {
    const visibleItems = section.items.filter((item) => !item.adminOnly || isAdmin);
    if (!visibleItems.length) return '';
    return `
    <div class="sidebar-section-label">${section.label}</div>
    ${visibleItems.map((item) => {
      const isActive = item.segments[0] === activeTop && (item.segments.length === 1 || item.segments[1] === state.route.segments[1]);
      const badge = item.badgeKey === 'quality' && state.dataQuality?.hasProblems
        ? `<span class="badge-count warn">${state.dataQuality.issues.reduce((s, i) => s + i.affectedCount, 0)}</span>`
        : '';
      return `
        <div class="sidebar-link ${isActive ? 'active' : ''}" data-nav="${buildHash(item.segments)}" role="link" tabindex="0">
          <i class="bi ${item.icon}"></i>
          <span>${item.label}</span>
          ${badge}
        </div>
      `;
    }).join('')}
  `;
  }).join('');

  sidebar.innerHTML = `
    <div class="sidebar-brand">
      <div class="sidebar-brand-mark"><i class="bi bi-activity"></i></div>
      <div class="sidebar-brand-text">
        <div class="brand-title">eSwathu</div>
        <div class="brand-subtitle">Issue Tracking Reporter</div>
      </div>
      <button class="sidebar-close-btn" aria-label="Close menu" id="sidebar-close-btn"><i class="bi bi-x-lg"></i></button>
    </div>
    <nav class="sidebar-nav">${sectionsHtml}</nav>
    <div class="sidebar-footer">
      ${state.session ? `<div class="sidebar-user"><i class="bi bi-person-circle"></i> ${state.session.username} <span class="sidebar-user-role">${
        state.session.role === 'SUPER_ADMIN' ? 'Super Admin'
        : state.session.role === 'DISTRICT' ? 'District · ' + state.session.district
        : 'Division · ' + state.session.division
      }</span></div>` : ''}
      eSwathu Command Center v1.0<br>Client-side analytics
    </div>
  `;

  sidebar.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      window.location.hash = el.dataset.nav;
      setState({ sidebarOpen: false });
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.click(); });
  });

  document.getElementById('sidebar-close-btn')?.addEventListener('click', () => setState({ sidebarOpen: false }));

  sidebar.classList.toggle('open', state.sidebarOpen);
  const backdrop = document.getElementById('sidebar-drawer-backdrop');
  backdrop.hidden = !state.sidebarOpen;
  backdrop.onclick = () => setState({ sidebarOpen: false });
}
