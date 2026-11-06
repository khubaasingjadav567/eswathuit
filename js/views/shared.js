// ==========================================================================
// Small shared HTML fragments reused across views (empty states, etc.)
// ==========================================================================

import { escapeHtml } from '../utils.js?v=20260917a';

export function emptyStateBlock(title, message, iconClass = 'bi-inbox') {
  return `
    <div class="section-card">
      <div class="empty-state">
        <i class="bi ${iconClass}"></i>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(message)}</p>
      </div>
    </div>
  `;
}

const STAT_MINI_COLORS = ['blue', 'orange', 'red', 'green', 'purple', 'amber', 'teal'];

/** @param {number|null} [colorIndex] cycles through a fixed accent palette so
 *  a row of stat-mini cards reads as distinct tiles rather than blending
 *  into the page background — omit for the old neutral look. */
export function statMini(label, value, colorIndex = null) {
  const cls = colorIndex === null ? '' : ` sm-${STAT_MINI_COLORS[colorIndex % STAT_MINI_COLORS.length]}`;
  return `<div class="stat-mini${cls}"><div class="sm-value">${value}</div><div class="sm-label">${escapeHtml(label)}</div></div>`;
}
