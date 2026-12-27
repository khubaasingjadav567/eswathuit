// ==========================================================================
// Shared utility helpers used across the application.
// ==========================================================================

/** Normalize a header string for column detection: trim, lowercase,
 *  collapse whitespace/underscores/punctuation to single spaces. */
export function normalizeHeader(raw) {
  return String(raw ?? '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/[^\w\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Normalize free text (e.g. summary) for repeat-detection comparison.
 *  Deterministic, documented rule: lowercase, strip all characters that are
 *  not ASCII letters/digits, collapse whitespace. Non-Latin script (e.g.
 *  Kannada-only summaries) normalizes to an empty key — this is a known,
 *  documented limitation (see README) required to match the validated
 *  reconciliation baseline; such tickets are also separately flagged under
 *  Data Quality as "non-Latin / unclassifiable summary text". */
export function normalizeSummary(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Trim + collapse internal whitespace, keep case. */
export function cleanText(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/\s+/g, ' ').trim();
}

export function isBlank(v) {
  return v === null || v === undefined || String(v).trim() === '';
}

/** Extract the final N digits found in a string (used for LoginID -> GP code). */
export function lastDigits(raw, n = 10) {
  if (isBlank(raw)) return null;
  const digits = String(raw).replace(/\D+/g, '');
  if (digits.length < n) return null;
  return digits.slice(-n);
}

/** Parse an Excel serial date number, JS Date, or common string date formats. */
export function parseFlexibleDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date && !isNaN(value.getTime())) return value;

  if (typeof value === 'number') {
    // Excel serial date (days since 1899-12-30)
    const ms = Math.round((value - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return isNaN(d.getTime()) ? null : d;
  }

  const s = String(value).trim();
  if (!s) return null;

  // ISO-like: 2026-08-20 or 2026-08-20T13:19:18
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  // dd/mm/yyyy or dd-mm-yyyy or mm/dd/yyyy — assume dd/mm/yyyy (India) unless day > 12 fails both ways
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (m) {
    let [, a, b, y] = m;
    a = Number(a); b = Number(b); y = Number(y);
    if (y < 100) y += 2000;
    let day, month;
    if (a > 12) { day = a; month = b; }
    else if (b > 12) { day = b; month = a; }
    else { day = a; month = b; } // default dd/mm/yyyy
    const d = new Date(y, month - 1, day);
    return isNaN(d.getTime()) ? null : d;
  }

  const generic = new Date(s);
  return isNaN(generic.getTime()) ? null : generic;
}

export function formatDate(d) {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export function formatDateTime(d) {
  if (!(d instanceof Date) || isNaN(d.getTime())) return '—';
  return `${formatDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function daysBetween(from, to) {
  if (!(from instanceof Date) || !(to instanceof Date)) return null;
  const msPerDay = 86400000;
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / msPerDay);
}

export function monthKey(d) {
  if (!(d instanceof Date)) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(key) {
  if (!key) return '—';
  const [y, m] = key.split('-');
  const names = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${names[Number(m) - 1]} ${y}`;
}

export function pct(numerator, denominator, digits = 1) {
  if (!denominator) return 0;
  return Number(((numerator / denominator) * 100).toFixed(digits));
}

export function formatPct(numerator, denominator, digits = 1) {
  return `${pct(numerator, denominator, digits)}%`;
}

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// Deep-link to the ticket on the official eSwathu issue tracker.
export function eswathuTicketUrl(ticketId) {
  return `https://eswathu.karnataka.gov.in/eswathu_issues_tracker/view.php?id=${encodeURIComponent(ticketId)}`;
}

// Wraps a rendered ticket-id cell in a link to the official tracker. Clicking
// this link does NOT trigger the row's "open details popup" click handler
// (see tables.js row-click guard); clicking anywhere else in the row still
// opens the popup as before.
//
// FIXED 2026-09-16: target="_blank" means "always a brand new tab", so
// clicking ticket #719 then ticket #1181 left two (then three, then four...)
// eSwathu tabs piling up. A shared, fixed target name instead of "_blank"
// makes every one of these links point at the SAME named browser tab — the
// browser reuses that tab if it's still open (just navigating it to the
// newly-clicked ticket's URL) and only opens a fresh one if it was closed.
const ESWATHU_TICKET_TAB_TARGET = 'eswathu_ticket_view';

export function ticketIdLinkHtml(ticketId, innerHtml) {
  return `<a href="${eswathuTicketUrl(ticketId)}" target="${ESWATHU_TICKET_TAB_TARGET}" rel="noopener noreferrer" class="ticket-id-link">${innerHtml}</a>`;
}

export function debounce(fn, wait = 250) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

export function uid(prefix = 'id') {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function toTitleCase(str) {
  return String(str ?? '').replace(/\w\S*/g, (t) => t[0].toUpperCase() + t.slice(1).toLowerCase());
}

/** Simple hash-router helpers */
export function parseHash() {
  const hash = window.location.hash.replace(/^#\/?/, '');
  const [path, queryString] = hash.split('?');
  const segments = path.split('/').filter(Boolean);
  const query = {};
  if (queryString) {
    for (const pair of queryString.split('&')) {
      const [k, v] = pair.split('=');
      if (k) query[decodeURIComponent(k)] = decodeURIComponent(v ?? '');
    }
  }
  return { segments, query };
}

export function buildHash(segments, query = {}) {
  let hash = '#/' + segments.map(encodeURIComponent).join('/');
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  if (qs) hash += `?${qs}`;
  return hash;
}

export function navigate(segments, query = {}) {
  window.location.hash = buildHash(segments, query);
}

/** Extract description details from a ticket or raw row across all known aliases. */
export function extractDescription(r) {
  if (!r) return '';
  if (r.description && String(r.description).trim() !== '') {
    return String(r.description).trim();
  }
  const raw = r.raw || (r.rawRow ? r.rawRow : (typeof r === 'object' ? r : null));
  if (raw && typeof raw === 'object') {
    const candidateKeys = [
      'Description', 'description',
      'Description Details', 'description details', 'Description details',
      'Discription', 'discription',
      'Discription Details', 'discription details', 'Discription details',
      'Issue Description', 'issue description', 'Issue description',
      'Bug Description', 'bug description', 'Bug description',
      'Problem Description', 'problem description',
      'Details', 'details'
    ];
    for (const k of candidateKeys) {
      if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== '') {
        return String(raw[k]).trim();
      }
    }
    for (const [k, v] of Object.entries(raw)) {
      const lower = k.trim().toLowerCase();
      if ((lower.includes('descript') || lower.includes('discript')) && !lower.includes('summary')) {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          return String(v).trim();
        }
      }
    }
  }
  return '';
}
