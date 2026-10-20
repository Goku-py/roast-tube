/**
 * The live report: the visitor's own library, read with read-only access.
 *
 * The only entry point that turns a collected activity into a live payload, so the route and the page
 * cannot disagree about what a live report means. It passes
 * the adapter's warnings through, because the analysis layer structurally cannot count what the
 * adapter knows (likes YouTube declined to describe, likes dated before the video was published);
 * dropping those counts would be the same false-absence mistake the adapter exists to avoid.
 *
 * The cache is a module-scope map keyed by a hash the caller computes from the session, so no token
 * ever enters this module.
 */

import { createHash } from 'node:crypto';
import { analyze } from '../analysis/index';
import type { AnalysisResult, AnalysisWarning, RawActivity } from '../analysis/types';
import type { Session } from '../auth/session';
import { generateRoast } from '../ai/generate';
import { buildReportPayload, type DemoLabel, type ReportPayload } from './payload';

/** The payload's own marker for a live report: there is no fixture key that means this. */
export const LIVE_FIXTURE_KEY = 'live';

const LIVE_LABEL: DemoLabel = {
  fixture: LIVE_FIXTURE_KEY,
  label: 'Your YouTube library',
  blurb: 'Read just now from your own account, with read-only access.',
  provenance: 'live',
  note:
    'Read through read-only YouTube access. Likes, saved playlists and subscriptions are what the ' +
    'account returned, and YouTube exposes no viewing history and no time spent, so this report ' +
    'claims neither.',
};

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** Oldest-first eviction. Fifty accounts is far more than this local app will ever hold. */
const CACHE_MAX_ENTRIES = 50;

interface CacheEntry {
  payload: ReportPayload;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

// shortcut: the cache key is a hash of the refresh token because the `youtube.readonly` scope grants
// no stable user id (it carries no `openid`), so the access token rotates hourly and would miss on
// every refresh. Upgrade to a resolved identity if the scope ever grows `openid`.
//
// shortcut: this cache dies with the process — fine for a single-instance local app, wrong behind
// more than one instance — and a rotated refresh token invalidates an entry instead of refreshing it.
// Upgrade to a shared store keyed on a resolved user id if this ever runs on a fleet.

/**
 * A hash of the session's credentials plus the resolved time zone: one cache entry per account per
 * zone, so a zone change within 24h stops serving the previous zone's report. The zone is hashed
 * before it ever touches the map, so a hostile or oversized zone string cannot multiply keys — the
 * map is capped at 50 entries no matter what the caller sends.
 *
 * An empty refresh token falls back to the access token, so sessions with an empty refresh token do
 * not all collapse onto `sha256('')`.
 */
export function cacheKeyFor(session: Session, timeZone: string): string {
  return createHash('sha256')
    .update(session.refreshToken || session.accessToken)
    .update('\0')
    .update(timeZone)
    .digest('hex');
}

/**
 * A payload cached for this account, or null. The route consults it *before* reading YouTube, so a
 * repeat visit inside the cache window makes no provider call at all.
 */
export function cachedLibraryReport(cacheKey: string, now: number = Date.now()): ReportPayload | null {
  const entry = cache.get(cacheKey);
  if (entry === undefined) return null;
  if (entry.expiresAt <= now) {
    cache.delete(cacheKey);
    return null;
  }
  return entry.payload;
}

/** Tests only: the cache is process state and must not leak from one test into the next. */
export function resetLibraryReportCache(): void {
  cache.clear();
}

export interface LibraryReportOptions {
  /**
   * A hash of the session's credentials (never the credential), computed by the caller. Supplying it
   * turns the 24h cache on for that account; omitting it produces the report uncached.
   */
  cacheKey?: string;
  /** Warnings the adapter recorded, which the analysis layer cannot produce on its own. */
  warnings?: readonly AnalysisWarning[];
  /** Injected for tests, so cache expiry is checkable without stubbing the global clock. */
  now?: () => number;
}

function byCode(a: AnalysisWarning, b: AnalysisWarning): number {
  return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
}

/**
 * Analyze, generate, project — the same three steps `runDemoReport` takes, with the provenance the
 * visitor's own data requires. Never throws for a valid activity: `generateRoast` falls back to the
 * template when no key is configured.
 */
export async function runLibraryReport(
  activity: RawActivity,
  timeZone: string,
  options: LibraryReportOptions = {},
): Promise<ReportPayload> {
  const analysis = analyze({ activity, timeZone });

  // The prompt and the payload both read `analysis.warnings`, so the adapter's are merged in before
  // either runs: a caveat the writer is told about is a caveat the reader is told about.
  const merged: AnalysisResult =
    options.warnings === undefined || options.warnings.length === 0
      ? analysis
      : { ...analysis, warnings: [...analysis.warnings, ...options.warnings].sort(byCode) };

  const roast = await generateRoast(merged);
  const payload = buildReportPayload(merged, roast, LIVE_LABEL);

  if (options.cacheKey !== undefined) {
    const now = (options.now ?? Date.now)();
    cache.set(options.cacheKey, { payload, expiresAt: now + CACHE_TTL_MS });
    // Map iteration follows insertion order, so the first key is the oldest entry.
    while (cache.size > CACHE_MAX_ENTRIES) {
      const oldest = cache.keys().next();
      if (oldest.done === true) break;
      cache.delete(oldest.value);
    }
  }

  return payload;
}
