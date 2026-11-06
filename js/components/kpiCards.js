// ==========================================================================
// Clickable KPI cards + secondary KPI row.
// ==========================================================================

import { navigate, formatDate } from '../utils.js?v=20260917a';

const MAIN_CARDS = [
  { key: 'total', label: 'Total Issues', icon: 'bi-collection', cls: 'kpi-total', dest: ['issues', 'all'] },
  { key: 'technical', label: 'Technical', icon: 'bi-tools', cls: 'kpi-technical', dest: ['issues', 'technical'] },
  { key: 'administrative', label: 'Administrative', icon: 'bi-file-earmark-text', cls: 'kpi-admin', dest: ['issues', 'administrative'] },
  { key: 'open', label: 'Open / Active', icon: 'bi-exclamation-circle', cls: 'kpi-open', dest: ['issues', 'open'] },
  { key: 'closed', label: 'Closed / Resolved', icon: 'bi-check-circle', cls: 'kpi-closed', dest: ['issues', 'closed'] },
  { key: 'repeated', label: 'Repeated Issues', icon: 'bi-arrow-repeat', cls: 'kpi-repeated', dest: ['repeated'] },
];

export function renderKpiCards(container, kpis) {
  container.innerHTML = `
    <div class="kpi-grid">
      ${MAIN_CARDS.map((c) => `
        <button class="kpi-card ${c.cls}" data-kpi-nav="${c.key}" aria-label="${c.label}: ${kpis[c.key]}">
          <div class="kpi-icon"><i class="bi ${c.icon}"></i></div>
          <div>
            <div class="kpi-value">${kpis[c.key].toLocaleString()}</div>
            <div class="kpi-label">${c.label}</div>
          </div>
        </button>
      `).join('')}
    </div>
  `;

  container.querySelectorAll('[data-kpi-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const card = MAIN_CARDS.find((c) => c.key === el.dataset.kpiNav);
      navigate(card.dest);
    });
  });
}

const SECONDARY_ITEMS = [
  { key: 'closurePct', label: 'Closure %', icon: 'bi-graph-up-arrow', cls: 'sk-green', value: (k) => `${k.closurePct}%` },
  { key: 'openPct', label: 'Open %', icon: 'bi-hourglass-split', cls: 'sk-red', value: (k) => `${k.openPct}%` },
  { key: 'avgOpenAge', label: 'Average Open Age', icon: 'bi-calendar3', cls: 'sk-amber', value: (k) => `${k.avgOpenAge} days` },
  { key: 'oldestOpenIssue', label: 'Oldest Open Issue', icon: 'bi-exclamation-diamond', cls: 'sk-purple', value: (k) => k.oldestOpenIssue ? `${k.oldestOpenIssue.ageDays}d — #${k.oldestOpenIssue.ticketId}` : '—' },
  { key: 'repeatedPct', label: 'Repeated %', icon: 'bi-arrow-repeat', cls: 'sk-teal', value: (k) => `${k.repeatedPct}%` },
];

export function renderSecondaryKpis(container, kpis) {
  container.innerHTML = `
    <div class="secondary-kpi-grid">
      ${SECONDARY_ITEMS.map((i) => `
        <div class="secondary-kpi ${i.cls}">
          <div class="sk-icon"><i class="bi ${i.icon}"></i></div>
          <div class="sk-text">
            <div class="sk-value">${i.value(kpis)}</div>
            <div class="sk-label">${i.label}</div>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}
