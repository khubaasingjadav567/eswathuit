// ==========================================================================
// Column detection: maps arbitrary source headers onto the internal field
// names the processing engine understands. Detection is alias + normalized
// header based — never positional (column order is never assumed).
// ==========================================================================

import { normalizeHeader } from '../utils.js?v=20260917a';

/** Internal field -> list of accepted (normalized) header aliases.
 *  "loginId" includes "reporter" because the validated PMU_TEAM_1.xlsx
 *  dataset uses a "Reporter" column (values like pdo_1505001025) to carry
 *  the officer login that GP mapping is derived from — this is documented
 *  in README.md. */
export const FIELD_ALIASES = {
  ticketId: ['ticket id', 'id', 'ticket no', 'ticket number', 'issue id', 'sno', 's no'],
  summary: ['summary', 'issue summary', 'subject', 'title'],
  description: [
    'description', 'description details', 'discription', 'discription details',
    'issue description', 'bug description', 'problem description', 'details'
  ],
  propertyId: ['property id', 'property code', 'pid'],
  category: ['category', 'district', 'zilla panchayat', 'zp'],
  status: ['status', 'current status', 'ticket status'],
  resolution: ['resolution', 'resolution status'],
  assignedTo: ['assigned to', 'assignee', 'handler', 'assigned'],
  raisedDate: ['date submitted', 'raised date', 'date raised', 'submitted date', 'created date', 'submission date'],
  updatedDate: ['updated', 'last updated', 'date updated', 'modified date'],
  loginId: ['loginid', 'login id', 'reporter', 'login', 'user login', 'officer login'],
  priority: ['priority'],
  severity: ['severity'],
  project: ['project'],
  // Optional explicit geography columns — used directly when present,
  // bypassing Category/LoginID-derived mapping (see README "GP mapping").
  divisionDirect: ['division'],
  districtDirect: ['district name'],
  talukDirect: ['taluk', 'taluk panchayat', 'block'],
  gpDirect: ['gram panchayat', 'gp name', 'gp'],
  gpCodeDirect: ['gp code', 'gpcode'],
};

// Fields that MUST be identifiable at the column level or processing stops.
export const REQUIRED_FIELDS = ['ticketId', 'summary', 'status', 'raisedDate'];

/**
 * @param {string[]} headers original header row from the uploaded file
 * @returns {{ columnMap: Object, missingRequired: string[], unmatchedHeaders: string[] }}
 */
export function detectColumns(headers) {
  const normalizedHeaders = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));
  const columnMap = {};
  const usedHeaders = new Set();

  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    const match = normalizedHeaders.find(
      (h) => !usedHeaders.has(h.raw) && aliases.includes(h.norm)
    );
    if (match) {
      columnMap[field] = match.raw;
      usedHeaders.add(match.raw);
    }
  }

  // If summary was not detected but description was, map summary to description so processing proceeds
  if (!columnMap.summary && columnMap.description) {
    columnMap.summary = columnMap.description;
  }

  const missingRequired = REQUIRED_FIELDS.filter((f) => !columnMap[f]);
  const unmatchedHeaders = headers.filter((h) => !usedHeaders.has(h));

  return { columnMap, missingRequired, unmatchedHeaders };
}

export function fieldLabel(field) {
  const labels = {
    ticketId: 'Ticket ID', summary: 'Summary', description: 'Description', propertyId: 'Property ID', category: 'Category (District)',
    status: 'Status', resolution: 'Resolution', assignedTo: 'Assigned To',
    raisedDate: 'Raised / Submitted Date', updatedDate: 'Updated Date',
    loginId: 'LoginID', priority: 'Priority', severity: 'Severity', project: 'Project',
    divisionDirect: 'Division', districtDirect: 'District', talukDirect: 'Taluk',
    gpDirect: 'Gram Panchayat', gpCodeDirect: 'GP Code',
  };
  return labels[field] || field;
}
