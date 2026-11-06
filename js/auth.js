// ==========================================================================
// Authentication — login gate, session persistence, and role/division/
// district access scoping. Credentials are loaded from data/users.json
// (generated from users.xlsx) and compared as SHA-256 hashes.
//
// Three roles are supported today:
//   SUPER_ADMIN — no lock, sees everything.
//   DIVISION    — locked to session.division (e.g. "BELAGAVI").
//   DISTRICT    — locked to session.district (e.g. "BENGALURU"). Meant for
//                 dpmu_{districtcode}-style accounts: one per district, so
//                 the account sees only that district's own tickets. See
//                 lockedDistrictFor() below and state.js's clearFilters().
//
// IMPORTANT — read this before relying on it for real security:
// This is a fully client-side, static-hosting application with no server
// or database. The user list (as SHA-256 hashes, not plaintext) ships
// inside the site's own files, and the login check runs entirely in the
// visitor's browser. That means:
//   - Anyone who can view the page source / network tab can see the
//     hashed credential list and could attempt to crack the hashes offline.
//   - Anyone with basic browser dev-tools access could write a fake
//     session object into localStorage and bypass the login screen
//     entirely, since there is no server to validate the session.
// This login screen is therefore a practical ACCESS GATE + DIVISION-SCOPING
// mechanism suitable for trusted office/field use (so casual users don't
// wander into the wrong division's data, and to show who is using the
// tool) — it is NOT cryptographic security against a determined attacker.
// True security would require a real backend with server-side auth.
// ==========================================================================

import { getState, setState, clearFilters } from './state.js?v=20260917a';

const SESSION_KEY = 'eswathu_command_center_session_v1';

// -------------------------------- Users bootstrap --------------------------------

export async function loadUsers() {
  try {
    const res = await fetch(`data/users.json?v=20260917a`);
    if (!res.ok) throw new Error('users.json could not be fetched (HTTP error).');
    const raw = await res.json();
    setState({ users: raw.users || [], usersLoaded: true, usersLoadError: null });
  } catch (err) {
    console.error('[auth] failed to load users', err);
    setState({ users: [], usersLoaded: false, usersLoadError: err.message });
  }
}

// -------------------------------- Hashing --------------------------------

async function sha256Hex(text) {
  const buf = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// -------------------------------- Login / logout --------------------------------

/** Returns { ok: true, user } or { ok: false, message }. */
export async function attemptLogin(username, password) {
  const state = getState();
  if (!state.usersLoaded) {
    return { ok: false, message: 'User list is still loading — please wait a moment and try again.' };
  }
  const uname = String(username || '').trim();
  if (!uname || !password) {
    return { ok: false, message: 'Enter both username and password.' };
  }
  const match = state.users.find((u) => u.username.toLowerCase() === uname.toLowerCase());
  if (!match) {
    return { ok: false, message: 'Invalid username or password.' };
  }
  const hash = await sha256Hex(password);
  if (hash !== match.passwordHash) {
    return { ok: false, message: 'Invalid username or password.' };
  }
  const session = {
    id: match.id,
    username: match.username,
    role: match.role,
    division: match.division,
    district: match.district,
    loginAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch (e) {
    console.warn('[auth] could not persist session to localStorage', e);
  }
  setState({ session });
  applySessionToFilters(session);
  return { ok: true, user: session };
}

/** Resets all filters and, for a DIVISION-role user, re-locks the division
 *  filter to their assigned division. For SUPER_ADMIN (or no lock) this
 *  simply clears any filter left over from a previous session — important
 *  when one browser is shared between accounts (e.g. Admin logging in
 *  after a Division account logged out). Applied on every login and on
 *  session restore at boot. */
export function applySessionToFilters(session) {
  clearFilters(); // clearFilters() itself reads state.session and re-locks the division if applicable
}

export function loadSessionFromStorage() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || !session.username || !session.role) return null;
    return session;
  } catch (e) {
    return null;
  }
}

export function logout() {
  try { localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
  setState({ session: null });
}

// -------------------------------- Access scoping helpers --------------------------------

/** For a DIVISION-role session, the user's data is locked to this division
 *  (SUPER_ADMIN sees everything — returns null meaning "no lock"). */
export function lockedDivisionFor(session) {
  if (!session) return null;
  if (session.role !== 'DIVISION') return null;
  return session.division || null;
}

/** ADDED 2026-09-21: for a DISTRICT-role session (a dpmu_{districtcode}
 *  login), the user's data is locked to this district — mirrors
 *  lockedDivisionFor() above. Returns null (no lock) for every other role. */
export function lockedDistrictFor(session) {
  if (!session) return null;
  if (session.role !== 'DISTRICT') return null;
  return session.district || null;
}

/** Only a SUPER_ADMIN account may import/replace the shared dataset or
 *  reach Master Data — DIVISION accounts view whatever the admin last
 *  imported. Pass a session object (usually getState().session). */
export function isSuperAdmin(session) {
  return Boolean(session && session.role === 'SUPER_ADMIN');
}
