// ==========================================================================
// GP mapping — spec section 15.
//
// For every LoginID:
//   1. Extract the 13-digit village code, if present, and check it against
//      villageByCode (data/village_master.json — live-crawled from the
//      eCitizen portal by the eswathu-live-sync project's
//      cron/crawl_village_master.php; see that file and
//      config/village_crawler.php there for how). A hit there is used
//      directly and is authoritative — it reflects the government's own
//      database as of the last crawl, not a static/hand-built snapshot.
//   2. Failing that, extract the 10-digit GP code (see gpCodeFromDigits()
//      below — the FIRST 10 digits when more than 10 are present, not the
//      last 10), checking VILLAGE_GP_OVERRIDES first for a known hand-
//      patched transfer the crawl hasn't (yet) picked up.
//   3. Match that GP Code against gp_master.json.
//   4. Derive GP -> Taluk -> District -> (Division via divisionMapper).
//
// Validated rule for WHEN a LoginID is expected to carry a GP code: only
// login identifiers that represent a Gram Panchayat officer login (the
// validated dataset uses the prefix "pdo_") are attempted. District-/state-
// level logins (dpmu_, PMU_TEAM_*, eSwathuADM, ...) do not represent a GP
// and are marked "Not Applicable" rather than "Unmapped GP Code" — this
// reproduces the validated baseline of exactly 1 unmapped GP code out of
// 580 records. This is documented in README.md.
// ==========================================================================

import { isBlank } from '../utils.js?v=20260917a';

/**
 * FIXED 2026-09-16: extracts a 10-digit GP code from a LoginID (or any
 * other digit string) by taking the FIRST 10 digits once more than 10
 * are present, not the last 10. Confirmed against the eSwathu eCitizen
 * property-search site's own cascading District/Taluk/GP/Village
 * dropdowns: every code in this scheme is built front-to-back and
 * cumulative —
 *
 *   District   1501              (4 digits)
 *   Taluk      1501004           (+3 = 7 digits)
 *   GP         1501004008        (+3 = 10 digits)  <- what we want
 *   Village    1501004008004     (+3 = 13 digits)
 *   Property   1501004008400001  (+5 = 18 digits)
 *
 * A LoginID (or Property ID) longer than 10 digits — an 18-digit
 * Property-ID-shaped value with no "PDO_" style prefix, seen on some
 * ADM-raised tickets — has its GP code in the FIRST 10 digits, not the
 * last 10. The old `lastDigits(id, 10)` grabbed GP+Village+part of the
 * property serial instead, which is never a real GP code and always
 * failed the gp_master.json lookup below — exactly the "Unmapped GP
 * Code" symptom this fixes. A true 10-digit code (the normal
 * "PDO_1505001025" case) is unaffected either way. Mirrors
 * gp_from_login_id() in the eswathu-live-sync project's
 * config/eswathu.php — keep both in sync if this changes again.
 */
/*
 * ADDED 2026-09-16: hand-maintained patch for villages that have moved
 * between Gram Panchayats since gp_master.json was last built.
 * gp_master.json is a static snapshot — when a village is
 * administratively moved to a different GP, its properties' IDs keep
 * leading digits that still encode the OLD GP (codes are never
 * renumbered), so a plain gp_master.json lookup returns the old GP
 * forever, even after the government's own live eCitizen portal
 * already shows the new one.
 *
 * Confirmed real case (2026-09-16): village GONAL S H (village code
 * 1507004006006) was transferred from KAVADIMATTI GP (1507004006) to
 * HIREMURNAL GP (1507004029) — both under MUDDEBIHAL taluk, VIJAYAPURA
 * district, so Division/District/Taluk are unaffected, only the GP
 * changes. Verified directly against the eCitizen property search.
 *
 * Keyed by the 13-digit VILLAGE code (District+Taluk+GP+Village), not
 * the 10-digit GP code — a transfer usually moves specific villages,
 * not a GP's entire territory, so keying by GP code would wrongly
 * redirect every OTHER village still legitimately under the old GP.
 *
 * Hand-maintained, not a substitute for keeping gp_master.json itself
 * current — add an entry only once a transfer is confirmed against the
 * live eCitizen portal. Mirrors village_gp_overrides() in the
 * eswathu-live-sync project's config/eswathu.php — keep both in sync.
 */
const VILLAGE_GP_OVERRIDES = {
  '1507004006006': '1507004029', // GONAL S H -> HIREMURNAL (was KAVADIMATTI)
};

/**
 * ADDED 2026-09-17: pulls the 13-digit village code out of `raw` (if long
 * enough to contain one) without deciding what to do with it — callers
 * that have a live-crawled villageByCode map available (mapGpFromLoginId
 * below) check it there FIRST, ahead of VILLAGE_GP_OVERRIDES; callers that
 * don't (or a miss in both) fall through to the plain 10-digit GP code.
 */
