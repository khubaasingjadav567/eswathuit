// ==========================================================================
// Dataset persistence — spec section 44. Remembers only the LATEST imported
// issue dataset (raw rows + column map + import metadata). Permanent
// master data is never touched here, and nothing is embedded into
// application source files.
//
// Two layers:
//   1. Server (data/latest-dataset.json, written via api/save-dataset.php)
//      — the SHARED source of truth. Whatever the Super Admin last
//      imported is stored here, and every browser/device that opens the
//      app fetches this same file, so the dataset is visible across all
//      logins everywhere, not just the browser that imported it.
//   2. localStorage — a fast local cache/fallback for this browser only
//      (e.g. if the server fetch fails while offline). Best-effort:
//      failures (quota exceeded, storage disabled, network unavailable)
//      are swallowed silently everywhere in this file.
// ==========================================================================

const STORAGE_KEY = 'eswathu_command_center_dataset_v1';

// Must match IMPORT_TOKEN in api/save-dataset.php exactly. Same threat
// model as the SHA-256 password hashes in js/auth.js: shipped client-side,
// a practical gate for trusted office use, not cryptographic security.
const IMPORT_TOKEN = '96f742679dd756f1f6d107b069900bc8761cc7d83cf012b7';

// Must match COOKIE_UPDATE_TOKEN in the eswathu-live-sync project's
// config/config.php exactly. Same threat model as IMPORT_TOKEN above —
// kept as a separate token (not reused) since this action is more
// sensitive: it changes what credentials the live scraper authenticates
// with, not just what dataset is on display.
const COOKIE_UPDATE_TOKEN = '92296769609361dd72e20cf980c58fcb4dcee1bdf1aca383';

// Sibling deployment folder to eswathuit/ on the same origin (same
// scheme+host+port as this page, just a different path) — see
// <server root>/eswathu-live-sync/api/update-cookie.php.
const COOKIE_UPDATE_URL = '/eswathu-live-sync/api/update-cookie.php';

function serializeImportMeta(importMeta) {
  return { ...importMeta, importedAt: importMeta.importedAt ? importMeta.importedAt.toISOString() : null };
}

// -------------------------------- Server (shared) --------------------------------

/** Persists the dataset to the server so every login, on any device, sees
 *  it. Returns true on success, false on any failure (network, server
 *  error, etc.) — callers should tell the admin if this fails, since it
 *  means other users will NOT see the new data even though it saved
 *  locally in their own browser. Retries once after a transient failure
 *  (a dropped connection or a momentary host hiccup) before giving up,
 *  since a real import is too important to lose to a one-off blip. */
export async function saveDatasetToServer(rawDataset, columnMap, importMeta, attempt = 1) {
  try {
    const payload = { rawDataset, columnMap, importMeta: serializeImportMeta(importMeta) };
    const res = await fetch('api/save-dataset.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Import-Token': IMPORT_TOKEN },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      console.warn('[persistence] server rejected dataset save', json);
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500));
        return saveDatasetToServer(rawDataset, columnMap, importMeta, attempt + 1);
      }
      return false;
    }
    return true;
  } catch (e) {
    console.warn('[persistence] could not save dataset to server', e);
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 1500));
      return saveDatasetToServer(rawDataset, columnMap, importMeta, attempt + 1);
    }
    return false;
  }
}

/** Fetches just the server's current import metadata (cheap — same file as
 *  loadDatasetFromServer but callers here only need the timestamp/filename
 *  to compare against what's loaded locally). Returns null on any failure
 *  or if nothing has been imported yet. */
