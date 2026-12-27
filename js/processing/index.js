// ==========================================================================
// Processing orchestrator: raw rows -> processed ticket objects + data
// quality summary. This is the ONLY place that assembles a ticket object;
// all views and analytics consume its output so business logic is never
// duplicated between pages.
// ==========================================================================

import { cleanRow } from './cleaner.js?v=20260917a';
import { classifyIssueType } from './classifier.js?v=20260917a';
import { classifyStatusGroup } from './statusEngine.js?v=20261227e';
import { mapDivisionFromCategory } from './divisionMapper.js?v=20260917a';
import { mapGpFromLoginId, mapGpFromDirectCode } from './gpMapper.js?v=20260917a';
import { computeAging } from './agingEngine.js?v=20260917a';
import { detectRepeats, detectNearDuplicates } from './repeatEngine.js?v=20260917a';
import { normalizeSummary } from '../utils.js?v=20261227d';

/**
 * @param {object[]} rawRows source rows exactly as parsed from the file
 * @param {object} columnMap detected column map
 * @param {object} masterData { gpByCode, categoryToDivision, villageByCode }
 * @param {Date} referenceDate "current application date" used for aging
 * @returns {{ processedDataset: object[], dataQuality: object }}
 */
export function processDataset(rawRows, columnMap, masterData, referenceDate = new Date()) {
  const { gpByCode, categoryToDivision, villageByCode } = masterData;

  const seenTicketIds = new Map(); // ticketId -> count, for duplicate detection
  const stage1 = [];

  for (let i = 0; i < rawRows.length; i++) {
    const raw = rawRows[i];
    const cleaned = cleanRow(raw, columnMap);
    const rowIndex = i;

    const ticketId = cleaned.ticketId || `ROW-${rowIndex + 1}`;
    seenTicketIds.set(ticketId, (seenTicketIds.get(ticketId) || 0) + 1);

    // --- Classification ---
    const issueType = classifyIssueType(cleaned.summary.toLowerCase());

    // --- Status ---
    const statusGroup = classifyStatusGroup(cleaned.status, cleaned.resolution);

    // --- Geography: Division/District (Category-based, unless the source
    // sends a direct override below) ---
    let geo = mapDivisionFromCategory(cleaned.category, categoryToDivision);
    let gpInfo;

    if (cleaned.gpDirect || cleaned.gpCodeDirect) {
      // Explicit geography columns supplied by the source — use directly.
      gpInfo = cleaned.gpCodeDirect
        ? mapGpFromDirectCode(cleaned.gpCodeDirect, gpByCode)
        : { gpCode: null, gpMappingStatus: 'Mapped', gp: cleaned.gpDirect, taluk: cleaned.talukDirect, districtFromGp: cleaned.districtDirect };
    } else {
      gpInfo = mapGpFromLoginId(cleaned.loginId, gpByCode, villageByCode);
    }

    // FIXED 2026-09-16: this divisionDirect override used to live INSIDE
    // the `if (cleaned.gpDirect || cleaned.gpCodeDirect)` branch above, so
    // it only ever applied when a GP was ALSO resolved. A ticket where the
    // live connector resolved Division/District just fine but could not
    // resolve a GP (no citizen LoginID at all — e.g. tickets raised through
    // the administrative/eSwathuADM flow) fell into the `else` branch
    // above and its already-correct divisionDirect was silently discarded,
    // falling back to re-deriving Division from the raw Category text
    // instead — which is exactly the "some tickets not matching Division"
    // symptom. Whether divisionDirect should be trusted depends only on
    // whether the source sent it, not on whether a GP was also resolved,
    // so it's now checked unconditionally.
    if (cleaned.divisionDirect) {
      geo = { district: cleaned.districtDirect || geo.district, division: cleaned.divisionDirect, divisionMappingStatus: 'Mapped' };
    }

    // --- Summary normalization for repeat detection ---
    const summaryNormalized = normalizeSummary(cleaned.summary);
    const isNonLatinSummary = Boolean(cleaned.summary) && summaryNormalized === '' ;

    // --- Aging (computed after we know statusGroup) ---
    const { ageDays, agingGroup } = computeAging(cleaned.raisedDate, statusGroup, referenceDate, cleaned.updatedDate);

    const ticket = {
      ticketId,
      summary: cleaned.summary,
      description: cleaned.description,
      // Additive, live-sync-only field slots (same pattern as `description`
      // above). `attachedFiles` is currently plain filename TEXT scraped
      // from the ticket page — no URL/binary was ever captured, so this
      // will show names, not viewable/clickable files (see ticketDrawer.js).
      attachedFiles: cleaned.attachedFiles,
      issueHistory: cleaned.issueHistory,
      summaryNormalized,
      issueType,
      originalStatus: cleaned.status,
      statusGroup,
      resolution: cleaned.resolution,
      assignedTo: cleaned.assignedTo,
      raisedDate: cleaned.raisedDate,
      raisedYear: cleaned.raisedDate ? cleaned.raisedDate.getFullYear() : null,
      raisedMonthKey: cleaned.raisedDate ? `${cleaned.raisedDate.getFullYear()}-${String(cleaned.raisedDate.getMonth() + 1).padStart(2, '0')}` : null,
      closedDate: statusGroup === 'Closed / Resolved' ? cleaned.updatedDate : null,
      ageDays,
      agingGroup,
      loginId: cleaned.loginId,
      propertyId: cleaned.propertyId,
      categoryRaw: cleaned.category,
      gpCode: gpInfo.gpCode,
      gpMappingStatus: gpInfo.gpMappingStatus,
      gp: gpInfo.gp,
      taluk: gpInfo.taluk,
      district: geo.district || gpInfo.districtFromGp || null,
      division: geo.division,
      divisionMappingStatus: geo.divisionMappingStatus,
      priority: cleaned.priority,
      severity: cleaned.severity,
      project: cleaned.project,
      raisedDateInvalid: cleaned.raisedDateInvalid,
      isNonLatinSummary,
      // repeat fields filled in below
      repeatStatus: 'Unique',
      repeatCount: 1,
      repeatGroupKey: null,
      relatedTicketIds: [],
      // Near-duplicate fields (fuzzy match, ADDITIVE — see repeatEngine.js).
      // Distinct from repeatStatus/repeatCount above, which stay exactly
      // as the validated exact-match rule computes them.
      isNearDuplicate: false,
      nearDuplicateGroupKey: null,
      nearDuplicateCount: 1,
      relatedNearDuplicateTicketIds: [],
      nearDuplicateSimilarity: null,
      raw, // original untouched row
      rowIndex,
    };

    stage1.push(ticket);
  }

  // --- Repeat detection (needs the full set) ---
  // Exact-match rule — unchanged, still reproduces the validated baseline.
  const repeatInfo = detectRepeats(stage1);
  for (const t of stage1) {
    const info = repeatInfo.get(t.ticketId);
    if (info) Object.assign(t, info);
  }

  // Fuzzy near-duplicate rule — additive, does not touch repeatStatus/
  // repeatCount/repeatGroupKey/relatedTicketIds above.
  const nearDuplicateInfo = detectNearDuplicates(stage1);
  for (const t of stage1) {
    const info = nearDuplicateInfo.get(t.ticketId);
    if (info) Object.assign(t, info);
  }

  // Duplicate ticket ID marking
  for (const t of stage1) {
    t.isDuplicateTicketId = (seenTicketIds.get(t.ticketId) || 0) > 1;
  }

  // --- Data quality flags per-row ---
  for (const t of stage1) {
    const flags = [];
    if (!t.raw || t.ticketId.startsWith('ROW-')) flags.push('Missing Ticket ID');
    if (t.isDuplicateTicketId) flags.push('Duplicate Ticket ID');
    if (!t.loginId) flags.push('Missing LoginID');
    if (!t.division) flags.push('Missing Division');
    if (!t.district) flags.push('Missing District');
    if (!t.taluk) flags.push('Missing Taluk');
    if (!t.gp) flags.push('Missing GP');
    if (!t.originalStatus) flags.push('Missing Status');
    if (!t.raisedDate) flags.push('Missing Date');
    if (t.raisedDateInvalid) flags.push('Invalid Date');
    if (t.gpMappingStatus === 'Unmapped GP Code') flags.push('Unmapped GP Code');
    if (t.isNonLatinSummary) flags.push('Non-Latin / unclassifiable summary text');
    if (!t.summary) flags.push('Missing Summary');
    t.dataQualityFlags = flags;
    t.hasDataQualityIssue = flags.length > 0;
  }

  const dataQuality = buildDataQualitySummary(stage1, rawRows.length);

  return { processedDataset: stage1, dataQuality };
}

