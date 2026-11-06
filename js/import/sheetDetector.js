// ==========================================================================
// Given a parsed workbook (SheetJS), pick the sheet most likely to contain
// the issue-tracker data: the sheet with the most rows and a header row
// that yields the highest number of detected columns.
// ==========================================================================

import { detectColumns } from './columnDetector.js?v=20260917a';

/**
 * @param {import('xlsx')} XLSX the global SheetJS namespace
 * @param {object} workbook parsed workbook
 * @returns {{ sheetName: string, headers: string[], rows: object[][] , scoreLog: object[] }}
 */
export function detectBestSheet(XLSX, workbook) {
  const candidates = [];

  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
    if (!aoa.length) {
      candidates.push({ sheetName, rowCount: 0, score: -1, headers: [], aoa: [] });
      continue;
    }
    const headers = (aoa[0] || []).map((h) => String(h ?? '').trim());
    const { columnMap } = detectColumns(headers);
    const detectedCount = Object.keys(columnMap).length;
    const rowCount = aoa.length - 1;
    // Score favors sheets with more detected fields, then more rows.
    const score = detectedCount * 1000 + Math.min(rowCount, 999);
    candidates.push({ sheetName, rowCount, score, headers, aoa });
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  return {
    sheetName: best.sheetName,
    headers: best.headers,
    aoa: best.aoa,
    candidates: candidates.map(({ sheetName, rowCount, score }) => ({ sheetName, rowCount, score })),
  };
}

/** Convert an array-of-arrays (with header row first) to array of objects. */
export function aoaToObjects(aoa) {
  if (!aoa.length) return [];
  const headers = aoa[0].map((h) => String(h ?? '').trim());
  const rows = [];
  for (let i = 1; i < aoa.length; i++) {
    const row = aoa[i];
    if (row.every((c) => c === null || c === undefined || c === '')) continue;
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = row[idx] ?? null; });
    rows.push(obj);
  }
  return rows;
}
