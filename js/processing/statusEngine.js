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

export function classifyStatusGroup(originalStatus, resolution = '') {
  const s = String(originalStatus ?? '').trim();
  const r = String(resolution ?? '').trim();
  if (!s) return STATUS_GROUP.OPEN; // unknown/blank status treated as open (flagged separately in Data Quality)
  // Tickets marked Status = Resolved with Resolution = open remain active/unresolved in MantisBT.
  if (/^resolved$/i.test(s) && /^open$/i.test(r)) {
    return STATUS_GROUP.OPEN;
  }
  return CLOSED_RE.test(s) ? STATUS_GROUP.CLOSED : STATUS_GROUP.OPEN;
}
