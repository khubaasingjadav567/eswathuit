// ==========================================================================
// Export current (filtered) data as CSV / XLSX. Always exports exactly the
// rows passed in — callers are responsible for passing the filtered set,
// never the full unfiltered dataset, when filters are active (spec 41).
// ==========================================================================

import { downloadBlob, formatDate, extractDescription } from './utils.js?v=20260917a';

function cellValue(row, col) {
  if (col.exportValue) return col.exportValue(row);
  let v = row[col.key];
  if (col.key === 'description' && (!v || String(v).trim() === '')) {
    v = extractDescription(row);
  }
  if (v instanceof Date) return formatDate(v);
  return v ?? '';
}

export function exportRowsToCsv(rows, columns, filenameBase) {
  const headers = columns.map((c) => c.label);
  const lines = [headers.map(csvEscape).join(',')];
  for (const row of rows) {
    lines.push(columns.map((c) => csvEscape(cellValue(row, c))).join(','));
  }
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `${filenameBase}-${dateStamp()}.csv`);
}

function csvEscape(v) {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function exportRowsToXlsx(rows, columns, filenameBase) {
  if (typeof XLSX === 'undefined') {
    alert('Spreadsheet export engine failed to load. Please check your connection and try again.');
    return;
  }
  const aoa = [columns.map((c) => c.label)];
  for (const row of rows) aoa.push(columns.map((c) => cellValue(row, c)));
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Export');
  XLSX.writeFile(wb, `${filenameBase}-${dateStamp()}.xlsx`);
}

function dateStamp() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
