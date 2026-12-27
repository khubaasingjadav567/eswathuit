// ==========================================================================
// Global filter bar with dependent Division -> District -> Taluk -> GP
// hierarchy. Renders into any container; wires change handlers straight to
// central state so every view stays in sync.
// ==========================================================================

import { getState, setFilters, clearFilters, getFilteredDataset, hasActiveFilters } from '../state.js?v=20260917a';
import { availableYears, availableMonths } from '../analytics/trendEngine.js?v=20260917a';
import { escapeHtml } from '../utils.js?v=20260917a';

function distinctSorted(arr) {
  return Array.from(new Set(arr.filter(Boolean))).sort();
}

function optionsHtml(values, selected, allLabel) {
  return `<option value="">${allLabel}</option>` +
    values.map((v) => `<option value="${escapeHtml(v)}" ${v === selected ? 'selected' : ''}>${escapeHtml(v)}</option>`).join('');
}

// Collapse/expand state per collapsible filter bar instance, keyed by the
// caller-supplied `key` (e.g. the view name) so it persists across the
// app's full re-renders without needing central state for it.
const collapseState = new Map();

function activeFilterCount(f, divisionLocked, districtLocked) {
  return Object.entries(f).filter(([k, v]) => v && k !== 'search'
    && !(k === 'division' && divisionLocked)
    && !(k === 'district' && districtLocked)).length;
}

/**
 * @param {HTMLElement} container
 * @param {object} [opts]
 * @param {boolean} [opts.collapsible=false] show a hide/show toggle
 * @param {boolean} [opts.defaultExpanded=false] initial state when collapsible
 * @param {string} [opts.key='default'] identifies this collapsible instance
 */
