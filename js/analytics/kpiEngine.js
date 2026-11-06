// ==========================================================================
// Primary + secondary KPI calculations. Every value is derived on demand
// from the (filtered) ticket list — nothing here is ever hard-coded.
// ==========================================================================

import { pct } from '../utils.js?v=20260917a';

export function computeKpis(tickets) {
  const total = tickets.length;
  const technical = tickets.filter((t) => t.issueType === 'Technical').length;
  const administrative = tickets.filter((t) => t.issueType === 'Administrative').length;
  const open = tickets.filter((t) => t.statusGroup === 'Open / Active').length;
  const closed = tickets.filter((t) => t.statusGroup === 'Closed / Resolved').length;
  const repeated = tickets.filter((t) => t.repeatStatus === 'Repeated').length;

  const openTickets = tickets.filter((t) => t.statusGroup === 'Open / Active' && t.ageDays !== null);
  const avgOpenAge = openTickets.length
    ? Math.round(openTickets.reduce((s, t) => s + t.ageDays, 0) / openTickets.length)
    : 0;

  let oldestOpenIssue = null;
  for (const t of openTickets) {
    if (!oldestOpenIssue || t.ageDays > oldestOpenIssue.ageDays) oldestOpenIssue = t;
  }

  const criticalAging = tickets.filter((t) => t.statusGroup === 'Open / Active' && (t.agingGroup === '61–90 Days' || t.agingGroup === '90+ Days')).length;

  return {
    total, technical, administrative, open, closed, repeated,
    closurePct: pct(closed, total),
    openPct: pct(open, total),
    technicalPct: pct(technical, total),
    administrativePct: pct(administrative, total),
    repeatedPct: pct(repeated, total),
    avgOpenAge,
    oldestOpenIssue,
    criticalAging,
    dataQualityWarningCount: tickets.filter((t) => t.hasDataQualityIssue).length,
  };
}

export function highestBacklog(tickets, field) {
  const counts = new Map();
  for (const t of tickets) {
    if (t.statusGroup !== 'Open / Active') continue;
    const key = t[field];
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let top = null, topCount = 0;
  for (const [k, c] of counts.entries()) {
    if (c > topCount) { top = k; topCount = c; }
  }
  return { name: top, count: topCount };
}
