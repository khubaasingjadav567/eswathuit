// ==========================================================================
// Aging — spec section 17. Only OPEN/ACTIVE tickets get an aging bucket;
// closed/resolved tickets are excluded from open-aging analysis (their Age
// in Days is still computed informationally as Raised -> Closed/Updated,
// but they carry no Aging Group).
// ==========================================================================

import { daysBetween } from '../utils.js?v=20260917a';

export const AGING_GROUPS = ['0–7 Days', '8–15 Days', '16–30 Days', '31–60 Days', '61–90 Days', '90+ Days'];

export function agingGroupForDays(days) {
  if (days === null || days === undefined || isNaN(days)) return null;
  if (days <= 7) return AGING_GROUPS[0];
  if (days <= 15) return AGING_GROUPS[1];
  if (days <= 30) return AGING_GROUPS[2];
  if (days <= 60) return AGING_GROUPS[3];
  if (days <= 90) return AGING_GROUPS[4];
  return AGING_GROUPS[5];
}

/**
 * @param {Date|null} raisedDate
 * @param {string} statusGroup 'Open / Active' | 'Closed / Resolved'
 * @param {Date} referenceDate "current application date" (today)
 * @param {Date|null} closedDate optional — used for informational age-to-close on closed tickets
 */
export function computeAging(raisedDate, statusGroup, referenceDate, closedDate) {
  if (!raisedDate) {
    return { ageDays: null, agingGroup: null };
  }

  if (statusGroup === 'Closed / Resolved') {
    const endDate = closedDate || referenceDate;
    const ageDays = daysBetween(raisedDate, endDate);
    return { ageDays, agingGroup: null }; // closed tickets excluded from aging-group analysis
  }

  const ageDays = daysBetween(raisedDate, referenceDate);
  return { ageDays, agingGroup: agingGroupForDays(ageDays) };
}
