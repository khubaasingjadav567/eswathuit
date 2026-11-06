// ==========================================================================
// Trends page — spec section 36. Uses only the date range present in data.
// ==========================================================================

import { getFilteredDataset, hasDataset } from '../state.js?v=20260917a';
import { monthlyTrend, technicalVsAdminTrend } from '../analytics/trendEngine.js?v=20260917a';
import { renderFilterBar } from '../components/filters.js?v=20260917a';
import { renderChart, lineConfig, barConfig, paletteColor } from '../components/charts.js?v=20260917a';
import { emptyStateBlock } from './shared.js?v=20260917a';

export function renderTrendsView(root) {
  if (!hasDataset()) {
    root.innerHTML = `<div class="view-heading"><div><h1>Trends</h1></div></div>` + emptyStateBlock('No issue data loaded', 'Upload the latest Excel/CSV file to begin.');
    return;
  }

  const tickets = getFilteredDataset();
  const trend = monthlyTrend(tickets);
  const techAdmin = technicalVsAdminTrend(tickets);

  root.innerHTML = `
    <div class="view-heading"><div><h1>Trends</h1><p class="view-subtitle">Monthly patterns across the date range present in the current dataset.</p></div></div>
    <div id="filter-bar-slot"></div>
    ${trend.length === 0 ? emptyStateBlock('Not enough date data', 'No raised/closed dates are available to build a trend in the current view.') : `
      <div class="chart-card" style="margin-bottom:18px;">
        <h2>Monthly Issue Trend — Raised vs Closed vs Net Open</h2>
        <div class="chart-canvas-wrap" style="height:280px;"><canvas id="chart-trend-main"></canvas></div>
      </div>
      <div class="charts-grid">
        <div class="chart-card"><h2>Monthly Open Trend (Raised)</h2><div class="chart-canvas-wrap"><canvas id="chart-trend-open"></canvas></div></div>
        <div class="chart-card"><h2>Monthly Closure Trend</h2><div class="chart-canvas-wrap"><canvas id="chart-trend-closed"></canvas></div></div>
        <div class="chart-card" style="grid-column: span 2;"><h2>Technical vs Administrative — Monthly</h2><div class="chart-canvas-wrap"><canvas id="chart-trend-techadmin"></canvas></div></div>
      </div>
    `}
  `;

  renderFilterBar(document.getElementById('filter-bar-slot'), { collapsible: true, defaultExpanded: false, key: 'trends' });

  if (!trend.length) return;

  renderChart('chart-trend-main', lineConfig(
    trend.map((r) => r.label),
    [
      { label: 'Raised', data: trend.map((r) => r.raised), borderColor: paletteColor(0), backgroundColor: paletteColor(0) },
      { label: 'Closed', data: trend.map((r) => r.closed), borderColor: paletteColor(2), backgroundColor: paletteColor(2) },
      { label: 'Net Open', data: trend.map((r) => r.netOpen), borderColor: paletteColor(4), backgroundColor: paletteColor(4), borderDash: [5, 3] },
    ]
  ));

  renderChart('chart-trend-open', barConfig(trend.map((r) => r.label), [{ label: 'Raised', data: trend.map((r) => r.raised), backgroundColor: paletteColor(0) }]));
  renderChart('chart-trend-closed', barConfig(trend.map((r) => r.label), [{ label: 'Closed', data: trend.map((r) => r.closed), backgroundColor: paletteColor(2) }]));

  renderChart('chart-trend-techadmin', barConfig(
    techAdmin.map((r) => r.label),
    [
      { label: 'Technical', data: techAdmin.map((r) => r.technical), backgroundColor: paletteColor(0) },
      { label: 'Administrative', data: techAdmin.map((r) => r.administrative), backgroundColor: paletteColor(1) },
    ]
  ));
}
