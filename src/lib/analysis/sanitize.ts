/**
 * Record-level sanitizing.
 *
 * Everything here exists so that garbage input produces a smaller-but-valid `SanitizedActivity`
 * plus an explicit warning, instead of throwing or silently inventing data. Any record we cannot
 * read is dropped from the metrics that depend on the unreadable field, and the drop is counted.
 */

import type {
  AnalysisWarning,
  AnalysisWarningCode,
  DataSourceKey,
  DataSourceReport,
  DataSourceStatus,
  RawActivity,
} from './types';

export interface SanitizedLike {
  videoId: string;
  title: string;
  channelId: string;
  channelTitle: string;
  categoryId: string | null;
  videoPublishedAtMs: number | null;
  likedAtMs: number | null;
  durationSeconds: number | null;
  viewCount: number | null;
}

export interface SanitizedSubscription {
  channelId: string;
  channelTitle: string;
  categoryId: string | null;
  subscribedAtMs: number | null;
}

export interface SanitizedPlaylist {
  playlistId: string;
  title: string;
  itemCount: number;
}

export interface SanitizedActivity {
  channelTitle: string | null;
  channelId: string | null;
  likes: SanitizedLike[];
  subscriptions: SanitizedSubscription[];
  playlists: SanitizedPlaylist[];
  categoryNames: Map<string, string>;
  /** Parsed `activity.fetchedAt`, or null when it was unreadable. */
  fetchedAtMs: number | null;
  sources: DataSourceReport[];
  warnings: AnalysisWarning[];
}

// ---------------------------------------------------------------------------
// Primitive coercion. None of these throw, whatever they are handed.
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** C0/C1 controls, bidi overrides and isolates, zero-width marks and the BOM are stripped; newlines
 * collapse to a space. Applied at the `asString`/`asNonEmptyString` boundary so `title`,
 * `channelTitle` and `categoryId` can never smuggle control characters into metrics, evidence or
 * prompts. */
const DIRTY_CHAR_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200d\u202a-\u202e\u2066-\u2069\ufeff]/g;

function cleanString(value: string): string {
  return value.replace(DIRTY_CHAR_RE, (ch) => (ch === '\n' || ch === '\r' ? ' ' : ''));
}

function asString(value: unknown): string {
  return typeof value === 'string' ? cleanString(value).trim() : '';
}

function asNonEmptyString(value: unknown): string | null {
  const s = asString(value);
  return s.length > 0 ? s : null;
}

/**
 * Numbers arrive from JSON (already numbers) or from API string fields. An empty or whitespace-only
 * string must not become `0`: a missing duration would be misread as a Short and a missing view
 * count as obscure, turning "unknown" into a fabricated measurement.
 */
function coerceNumeric(value: unknown): number | null {
  const n = typeof value === 'string' ? (value.trim() === '' ? NaN : Number(value)) : value;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

function asCount(value: unknown, fallback: number): number {
  return coerceNumeric(value) ?? fallback;
}

function asOptionalCount(value: unknown): number | null {
  return coerceNumeric(value);
}

/** Only an explicit ISO shape is accepted, and a time component must carry its own offset. An
 * offset-less timestamp is read in the runtime's local zone, so the same input would land in
 * different hour buckets on different machines. Every real YouTube timestamp carries one; anything
 * else is reported as unparseable rather than order-of-machine. */
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2}))?$/;

