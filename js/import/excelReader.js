// ==========================================================================
// Reads .xlsx / .xls files using SheetJS (loaded globally as `XLSX` via CDN)
// and returns the raw workbook plus the auto-detected best sheet.
// ==========================================================================

import { detectBestSheet, aoaToObjects } from './sheetDetector.js?v=20260917a';

export function readExcelFile(file) {
  return new Promise((resolve, reject) => {
    if (typeof XLSX === 'undefined') {
      reject(new Error('Spreadsheet engine (SheetJS) failed to load. Check your internet connection and reload the page.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read the selected file.'));
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        if (!workbook.SheetNames.length) {
          reject(new Error('The workbook does not contain any sheets.'));
          return;
        }
        const detected = detectBestSheet(XLSX, workbook);
        const rows = aoaToObjects(detected.aoa);
        resolve({
          workbook,
          sheetNames: workbook.SheetNames,
          sheetName: detected.sheetName,
          headers: detected.headers,
          rows,
          candidates: detected.candidates,
        });
      } catch (err) {
        reject(new Error('Invalid workbook. The file may be corrupted or in an unsupported format.'));
      }
    };
    reader.readAsArrayBuffer(file);
  });
}
