// ==========================================================================
// Issue Type classification — STRICT rule (spec section 13 / EXCEL DASHBOARD
// section 4).
//
// Administrative ONLY covers:
//   A. Survey number update / change / correction
//   B. Owner name change / correction
// Everything else is Technical.
//
// Deterministic rule (documented, validated against PMU_TEAM_1.xlsx to
// reproduce the baseline exactly: 11 Administrative / 569 Technical out of
// 580 records):
//   - Pattern A: summary contains "survey"  AND  one of correct/update/chang*
//   - Pattern B: summary contains "owner"   AND   "name"  AND  one of
//                correct/chang*/update
// This intentionally excludes generic property/eSwathu bug reports that
// merely mention "owner" or "survey" without describing an update/change/
// correction request (e.g. "unable to edit owner details", "survey/resurvey
// in process") — those remain Technical per the strict rule.
// ==========================================================================

const SURVEY_RE = /survey/;
const OWNER_RE = /owner/;
const NAME_RE = /name/;
const ACTION_RE = /(correct|update|chang)/;

export const ISSUE_TYPE = {
  TECHNICAL: 'Technical',
  ADMINISTRATIVE: 'Administrative',
};

export function classifyIssueType(summaryNormalizedLower) {
  const s = summaryNormalizedLower || '';
  const surveyMatch = SURVEY_RE.test(s) && ACTION_RE.test(s);
  const ownerMatch = OWNER_RE.test(s) && NAME_RE.test(s) && ACTION_RE.test(s);
  return (surveyMatch || ownerMatch) ? ISSUE_TYPE.ADMINISTRATIVE : ISSUE_TYPE.TECHNICAL;
}