export async function loadServerImportMeta() {
  try {
    const res = await fetch(`data/latest-dataset.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const payload = await res.json();
    if (!payload?.importMeta) return null;
    return payload.importMeta;
  } catch (e) {
    return null;
  }
}

/** Fetches the shared dataset every browser/device should see. Returns
 *  null if none has been imported yet, or if the fetch fails.
 *  Optional onProgress(pct, label) callback reports live download progress. */
export async function loadDatasetFromServer(onProgress = null) {
  try {
    onProgress?.(8, 'Connecting to server…');
    const res = await fetch(`data/latest-dataset.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;

    let text = '';
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (res.body && typeof res.body.getReader === 'function' && onProgress) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let received = 0;
      let chunks = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        const mb = (received / 1048576).toFixed(1);
        if (contentLength > 0) {
          const pct = Math.min(82, Math.max(10, Math.round(10 + (received / contentLength) * 72)));
          const totalMb = (contentLength / 1048576).toFixed(1);
          onProgress(pct, `Downloading dataset… ${mb} / ${totalMb} MB`);
        } else {
          // Gzipped responses may omit uncompressed Content-Length
          const pct = Math.min(82, 12 + Math.round(Math.min(received / (4 * 1048576), 1) * 70));
          onProgress(pct, `Downloading dataset… ${mb} MB`);
        }
      }
      for (const c of chunks) text += decoder.decode(c, { stream: true });
      text += decoder.decode();
    } else {
      text = await res.text();
    }

    onProgress?.(86, 'Reading issue records…');
    const payload = JSON.parse(text);
    if (!payload || !payload.rawDataset?.length) return null;
    if (payload.importMeta?.importedAt) payload.importMeta.importedAt = new Date(payload.importMeta.importedAt);
    return payload;
  } catch (e) {
    console.warn('[persistence] could not load dataset from server', e);
    return null;
  }
}

// -------------------------------- Live sync — eSwathu session cookie --------------------------------

/** Saves a fresh eSwathu session cookie to the live-sync connector, so an
 *  expired ESWATHU_COOKIE can be refreshed from Master Data / Settings
 *  instead of hand-editing config/config.php over File Manager. Returns
 *  {ok:true} on success, or {ok:false, error} with a human-readable
 *  reason (bad token, cookie too short/doesn't look real, server couldn't
 *  write the file, network failure, etc.) — always resolves, never
 *  throws, so callers can show the error text directly. */
export async function saveEswathuCookie(cookieValue) {
  try {
    const res = await fetch(COOKIE_UPDATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cookie-Update-Token': COOKIE_UPDATE_TOKEN },
      body: JSON.stringify({ cookie: cookieValue }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      return { ok: false, error: json?.error || `Server rejected the request (HTTP ${res.status}).` };
    }
    return { ok: true, savedAt: json.savedAt };
  } catch (e) {
    console.warn('[persistence] could not save eSwathu cookie', e);
    return { ok: false, error: 'Could not reach the live-sync server. Check your connection and try again.' };
  }
}

/** Fetches the live-sync connector's last reported run status (written by
 *  cron/sync_to_dashboard.php via eswathu-live-sync/api/report-sync-status.php
 *  after every run, success or failure) — this is how the dashboard shows a
 *  "cookie expired" notification without anyone needing to check the
 *  Hostinger cron log. Returns null if it hasn't run yet or the fetch
 *  fails (never throws) — callers should treat null as "no status to show"
 *  rather than as an error state. */
export async function loadLiveSyncStatus() {
  try {
    const res = await fetch(`data/live-sync-status.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

// -------------------------------- localStorage (this browser only) --------------------------------

export function saveDatasetToBrowser(rawDataset, columnMap, importMeta) {
  try {
    const payload = { rawDataset, columnMap, importMeta: serializeImportMeta(importMeta) };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch (e) {
    console.warn('[persistence] could not save dataset to browser storage', e);
    return false;
  }
}

export function loadDatasetFromBrowser() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const payload = JSON.parse(raw);
    if (payload.importMeta?.importedAt) payload.importMeta.importedAt = new Date(payload.importMeta.importedAt);
    return payload;
  } catch (e) {
    console.warn('[persistence] could not load dataset from browser storage', e);
    return null;
  }
}

export function clearDatasetFromBrowser() {
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
}

export function hasSavedDataset() {
  try { return Boolean(localStorage.getItem(STORAGE_KEY)); } catch (e) { return false; }
}
