// ==========================================================================
// Chart.js wrapper: keeps a registry of live chart instances keyed by
// canvas id so re-renders destroy the previous instance first (avoids
// memory leaks / "canvas already in use" errors on repeated renders).
// ==========================================================================

const registry = new Map();

const PALETTE = ['#2f6feb', '#e8730b', '#16a34a', '#7c3aed', '#dc3545', '#0d9488', '#d97706', '#64748b', '#0ea5e9', '#a855f7'];

export function paletteColor(i) {
  return PALETTE[i % PALETTE.length];
}

export function destroyChart(canvasId) {
  const existing = registry.get(canvasId);
  if (existing) { existing.destroy(); registry.delete(canvasId); }
}

export function destroyAllCharts() {
  for (const chart of registry.values()) chart.destroy();
  registry.clear();
}

/**
 * @param {string} canvasId
 * @param {object} config Chart.js config
 * @param {function} [onElementClick] (index, label) => void
 */
export function renderChart(canvasId, config, onElementClick = null) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  destroyChart(canvasId);

  const finalConfig = {
    ...config,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: true, labels: { boxWidth: 10, font: { size: 11 } }, ...(config.options?.plugins?.legend || {}) },
        tooltip: { ...(config.options?.plugins?.tooltip || {}) },
        ...(config.options?.plugins || {}),
      },
      ...(config.options || {}),
      onClick: onElementClick ? (evt, elements) => {
        if (!elements.length) return;
        const idx = elements[0].index;
        const label = config.data.labels[idx];
        onElementClick(idx, label);
      } : undefined,
    },
  };

  const chart = new Chart(canvas.getContext('2d'), finalConfig);
  registry.set(canvasId, chart);
  return chart;
}

export function barConfig(labels, datasets, extra = {}) {
  return {
    type: 'bar',
    data: { labels, datasets },
    options: {
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      ...extra,
    },
  };
}

export function horizontalBarConfig(labels, datasets, extra = {}) {
  return {
    type: 'bar',
    data: { labels, datasets },
    options: {
      indexAxis: 'y',
      scales: { x: { beginAtZero: true, ticks: { precision: 0 } } },
      ...extra,
    },
  };
}

export function pieConfig(labels, data, colors, extra = {}) {
  return {
    type: 'pie',
    data: { labels, datasets: [{ data, backgroundColor: colors }] },
    options: { ...extra },
  };
}

export function doughnutConfig(labels, data, colors, extra = {}) {
  return {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors }] },
    options: { cutout: '62%', ...extra },
  };
}

export function lineConfig(labels, datasets, extra = {}) {
  return {
    type: 'line',
    data: { labels, datasets: datasets.map((d) => ({ tension: 0.35, fill: false, ...d })) },
    options: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }, ...extra },
  };
}