export function parseDateMs(value: unknown): number | null {
  const s = asString(value);
  if (s.length === 0 || !ISO_WITH_OFFSET.test(s)) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// ---------------------------------------------------------------------------
// Warning accumulator — deduplicates by code and counts affected records.
// ---------------------------------------------------------------------------

class WarningLog {
  private readonly entries = new Map<AnalysisWarningCode, { message: string; affected: number }>();

  add(code: AnalysisWarningCode, message: string, affected = 0): void {
    const existing = this.entries.get(code);
    if (existing) {
      existing.affected += affected;
      return;
    }
    this.entries.set(code, { message, affected });
  }

  has(code: AnalysisWarningCode): boolean {
    return this.entries.has(code);
  }

  toArray(): AnalysisWarning[] {
    // Sorted by code so output is stable regardless of insertion order.
    return [...this.entries.entries()]
      .map(([code, value]) => ({ code, message: value.message, affected: value.affected }))
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  }
}

// ---------------------------------------------------------------------------

const VALID_SOURCES: readonly DataSourceKey[] = [
  'channel',
  'likes',
  'subscriptions',
  'playlists',
  'videos',
  'videoCategories',
];

function coerceSources(
  raw: unknown,
  derived: Record<DataSourceKey, number>,
): DataSourceReport[] {
  const entries = asArray(raw)
    .map((entry) => {
      const record = asRecord(entry);
      if (!record) return null;
      const source = asString(record['source']) as DataSourceKey;
      if (!VALID_SOURCES.includes(source)) return null;
      const rawStatus = asString(record['status']);
      const status: DataSourceStatus =
        rawStatus === 'ok' ||
        rawStatus === 'empty' ||
        rawStatus === 'unavailable' ||
        rawStatus === 'truncated'
          ? rawStatus
          : 'ok';
      return { source, status, itemCount: asCount(record['itemCount'], 0) } satisfies DataSourceReport;
    })
    .filter((entry): entry is DataSourceReport => entry !== null);

  if (entries.length > 0) {
    return entries.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  }

  // No usable source report was supplied: derive one from the record counts we actually received.
  return VALID_SOURCES.map((source) => {
    const itemCount = derived[source];
    return { source, status: itemCount > 0 ? 'ok' : 'empty', itemCount } satisfies DataSourceReport;
  });
}

/**
 * Convert loosely-shaped raw activity into a strict, metrics-ready structure.
 * Never throws. Always returns a usable object, even for `null` input.
 */
export function sanitizeActivity(input: unknown): SanitizedActivity {
  const warnings = new WarningLog();
  const activity = (asRecord(input) ?? {}) as Partial<RawActivity>;

  // -- channel -------------------------------------------------------------
  const rawChannel = asRecord(activity.channel);
  const channelTitle = rawChannel ? asNonEmptyString(rawChannel['title']) : null;
  const channelId = rawChannel ? asNonEmptyString(rawChannel['channelId']) : null;

  // -- liked videos --------------------------------------------------------
  const likes: SanitizedLike[] = [];
  const seenVideoIds = new Set<string>();
  for (const entry of asArray(activity.likedVideos)) {
    const record = asRecord(entry);
    if (!record) continue;

    const videoId = asNonEmptyString(record['videoId']);
    if (!videoId) {
      warnings.add('missing-liked-video-id', 'One liked video arrived with no id, so it was skipped.', 1);
      continue;
    }
    if (seenVideoIds.has(videoId)) {
      warnings.add(
        'duplicate-liked-video',
        'The same liked video showed up twice; we counted it once.',
        1,
      );
      continue;
    }
    seenVideoIds.add(videoId);

    const categoryId = asNonEmptyString(record['categoryId']);
    if (!categoryId) {
      warnings.add('missing-category', 'Some liked videos had no category we could read, so they went into the Uncategorised pile.', 1);
    }

    const likedAtMs = parseDateMs(record['likedAt']);
    if (likedAtMs === null) {
      warnings.add(
        'invalid-liked-date',
        'Some liked videos had a like date we could not read, so they were left out of the timing counts.',
        1,
      );
    }

    const videoPublishedAtMs = parseDateMs(record['videoPublishedAt']);
    if (videoPublishedAtMs === null) {
      warnings.add(
        'invalid-video-date',
        'Some liked videos had a publish date we could not read, so they were left out of the age counts.',
        1,
      );
    }

    const rawDuration = record['durationSeconds'];
    const durationSeconds = rawDuration === null || rawDuration === undefined ? null : asOptionalCount(rawDuration);
    if (rawDuration !== null && rawDuration !== undefined && durationSeconds === null) {
      warnings.add('invalid-duration', 'Some liked videos had a length we could not read.', 1);
    }

    const rawViews = record['viewCount'];
    const viewCount = rawViews === null || rawViews === undefined ? null : asOptionalCount(rawViews);
    if (rawViews !== null && rawViews !== undefined && viewCount === null) {
      warnings.add('invalid-view-count', 'Some liked videos had a view count we could not read.', 1);
    }

    likes.push({
      videoId,
      title: asString(record['title']),
      channelId: asString(record['channelId']),
      channelTitle: asString(record['channelTitle']),
      categoryId,
      videoPublishedAtMs,
      likedAtMs,
      durationSeconds,
      viewCount,
    });
  }

  // -- subscriptions -------------------------------------------------------
  const subscriptions: SanitizedSubscription[] = [];
  const seenChannelIds = new Set<string>();
  for (const entry of asArray(activity.subscriptions)) {
    const record = asRecord(entry);
    if (!record) continue;

    const subChannelId = asNonEmptyString(record['channelId']);
    if (!subChannelId) {
      warnings.add('missing-subscription-id', 'One subscription arrived with no channel id, so it was skipped.', 1);
      continue;
    }
    if (seenChannelIds.has(subChannelId)) {
      warnings.add(
        'duplicate-subscription',
        'The same channel showed up twice in your subscriptions; we counted it once.',
        1,
      );
      continue;
    }
    seenChannelIds.add(subChannelId);

    const subscribedAtMs = parseDateMs(record['subscribedAt']);
    if (subscribedAtMs === null) {
      warnings.add(
        'invalid-subscribed-date',
        'Some subscriptions had a date we could not read, so they were left out of the subscription timing.',
        1,
      );
    }

    subscriptions.push({
      channelId: subChannelId,
      channelTitle: asString(record['channelTitle']),
      categoryId: asNonEmptyString(record['categoryId']),
      subscribedAtMs,
    });
  }

  // -- playlists -----------------------------------------------------------
  const playlists: SanitizedPlaylist[] = [];
  const seenPlaylistIds = new Set<string>();
  for (const entry of asArray(activity.playlists)) {
    const record = asRecord(entry);
    if (!record) continue;

    const playlistId = asNonEmptyString(record['playlistId']);
    if (!playlistId) {
      warnings.add('missing-playlist-id', 'One playlist arrived with no id, so it was skipped.', 1);
      continue;
    }
    if (seenPlaylistIds.has(playlistId)) continue;
    seenPlaylistIds.add(playlistId);

    playlists.push({
      playlistId,
      title: asString(record['title']),
      // `itemCount` is the only count the API reports, and the adapter does not page playlist contents,
      // so the declared total is passed through verbatim — never inflated, never shrunk to a page size.
      // Bound to a safe integer so any sum of playlist totals stays finite and serializable: two
      // playlists at 1e308 would otherwise add to Infinity, which JSON serializes as `null`.
      itemCount: Math.min(asCount(record['itemCount'], 0), Number.MAX_SAFE_INTEGER),
    });
  }

  // -- category names ------------------------------------------------------
  const categoryNames = new Map<string, string>();
  const rawCategoryNames = asRecord(activity.categoryNames);
  if (rawCategoryNames) {
    for (const [key, value] of Object.entries(rawCategoryNames)) {
      const name = asString(value);
      const id = asString(key);
      if (id.length > 0 && name.length > 0) categoryNames.set(id, name);
    }
  }

  // -- provenance ----------------------------------------------------------
  const fetchedAtMs = parseDateMs(activity.fetchedAt);
  if (fetchedAtMs === null) {
    warnings.add(
      'invalid-fetched-at',
      'We could not read when this snapshot was taken, so its timestamp is missing.',
      0,
    );
  }

  const sources = coerceSources(activity.sources, {
    channel: channelId ? 1 : 0,
    likes: likes.length,
    subscriptions: subscriptions.length,
    playlists: playlists.length,
    videos: likes.length,
    videoCategories: categoryNames.size,
  });

  // A like date in the future is inconsistent input. Kept (it is what the API reported) but flagged.
  const futureCount = fetchedAtMs === null
    ? 0
    : [...likes.map((l) => l.likedAtMs), ...subscriptions.map((s) => s.subscribedAtMs)].filter(
        (ms) => ms !== null && ms > fetchedAtMs,
      ).length;
  if (futureCount > 0) {
    warnings.add(
      'future-timestamp',
      'Some records are dated after the snapshot itself was taken, which should not be possible.',
      futureCount,
    );
  }

  return {
    channelTitle,
    channelId,
    likes,
    subscriptions,
    playlists,
    categoryNames,
    fetchedAtMs,
    sources,
    warnings: warnings.toArray(),
  };
}
