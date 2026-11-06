// ==========================================================================
// Safe, non-destructive data cleaning. Original source values are always
// preserved unchanged on the ticket's `.raw` object; only *derived* fields
// are normalized here.
// ==========================================================================

import { cleanText, parseFlexibleDate, isBlank, extractDescription } from '../utils.js?v=20260917a';

export function cleanRow(rawRow, columnMap) {
  const get = (field) => (columnMap[field] ? rawRow[columnMap[field]] : null);

  const ticketIdRaw = get('ticketId');
  const summaryRaw = get('summary');
  const propertyIdRaw = get('propertyId');
  const descriptionRaw = get('description') || extractDescription(rawRow);
  const categoryRaw = get('category');
  const statusRaw = get('status');
  const resolutionRaw = get('resolution');
  const assignedToRaw = get('assignedTo');
  const raisedDateRaw = get('raisedDate');
  const updatedDateRaw = get('updatedDate');
  const loginIdRaw = get('loginId');

  return {
    ticketId: isBlank(ticketIdRaw) ? null : String(ticketIdRaw).trim(),
    summary: cleanText(summaryRaw) || cleanText(descriptionRaw),
    propertyId: cleanText(propertyIdRaw),
    description: cleanText(descriptionRaw),
    category: cleanText(categoryRaw).toUpperCase(),
    status: cleanText(statusRaw),
    resolution: cleanText(resolutionRaw),
    assignedTo: isBlank(assignedToRaw) ? 'Unassigned' : cleanText(assignedToRaw),
    raisedDate: parseFlexibleDate(raisedDateRaw),
    raisedDateInvalid: !isBlank(raisedDateRaw) && !parseFlexibleDate(raisedDateRaw),
    updatedDate: parseFlexibleDate(updatedDateRaw),
    loginId: isBlank(loginIdRaw) ? null : String(loginIdRaw).trim(),
    // Optional explicit geography overrides, if the source provided them.
    divisionDirect: cleanText(get('divisionDirect')).toUpperCase() || null,
    districtDirect: cleanText(get('districtDirect')).toUpperCase() || null,
    talukDirect: cleanText(get('talukDirect')).toUpperCase() || null,
    gpDirect: cleanText(get('gpDirect')).toUpperCase() || null,
    gpCodeDirect: cleanText(get('gpCodeDirect')) || null,
    priority: cleanText(get('priority')),
    severity: cleanText(get('severity')),
    project: cleanText(get('project')),
    // Additive, live-sync-only field slots (same pattern as
    // 'description' above) — the connector was already scraping these
    // but had no columnMap entry for them, so they never reached this
    // far. No-op for the manual-import baseline.
    attachedFiles: cleanText(get('attachedFiles')),
    issueHistory: cleanText(get('issueHistory')),
  };
}