export function renderFilterBar(container, opts = {}) {
  const { collapsible = false, defaultExpanded = false, key = 'default' } = opts;

  if (collapsible && !collapseState.has(key)) collapseState.set(key, defaultExpanded);
  const expanded = !collapsible || collapseState.get(key);

  const state = getState();
  const all = state.processedDataset;
  const f = state.filters;

  const divisionLocked = state.session && state.session.role === 'DIVISION' ? state.session.division : null;
  const districtLocked = state.session && state.session.role === 'DISTRICT' ? state.session.district : null;
  const divisions = divisionLocked ? [divisionLocked] : distinctSorted(all.map((t) => t.division));
  const districtsScope = f.division ? all.filter((t) => t.division === f.division) : all;
  const districts = districtLocked ? [districtLocked] : distinctSorted(districtsScope.map((t) => t.district));
  const talukScope = f.district ? districtsScope.filter((t) => t.district === f.district) : districtsScope;
  const taluks = distinctSorted(talukScope.map((t) => t.taluk));
  const gpScope = f.taluk ? talukScope.filter((t) => t.taluk === f.taluk) : talukScope;
  const gps = distinctSorted(gpScope.map((t) => t.gp));

  const issueTypes = distinctSorted(all.map((t) => t.issueType));
  const statuses = distinctSorted(all.map((t) => t.statusGroup));
  const resolutions = distinctSorted(all.map((t) => t.resolution));
  const assignees = distinctSorted(all.map((t) => t.assignedTo));
  const years = availableYears(all);
  const months = availableMonths(all);

  const filteredCount = getFilteredDataset().length;

  const fields = [
    ['division', 'Division', divisions],
    ['district', 'District', districts],
    ['taluk', 'Taluk', taluks],
    ['gp', 'Gram Panchayat', gps],
    ['issueType', 'Issue Type', issueTypes],
    ['statusGroup', 'Status', statuses],
    ['resolution', 'Resolution', resolutions],
    ['assignedTo', 'Assigned To', assignees],
  ];

  const activeCount = activeFilterCount(f, divisionLocked, districtLocked);

  container.innerHTML = `
    <div class="filter-bar">
      ${collapsible ? `
        <button class="filter-bar-toggle" id="filter-bar-toggle" type="button" aria-expanded="${expanded}">
          <i class="bi bi-funnel"></i>
          <span>Filters</span>
          ${activeCount ? `<span class="badge-count-inline">${activeCount} active</span>` : ''}
          <span class="filtered-count-pill" style="margin-left:auto;"><i class="bi bi-list-check"></i> ${filteredCount} of ${all.length} records</span>
          <i class="bi bi-chevron-${expanded ? 'up' : 'down'}"></i>
        </button>
      ` : ''}
      <div class="filter-bar-body" ${collapsible && !expanded ? 'hidden' : ''}>
        <div class="filter-bar-grid">
          ${fields.map(([key, label, values]) => {
            const isLockedDivision = key === 'division' && divisionLocked;
            const isLockedDistrict = key === 'district' && districtLocked;
            const isLocked = isLockedDivision || isLockedDistrict;
            const lockedValue = isLockedDivision ? divisionLocked : districtLocked;
            const lockTitle = isLockedDivision ? 'Locked to your assigned division' : 'Locked to your assigned district';
            return `
            <div class="filter-field">
              <label for="flt-${key}">${label}${isLocked ? ` <i class="bi bi-lock-fill" style="font-size:10px;" title="${lockTitle}"></i>` : ''}</label>
              <select id="flt-${key}" data-filter-key="${key}" ${isLocked ? 'disabled' : ''}>${
                isLocked
                  ? `<option value="${escapeHtml(lockedValue)}" selected>${escapeHtml(lockedValue)}</option>`
                  : optionsHtml(values, f[key], `All ${label}`)
              }</select>
            </div>
          `;
          }).join('')}
          <div class="filter-field">
            <label for="flt-year">Year</label>
            <select id="flt-year" data-filter-key="year">${optionsHtml(years, f.year, 'All Years')}</select>
          </div>
          <div class="filter-field">
            <label for="flt-month">Month</label>
            <select id="flt-month" data-filter-key="month">
              <option value="">All Months</option>
              ${months.map((m) => `<option value="${m.key}" ${m.key === f.month ? 'selected' : ''}>${m.label}</option>`).join('')}
            </select>
          </div>
          <div class="filter-field">
            <label for="flt-from">From Date</label>
            <input type="date" id="flt-from" data-filter-key="fromDate" value="${f.fromDate}">
          </div>
          <div class="filter-field">
            <label for="flt-to">To Date</label>
            <input type="date" id="flt-to" data-filter-key="toDate" value="${f.toDate}">
          </div>
        </div>
        <div class="filter-bar-actions">
          <div class="filter-chips">${renderChips(f, divisionLocked, districtLocked)}</div>
          ${!collapsible ? `<span class="filtered-count-pill"><i class="bi bi-funnel"></i> ${filteredCount} of ${all.length} records</span>` : ''}
          <button class="btn-clear-filters" id="btn-clear-filters"><i class="bi bi-x-circle"></i> Clear Filters</button>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#filter-bar-toggle')?.addEventListener('click', () => {
    collapseState.set(key, !collapseState.get(key));
    renderFilterBar(container, opts);
  });

  container.querySelectorAll('[data-filter-key]').forEach((el) => {
    el.addEventListener('change', () => {
      const fKey = el.dataset.filterKey;
      const state = getState();
      const isIssuesRoute = state.route?.segments?.[0] === 'issues';

      if (isIssuesRoute && fKey === 'statusGroup') {
        if (el.value === 'Open / Active') {
          window.location.hash = '#/issues/open';
          return;
        } else if (el.value === 'Closed / Resolved') {
          window.location.hash = '#/issues/closed';
          return;
        } else if (el.value === '') {
          window.location.hash = '#/issues/all';
          return;
        }
      }

      if (isIssuesRoute && fKey === 'issueType') {
        if (el.value === 'Technical') {
          window.location.hash = '#/issues/technical';
          return;
        } else if (el.value === 'Administrative') {
          window.location.hash = '#/issues/administrative';
          return;
        } else if (el.value === '') {
          window.location.hash = '#/issues/all';
          return;
        }
      }

      const patch = { [fKey]: el.value };
      // Dependent hierarchy: changing a higher level resets lower levels.
      if (fKey === 'division') Object.assign(patch, { district: '', taluk: '', gp: '' });
      if (fKey === 'district') Object.assign(patch, { taluk: '', gp: '' });
      if (fKey === 'taluk') Object.assign(patch, { gp: '' });
      setFilters(patch);
    });
  });

  container.querySelector('#btn-clear-filters')?.addEventListener('click', () => clearFilters());

  container.querySelectorAll('[data-chip-remove]').forEach((el) => {
    el.addEventListener('click', () => {
      const chipKey = el.dataset.chipRemove;
      const state = getState();
      if (state.route?.segments?.[0] === 'issues') {
        if (chipKey === 'statusGroup' || chipKey === 'issueType') {
          window.location.hash = '#/issues/all';
          return;
        }
      }
      setFilters({ [chipKey]: '' });
    });
  });
}

function renderChips(f, divisionLocked, districtLocked) {
  const labels = {
    division: 'Division', district: 'District', taluk: 'Taluk', gp: 'GP',
    issueType: 'Type', statusGroup: 'Status', resolution: 'Resolution', assignedTo: 'Assigned',
    fromDate: 'From', toDate: 'To', month: 'Month', year: 'Year',
  };
  return Object.entries(f)
    .filter(([k, v]) => v && k !== 'search'
      && !(k === 'division' && divisionLocked)
      && !(k === 'district' && districtLocked))
    .map(([k, v]) => `
      <span class="filter-chip">${labels[k] || k}: ${escapeHtml(v)}
        <button data-chip-remove="${k}" aria-label="Remove filter"><i class="bi bi-x"></i></button>
      </span>
    `).join('');
}

export { hasActiveFilters };
