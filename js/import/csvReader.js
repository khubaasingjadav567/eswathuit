// ==========================================================================
// Reads .csv files. Handles quoted fields, embedded commas/newlines, and
// both \n and \r\n line endings without relying on a naive split(',').
// ==========================================================================

function parseCsvText(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (c === '"' && next === '"') { field += '"'; i++; }
      else if (c === '"') { inQuotes = false; }
      else { field += c; }
    } else {
      if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\r') { /* skip, handled by \n */ }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

export function readCsvFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read the selected file.'));
    reader.onload = (e) => {
      try {
        const text = String(e.target.result).replace(/^﻿/, ''); // strip BOM
        const aoa = parseCsvText(text);
        if (!aoa.length) {
          reject(new Error('The CSV file appears to be empty.'));
          return;
        }
        const headers = aoa[0].map((h) => String(h ?? '').trim());
        const rows = [];
        for (let i = 1; i < aoa.length; i++) {
          const r = aoa[i];
          if (r.every((c) => c === '' || c === null || c === undefined)) continue;
          const obj = {};
          headers.forEach((h, idx) => { obj[h] = r[idx] ?? null; });
          rows.push(obj);
        }
        resolve({ sheetName: null, headers, rows, candidates: [{ sheetName: '(CSV)', rowCount: rows.length, score: 0 }] });
      } catch (err) {
        reject(new Error('Invalid CSV file. Please check the file format.'));
      }
    };
    reader.readAsText(file);
  });
}
