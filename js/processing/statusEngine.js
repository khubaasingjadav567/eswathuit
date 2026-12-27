// ==========================================================================
// Status normalization — preserves Original Status untouched and derives a
// management-facing Status Group.
//
// Rule (documented, validated against PMU_TEAM_1.xlsx to reproduce the
// baseline exactly: 147 Closed/Resolved / 433 Open-Active out of 580):
//   - Any status text matching /resolved|closed/i  -> Closed / Resolved
//   - Everything else (With Handler, Returned to GP, Forwarded to SPMU,
//     Open, Active, Pending, In Progress, ...) -> Open / Active
// ==========================================================================

export const STATUS_GROUP = {
  OPEN: 'Open / Active',
  CLOSED: 'Closed / Resolved',
};

const CLOSED_RE = /(resolved|closed)/i;

export function classifyStatusGroup(originalStatus) {
  const s = String(originalStatus ?? '').trim();
  if (!s) return STATUS_GROUP.OPEN; // unknown/blank status treated as open (flagged separately in Data Quality)
  return CLOSED_RE.test(s) ? STATUS_GROUP.CLOSED : STATUS_GROUP.OPEN;
}
