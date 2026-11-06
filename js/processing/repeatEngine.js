// ==========================================================================
// Repeated-issue detection — spec section 18 / EXCEL DASHBOARD section 15.
//
// Deterministic, conservative rule (NOT keyword counting, NOT "similar
// wording"): two tickets are the same repeated issue only if their summary
// text is IDENTICAL after normalization (lowercase, non [a-z0-9] characters
// stripped, whitespace collapsed — see utils.normalizeSummary). Any group of
// 2 or more tickets sharing a normalized summary is a repeat group; every
// member of that group is flagged Repeated with the group's size as its
// Repeat Count.
//
// Validated against PMU_TEAM_1.xlsx: reproduces the baseline of 214
// Repeated out of 580 records exactly.
//
// Documented limitation: normalization strips non-ASCII characters, so two
// tickets written entirely in Kannada (or another non-Latin script) both
// normalize to an empty string and are grouped together as a "repeat"
// cluster even though their actual text differs. This mirrors the
// reconciliation baseline; such records are separately flagged under Data
// Quality ("non-Latin / unclassifiable summary text") so they remain
// visible rather than silently misrepresented.
// ==========================================================================

export function detectRepeats(tickets) {
  const groups = new Map(); // normalizedSummary -> ticketId[]

  for (const t of tickets) {
    const key = t.summaryNormalized;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t.ticketId);
  }

  const result = new Map(); // ticketId -> { repeatStatus, repeatCount, repeatGroupKey, relatedTicketIds }

  for (const [key, ids] of groups.entries()) {
    const isRepeated = ids.length >= 2;
    for (const id of ids) {
      result.set(id, {
        repeatStatus: isRepeated ? 'Repeated' : 'Unique',
        repeatCount: ids.length,
        repeatGroupKey: isRepeated ? key : null,
        relatedTicketIds: isRepeated ? ids.filter((x) => x !== id) : [],
      });
    }
  }

  return result;
}

/** Build the REPEATED_ISSUES report rows: one row per repeat group. */
export function buildRepeatGroups(tickets) {
  const groups = new Map();
  for (const t of tickets) {
    if (t.repeatStatus !== 'Repeated') continue;
    if (!groups.has(t.repeatGroupKey)) {
      groups.set(t.repeatGroupKey, {
        key: t.repeatGroupKey,
        sampleSummary: t.summary,
        normalizedSummary: t.repeatGroupKey,
        tickets: [],
      });
    }
    groups.get(t.repeatGroupKey).tickets.push(t);
  }

  return Array.from(groups.values())
    .map((g) => {
      const divisions = new Set(g.tickets.map((t) => t.division).filter(Boolean));
      const districts = new Set(g.tickets.map((t) => t.district).filter(Boolean));
      const taluks = new Set(g.tickets.map((t) => t.taluk).filter(Boolean));
      const gps = new Set(g.tickets.map((t) => t.gp).filter(Boolean));
      const openCount = g.tickets.filter((t) => t.statusGroup === 'Open / Active').length;
      const closedCount = g.tickets.length - openCount;
      return {
        ...g,
        repeatCount: g.tickets.length,
        divisions: Array.from(divisions),
        districts: Array.from(districts),
        taluks: Array.from(taluks),
        gps: Array.from(gps),
        openCount,
        closedCount,
        ticketIds: g.tickets.map((t) => t.ticketId),
      };
    })
    .sort((a, b) => b.repeatCount - a.repeatCount);
}

// ==========================================================================
// Near-duplicate detection — ADDITIVE, separate from the exact-match
// "Repeated" rule above. The exact-match rule stays exactly as documented
// and validated (reproduces the 214/580 PMU_TEAM_1.xlsx baseline) — it is
// NOT changed or replaced here, so re-running that same baseline file
// still reproduces the same validated count.
//
// This adds a second, independent signal: many GPs across the state raise
// tickets for the same underlying eSwathu defect, worded differently and
// each carrying its own ticket number, so exact-match normalization can
// never group them. A ticket is flagged as a near-duplicate of another
// when their Summary OR Description reach a token-overlap similarity of
// at least NEAR_DUPLICATE_THRESHOLD (default 0.7 = 70%, matching the
// requested rule). Groups are built by unioning every pair that clears
// the threshold (a ticket can be "close enough" to two others that
// aren't quite close enough to each other — a plain pairwise flag would
// miss that they're still one underlying issue), not by exact-key
// grouping like the rule above, since similarity isn't transitive.
//
// This does NOT depend on ticket.description existing — tickets from
// sources that don't supply one (e.g. the manual-import baseline) are
// still compared on Summary alone.
// ==========================================================================

export const NEAR_DUPLICATE_THRESHOLD = 0.7;

