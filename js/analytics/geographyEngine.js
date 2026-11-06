// ==========================================================================
// Geographic rollups for Division / District / Taluk / GP report levels and
// drill-down pages.
// ==========================================================================

import { pct } from '../utils.js?v=20260917a';
import { computeKpis } from './kpiEngine.js?v=20260917a';

function rollupBy(tickets, keyFn) {
  const groups = new Map();
  for (const t of tickets) {
    const key = keyFn(t);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  return groups;
}

function summarizeGroup(name, groupTickets, extra = {}) {
  const kpis = computeKpis(groupTickets);
  return {
    name,
    ...extra,
    total: kpis.total,
    technical: kpis.technical,
    administrative: kpis.administrative,
    open: kpis.open,
    closed: kpis.closed,
    closurePct: kpis.closurePct,
    repeated: kpis.repeated,
    avgOpenAge: kpis.avgOpenAge,
    oldestOpenIssue: kpis.oldestOpenIssue,
    criticalAging: kpis.criticalAging,
  };
}

export function divisionReport(tickets) {
  const groups = rollupBy(tickets, (t) => t.division);
  return Array.from(groups.entries())
    .map(([division, ts]) => summarizeGroup(division, ts))
    .sort((a, b) => b.total - a.total);
}

export function districtReport(tickets, divisionFilter = null) {
  const scoped = divisionFilter ? tickets.filter((t) => t.division === divisionFilter) : tickets;
  const groups = rollupBy(scoped, (t) => t.district);
  return Array.from(groups.entries())
    .map(([district, ts]) => summarizeGroup(district, ts, { division: ts[0]?.division }))
    .sort((a, b) => b.total - a.total);
}

export function talukReport(tickets, districtFilter = null) {
  const scoped = districtFilter ? tickets.filter((t) => t.district === districtFilter) : tickets;
  const groups = rollupBy(scoped, (t) => t.taluk);
  return Array.from(groups.entries())
    .map(([taluk, ts]) => summarizeGroup(taluk, ts, { division: ts[0]?.division, district: ts[0]?.district }))
    .sort((a, b) => b.total - a.total);
}

export function gpReport(tickets, talukFilter = null) {
  const scoped = talukFilter ? tickets.filter((t) => t.taluk === talukFilter) : tickets;
  const groups = rollupBy(scoped, (t) => t.gp);
  return Array.from(groups.entries())
    .map(([gp, ts]) => summarizeGroup(gp, ts, {
      division: ts[0]?.division, district: ts[0]?.district, taluk: ts[0]?.taluk, gpCode: ts[0]?.gpCode,
    }))
    .sort((a, b) => b.total - a.total);
}

export function topGpByVolume(tickets, limit = 10) {
  return gpReport(tickets).slice(0, limit);
}

export function withTotalsRow(rows, labelField = 'name') {
  if (!rows.length) return rows;
  const totals = rows.reduce((acc, r) => {
    acc.total += r.total; acc.technical += r.technical; acc.administrative += r.administrative;
    acc.open += r.open; acc.closed += r.closed; acc.repeated += r.repeated;
    return acc;
  }, { total: 0, technical: 0, administrative: 0, open: 0, closed: 0, repeated: 0 });
  return [...rows, {
    [labelField]: 'TOTAL', isTotalRow: true,
    total: totals.total, technical: totals.technical, administrative: totals.administrative,
    open: totals.open, closed: totals.closed, closurePct: pct(totals.closed, totals.total),
    repeated: totals.repeated, avgOpenAge: null, oldestOpenIssue: null,
  }];
}
