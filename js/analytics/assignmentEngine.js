// ==========================================================================
// Handler / assignee workload rollups.
// ==========================================================================

import { pct } from '../utils.js?v=20260917a';

// 4-digit district code to canonical District Name mapping for DPMU accounts
const DPMU_CODE_TO_DISTRICT = {
  '1501': 'BAGALKOTE',
  '1502': 'BENGALURU',
  '1503': 'BENGALURU RURAL',
  '1504': 'BELAGAVI',
  '1505': 'BALLARI',
  '1506': 'BIDAR',
  '1507': 'VIJAYAPURA',
  '1508': 'CHAMARAJANAGARA',
  '1509': 'CHIKKAMAGALURU',
  '1510': 'CHITRADURGA',
  '1511': 'DAKSHINA KANNADA',
  '1512': 'DAVANAGERE',
  '1513': 'DHARWAR',
  '1514': 'GADAG',
  '1515': 'KALABURAGI',
  '1516': 'HASSAN',
  '1517': 'HAVERI',
  '1518': 'KODAGU',
  '1519': 'KOLAR',
  '1520': 'KOPPAL',
  '1521': 'MANDYA',
  '1522': 'MYSURU',
  '1523': 'RAICHUR',
  '1524': 'SHIVAMOGGA',
  '1525': 'TUMAKURU',
  '1526': 'UDUPI',
  '1527': 'UTTARA KANNADA',
  '1528': 'CHIKKABALLAPURA',
  '1529': 'BENGALURU SOUTH',
  '1530': 'YADGIR',
  '1531': 'VIJAYANAGAR',
};

// Statewide administrative accounts assigned tickets across all districts
const ALL_HANDLERS = new Set(['nicmanager', 'kprc_nodal_officer', 'eswathuadm']);

// Division mapping for PMU team accounts
const PMU_TEAM_DIVISIONS = {
  'pmu_team_1': 'KALABURAGI',
  'pmu_team_2': 'BELAGAVI',
  'pmu_team_3': 'BENGALURU',
  'pmu_team_4': 'BENGALURU',
  'pmu_team_5': 'BELAGAVI',
  'pmu_team_6': 'MYSURU',
  'pmu_team_7': 'KALABURAGI',
  'pmu_team_8': 'MYSURU',
};

const KNOWN_DIVISIONS = ['BELAGAVI', 'BENGALURU', 'KALABURAGI', 'MYSURU'];

/**
 * Resolves the District / Division Name column for a handler:
 * - "NICManager", "KPRC_Nodal_Officer", "eSwathuADM" -> "All"
 * - "dpmu_{code}" (or containing dpmu) -> District Name
 * - "PMU_TEAM_*" (or containing PMU team) -> Division Name
 * - Others / Unassigned -> ""
 */
export function resolveDistrictName(assignedTo, ts = []) {
  const norm = String(assignedTo || '').trim().toLowerCase();
  if (!norm || norm === 'unassigned') return '';

  // 1. Statewide administrative handlers
  if (ALL_HANDLERS.has(norm)) {
    return 'All';
  }

  // 2. DPMU accounts -> District Name
  if (norm.startsWith('dpmu') || norm.includes('dpmu')) {
    const m = norm.match(/dpmu[_\-\s]*0*(\d{4})/i);
    if (m && DPMU_CODE_TO_DISTRICT[m[1]]) {
      return DPMU_CODE_TO_DISTRICT[m[1]];
    }
    for (const [code, dist] of Object.entries(DPMU_CODE_TO_DISTRICT)) {
      if (norm.includes(dist.toLowerCase())) return dist;
    }
    const dist = ts.find((t) => t.district || t.districtDirect || t.raw?.['District Name'] || t.raw?.['District']);
    if (dist) return dist.district || dist.districtDirect || dist.raw?.['District Name'] || dist.raw?.['District'] || '';
    return '';
  }

  // 3. PMU Team accounts -> Division Name
  if (norm.includes('pmu_team') || norm.startsWith('pmu_') || norm === 'pmu') {
    if (PMU_TEAM_DIVISIONS[norm]) {
      return PMU_TEAM_DIVISIONS[norm];
    }
    for (const div of KNOWN_DIVISIONS) {
      if (norm.includes(div.toLowerCase())) return div;
    }
    const divCounts = {};
    for (const t of ts) {
      const d = t.division || t.divisionDirect || t.raw?.['Division'];
      if (d) divCounts[d] = (divCounts[d] || 0) + 1;
    }
    let best = '', max = 0;
    for (const [d, c] of Object.entries(divCounts)) {
      if (c > max) { max = c; best = d; }
    }
    if (best) return best;
    return '';
  }

  return '';
}

export function assignmentReport(tickets) {
  const groups = new Map();
  for (const t of tickets) {
    const key = t.assignedTo || 'Unassigned';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }

  return Array.from(groups.entries()).map(([assignedTo, ts]) => {
    const open = ts.filter((t) => t.statusGroup === 'Open / Active');
    const closed = ts.filter((t) => t.statusGroup === 'Closed / Resolved');
    const openWithAge = open.filter((t) => t.ageDays !== null);
    const avgOpenAge = openWithAge.length ? Math.round(openWithAge.reduce((s, t) => s + t.ageDays, 0) / openWithAge.length) : 0;
    return {
      assignedTo,
      districtName: resolveDistrictName(assignedTo, ts),
      total: ts.length,
      open: open.length,
      closed: closed.length,
      closurePct: pct(closed.length, ts.length),
      avgOpenAge,
    };
  }).sort((a, b) => b.total - a.total);
}

