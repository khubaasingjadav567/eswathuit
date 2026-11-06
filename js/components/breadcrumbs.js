// ==========================================================================
// Shared breadcrumb trail renderer for drill-down pages.
// items: [{ label, segments? }] — omit segments on the final (current) item.
// ==========================================================================

import { buildHash, escapeHtml } from '../utils.js?v=20260917a';

export function breadcrumbsHtml(items) {
  return `
    <nav class="breadcrumbs" aria-label="Breadcrumb">
      <a data-nav="${buildHash(['dashboard'])}">Dashboard</a>
      ${items.map((item) => `
        <span class="sep">/</span>
        ${item.segments
          ? `<a data-nav="${buildHash(item.segments, item.query || {})}">${escapeHtml(item.label)}</a>`
          : `<span class="current">${escapeHtml(item.label)}</span>`}
      `).join('')}
    </nav>
  `;
}

export function wireBreadcrumbs(container) {
  container.querySelectorAll('.breadcrumbs [data-nav]').forEach((el) => {
    el.addEventListener('click', () => { window.location.hash = el.dataset.nav; });
  });
}