function buildDataQualitySummary(tickets, sourceRowCount) {
  const countFlag = (flag) => tickets.filter((t) => t.dataQualityFlags.includes(flag)).length;
  const uniqueTicketIds = new Set(tickets.map((t) => t.ticketId)).size;

  const flagTypes = [
    'Missing Ticket ID', 'Duplicate Ticket ID', 'Missing LoginID', 'Missing Division',
    'Missing District', 'Missing Taluk', 'Missing GP', 'Missing Status', 'Missing Date',
    'Invalid Date', 'Unmapped GP Code', 'Non-Latin / unclassifiable summary text', 'Missing Summary',
  ];

  const bySeverity = {
    high: ['Missing Ticket ID', 'Duplicate Ticket ID', 'Missing Status', 'Missing Date', 'Invalid Date'],
    medium: ['Unmapped GP Code', 'Missing Division', 'Missing District'],
    low: ['Missing LoginID', 'Missing Taluk', 'Missing GP', 'Non-Latin / unclassifiable summary text', 'Missing Summary'],
  };

  const severityOf = (flag) => (bySeverity.high.includes(flag) ? 'high' : bySeverity.medium.includes(flag) ? 'medium' : 'low');

  const issues = flagTypes
    .map((flag) => ({
      type: flag,
      severity: severityOf(flag),
      affectedCount: countFlag(flag),
      affectedTicketIds: tickets.filter((t) => t.dataQualityFlags.includes(flag)).map((t) => t.ticketId),
    }))
    .filter((i) => i.affectedCount > 0)
    .sort((a, b) => b.affectedCount - a.affectedCount);

  const incompleteRecords = tickets.filter((t) => t.hasDataQualityIssue).length;

  return {
    totalSourceRows: sourceRowCount,
    uniqueTicketIds,
    duplicateTicketIds: countFlag('Duplicate Ticket ID'),
    missingTicketIds: countFlag('Missing Ticket ID'),
    missingLoginIds: countFlag('Missing LoginID'),
    missingDivision: countFlag('Missing Division'),
    missingDistrict: countFlag('Missing District'),
    missingTaluk: countFlag('Missing Taluk'),
    missingGp: countFlag('Missing GP'),
    missingStatus: countFlag('Missing Status'),
    missingDate: countFlag('Missing Date'),
    invalidDates: countFlag('Invalid Date'),
    unmappedGpCodes: countFlag('Unmapped GP Code'),
    incompleteRecords,
    issues,
    hasProblems: issues.length > 0,
  };
}