function villageCodeFromDigits(raw) {
  if (isBlank(raw)) return null;
  const digits = String(raw).replace(/\D+/g, '');
  return digits.length >= 13 ? digits.slice(0, 13) : null;
}

function gpCodeFromDigits(raw) {
  if (isBlank(raw)) return null;
  const digits = String(raw).replace(/\D+/g, '');
  if (digits.length < 10) return null;
  const villageCode = villageCodeFromDigits(raw);
  if (villageCode && VILLAGE_GP_OVERRIDES[villageCode]) {
    return VILLAGE_GP_OVERRIDES[villageCode];
  }
  return digits.slice(0, 10);
}

export const GP_MAPPING_STATUS = {
  MAPPED: 'Mapped',
  UNMAPPED: 'Unmapped GP Code',
  NOT_APPLICABLE: 'Not Applicable',
};

// Prefixes on LoginID that indicate a Gram-Panchayat-level login, i.e. one
// that is expected to carry a 10-digit GP code.
const GP_LEVEL_PREFIXES = ['pdo', 'gpsec', 'gp_'];

function isGpLevelLogin(loginId) {
  const s = String(loginId ?? '').trim().toLowerCase();
  return GP_LEVEL_PREFIXES.some((p) => s.startsWith(p));
}

/**
 * ADDED 2026-09-17: mirrors village_master_map()'s priority in eswathu.php
 * — the live-crawled village->GP map (from cron/crawl_village_master.php,
 * fetched as data/village_master.json in app.js) is checked FIRST, ahead of
 * VILLAGE_GP_OVERRIDES and gp_master.json, since it reflects whatever the
 * government's own database said at crawl time rather than a hand-built or
 * hand-patched snapshot. `villageByCode` is optional — a server that hasn't
 * had a crawl completed yet simply has an empty map here, and everything
 * falls through to the existing VILLAGE_GP_OVERRIDES / gpByCode chain
 * exactly as before this existed.
 *
 * @param {string|null} loginId
 * @param {Map<string, object>} gpByCode
 * @param {Map<string, object>} [villageByCode] keyed by 13-digit village
 *   code, values shaped like village_master.json's records (gp_code,
 *   gp_name, taluk_name, district_name, ...)
 * @returns {{ gpCode: string|null, gpMappingStatus: string, gp: string|null, taluk: string|null, districtFromGp: string|null }}
 */
export function mapGpFromLoginId(loginId, gpByCode, villageByCode) {
  if (!loginId) {
    return { gpCode: null, gpMappingStatus: GP_MAPPING_STATUS.NOT_APPLICABLE, gp: null, taluk: null, districtFromGp: null };
  }

  if (!isGpLevelLogin(loginId)) {
    return { gpCode: null, gpMappingStatus: GP_MAPPING_STATUS.NOT_APPLICABLE, gp: null, taluk: null, districtFromGp: null };
  }

  if (villageByCode && villageByCode.size) {
    const villageCode = villageCodeFromDigits(loginId);
    const villageRecord = villageCode ? villageByCode.get(villageCode) : null;
    if (villageRecord && villageRecord.gp_code) {
      return {
        gpCode: String(villageRecord.gp_code),
        gpMappingStatus: GP_MAPPING_STATUS.MAPPED,
        gp: villageRecord.gp_name,
        taluk: villageRecord.taluk_name,
        districtFromGp: villageRecord.district_name,
      };
    }
  }

  const code = gpCodeFromDigits(loginId);
  if (!code) {
    return { gpCode: null, gpMappingStatus: GP_MAPPING_STATUS.UNMAPPED, gp: null, taluk: null, districtFromGp: null };
  }

  const record = gpByCode.get(code);
  if (!record) {
    return { gpCode: code, gpMappingStatus: GP_MAPPING_STATUS.UNMAPPED, gp: null, taluk: null, districtFromGp: null };
  }

  return {
    gpCode: code,
    gpMappingStatus: GP_MAPPING_STATUS.MAPPED,
    gp: record.gp_name,
    taluk: record.taluk,
    districtFromGp: record.district,
  };
}

/** Direct-column variant: source already supplies GP Code explicitly. */
export function mapGpFromDirectCode(gpCode, gpByCode) {
  if (!gpCode) return { gpCode: null, gpMappingStatus: GP_MAPPING_STATUS.NOT_APPLICABLE, gp: null, taluk: null, districtFromGp: null };
  const code = String(gpCode).trim();
  const record = gpByCode.get(code);
  if (!record) return { gpCode: code, gpMappingStatus: GP_MAPPING_STATUS.UNMAPPED, gp: null, taluk: null, districtFromGp: null };
  return {
    gpCode: code,
    gpMappingStatus: GP_MAPPING_STATUS.MAPPED,
    gp: record.gp_name,
    taluk: record.taluk,
    districtFromGp: record.district,
  };
}
