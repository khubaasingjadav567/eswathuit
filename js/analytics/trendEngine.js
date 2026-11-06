// ==========================================================================
// Monthly trend calculations. Only uses date ranges actually present in the
// dataset — never fabricates historical periods.
// ==========================================================================

import { monthLabel } from '../utils.js?v=20260917a';

export function monthlyTrend(tickets) {
  const raisedByMonth = new Map();
  const closedByMonth = new Map();

  for (const t of tickets) {
    if (t.raisedMonthKey) {
      raisedByMonth.set(t.raisedMonthKey, (raisedByMonth.get(t.raisedMonthKey) || 0) + 1);
    }
    if (t.statusGroup === 'Closed / Resolved') {
      const key = t.closedDate ? `${t.closedDate.getFullYear()}-${String(t.closedDate.getMonth() + 1).padStart(2, '0')}` : t.raisedMonthKey;
      if (key) closedByMonth.set(key, (closedByMonth.get(key) || 0) + 1);
    }
  }

  const allKeys = new Set([...raisedByMonth.keys(), ...closedByMonth.keys()]);
  const sortedKeys = Array.from(allKeys).sort();

  return sortedKeys.map((key) => ({
    key,
    label: monthLabel(key),
    raised: raisedByMonth.get(key) || 0,
    closed: closedByMonth.get(key) || 0,
    netOpen: (raisedByMonth.get(key) || 0) - (closedByMonth.get(key) || 0),
  }));
}

export function technicalVsAdminTrend(tickets) {
  const byMonth = new Map();
  for (const t of tickets) {
    if (!t.raisedMonthKey) continue;
    if (!byMonth.has(t.raisedMonthKey)) byMonth.set(t.raisedMonthKey, { technical: 0, administrative: 0 });
    byMonth.get(t.raisedMonthKey)[t.issueType === 'Administrative' ? 'administrative' : 'technical']++;
  }
  return Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => ({ key, label: monthLabel(key), ...v }));
}

export function availableYears(tickets) {
  return Array.from(new Set(tickets.filter((t) => t.raisedYear).map((t) => t.raisedYear))).sort();
}

export function availableMonths(tickets) {
  return Array.from(new Set(tickets.filter((t) => t.raisedMonthKey).map((t) => t.raisedMonthKey)))
    .sort()
    .map((key) => ({ key, label: monthLabel(key) }));
}