function tokenizeForSimilarity(text) {
  return new Set(
    String(text ?? '')
      .toLowerCase()
      // Same "ticket number glued to the front" problem as exact-match
      // normalization — strip it before tokenizing so it can never
      // count toward or against a similarity score.
      .replace(/^\s*\d{3,}\s*:\s*/, '')
      .replace(/[^a-z0-9\s]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
  );
}

function jaccardSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/** Minimal union-find so a chain of pairwise matches (A~B, B~C) still
 *  groups A, B and C together even when A and C alone don't clear the
 *  threshold — similarity isn't transitive the way exact-key equality is. */
class DisjointSet {
  constructor(n) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
  }
  find(x) {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }
  union(a, b) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra] < this.rank[rb]) this.parent[ra] = rb;
    else if (this.rank[ra] > this.rank[rb]) this.parent[rb] = ra;
    else {
      this.parent[rb] = ra;
      this.rank[ra]++;
    }
  }
}

/**
 * @param {object[]} tickets processed tickets (needs .ticketId, .summary, .description)
 * @param {number} threshold similarity fraction, 0–1 (default 0.7)
 * @returns {Map<string, object>} ticketId -> { isNearDuplicate, nearDuplicateGroupKey,
 *   nearDuplicateCount, relatedNearDuplicateTicketIds, nearDuplicateSimilarity }
 */
export function detectNearDuplicates(tickets, threshold = NEAR_DUPLICATE_THRESHOLD) {
  const n = tickets.length;
  const summaryTokens = tickets.map((t) => tokenizeForSimilarity(t.summary));
  const descriptionTokens = tickets.map((t) => tokenizeForSimilarity(t.description));

  const dsu = new DisjointSet(n);
  const bestScore = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    if (!summaryTokens[i].size) continue; // same documented limitation as exact-match: no usable text, nothing to compare
    for (let j = i + 1; j < n; j++) {
      if (!summaryTokens[j].size) continue;

      const summarySim = jaccardSimilarity(summaryTokens[i], summaryTokens[j]);
      const descriptionSim = jaccardSimilarity(descriptionTokens[i], descriptionTokens[j]);
      const score = Math.max(summarySim, descriptionSim);

      if (score >= threshold) {
        dsu.union(i, j);
        if (score > bestScore[i]) bestScore[i] = score;
        if (score > bestScore[j]) bestScore[j] = score;
      }
    }
  }

  const groupsByRoot = new Map();
  for (let i = 0; i < n; i++) {
    const root = dsu.find(i);
    if (!groupsByRoot.has(root)) groupsByRoot.set(root, []);
    groupsByRoot.get(root).push(i);
  }

  const result = new Map();
  for (const indices of groupsByRoot.values()) {
    if (indices.length < 2) continue;

    const ids = indices.map((idx) => tickets[idx].ticketId);
    const groupKey = ids.slice().sort()[0]; // stable — smallest ticketId in the group

    for (const idx of indices) {
      const id = tickets[idx].ticketId;
      result.set(id, {
        isNearDuplicate: true,
        nearDuplicateGroupKey: groupKey,
        nearDuplicateCount: ids.length,
        relatedNearDuplicateTicketIds: ids.filter((x) => x !== id),
        nearDuplicateSimilarity: Math.round(bestScore[idx] * 100) / 100,
      });
    }
  }

  return result;
}

/** Build report rows: one row per near-duplicate cluster — mirrors buildRepeatGroups(). */
export function buildNearDuplicateGroups(tickets) {
  const groups = new Map();
  for (const t of tickets) {
    if (!t.isNearDuplicate) continue;
    if (!groups.has(t.nearDuplicateGroupKey)) {
      groups.set(t.nearDuplicateGroupKey, {
        key: t.nearDuplicateGroupKey,
        sampleSummary: t.summary,
        tickets: [],
      });
    }
    groups.get(t.nearDuplicateGroupKey).tickets.push(t);
  }

  return Array.from(groups.values())
    .map((g) => {
      const divisions = new Set(g.tickets.map((t) => t.division).filter(Boolean));
      const districts = new Set(g.tickets.map((t) => t.district).filter(Boolean));
      const taluks = new Set(g.tickets.map((t) => t.taluk).filter(Boolean));
      const gps = new Set(g.tickets.map((t) => t.gp).filter(Boolean));
      const openCount = g.tickets.filter((t) => t.statusGroup === 'Open / Active').length;
      const closedCount = g.tickets.length - openCount;
      return {
        ...g,
        nearDuplicateCount: g.tickets.length,
        divisions: Array.from(divisions),
        districts: Array.from(districts),
        taluks: Array.from(taluks),
        gps: Array.from(gps),
        openCount,
        closedCount,
        ticketIds: g.tickets.map((t) => t.ticketId),
      };
    })
    .sort((a, b) => b.nearDuplicateCount - a.nearDuplicateCount);
}
