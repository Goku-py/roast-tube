/**
 * Frozen contracts for the analysis layer (Phase 1).
 *
 * Rules that these types exist to enforce:
 *  1. Every factual claim the app makes about a user is traceable to an `Evidence` record.
 *  2. Nothing in this layer may describe *consumption* (watching, watch time, completion).
 *     The YouTube Data API does not expose watch history, so the only signals available are
 *     *intent* signals: what the user liked, subscribed to, and saved into playlists.
 *  3. This module is pure. It performs no I/O, read no clock, and uses no randomness, so
 *     identical input always produces identical output.
 */

export type ISODateString = string;

/** Which YouTube endpoints contributed data. Mirrored into the UI as the "sources analysed" panel. */
export type DataSourceKey =
  | 'channel'
  | 'likes'
  | 'subscriptions'
  | 'playlists'
  | 'videos'
  | 'videoCategories';

export type DataSourceStatus = 'ok' | 'empty' | 'unavailable';

export interface DataSourceReport {
  source: DataSourceKey;
  status: DataSourceStatus;
  itemCount: number;
}

// ---------------------------------------------------------------------------
// Raw input — shaped like the YouTube Data API responses, already flattened
// into the fields this layer needs by the (not yet written) youtube/ layer.
// ---------------------------------------------------------------------------

export interface RawChannel {
  channelId: string;
  title: string;
  subscriberCount: number | null;
}

/** A video on the authenticated user's "liked videos" playlist, hydrated with `videos.list`. */
export interface RawLikedVideo {
  videoId: string;
  title: string;
  channelId: string;
  channelTitle: string;
  /** `videos.list` -> snippet.categoryId. null when the category was not resolvable. */
  categoryId: string | null;
  /** `videos.list` -> snippet.publishedAt. When the *video* was published. */
  videoPublishedAt: ISODateString;
  /** `playlistItems.list` -> snippet.publishedAt. When the *user liked* the video. */
  likedAt: ISODateString;
  /** `videos.list` -> contentDetails.duration, parsed from ISO-8601. */
  durationSeconds: number | null;
  /** `videos.list` -> statistics.viewCount. */
  viewCount: number | null;
  likeCount: number | null;
}

export interface RawSubscription {
  channelId: string;
  channelTitle: string;
  /**
   * The channel's dominant content category, resolved *upstream* by the youtube/ layer from the
   * channel's recent uploads. `subscriptions.list` does not return a category, so this is null
   * whenever that resolution was not performed or failed. Phase 1 treats it as a given input.
   */
  categoryId: string | null;
  /** `subscriptions.list` -> snippet.publishedAt. When the *user subscribed*. */
  subscribedAt: ISODateString;
}

export interface RawPlaylist {
  playlistId: string;
  title: string;
  itemCount: number;
  /** First page of item video ids, if fetched. */
  itemVideoIds: string[];
  itemTitles: string[];
}

export interface RawActivity {
  channel: RawChannel | null;
  likedVideos: RawLikedVideo[];
  subscriptions: RawSubscription[];
  playlists: RawPlaylist[];
  /** `videoCategories.list` id -> display name map. */
  categoryNames: Record<string, string>;
  /** When this snapshot was retrieved. The only clock this layer is allowed to use. */
  fetchedAt: ISODateString;
  sources: DataSourceReport[];
}

export interface AnalysisInput {
  activity: RawActivity;
  /** IANA timezone used for every local-time calculation (like-hour histograms). */
  timeZone: string;
}

// ---------------------------------------------------------------------------
// Evidence — the unit of traceability.
// ---------------------------------------------------------------------------

export type EvidenceKind =
  | 'volume'
  | 'category'
  | 'keyword'
  | 'timing'
  | 'duration'
  | 'obscurity'
  | 'recency'
  | 'velocity'
  | 'divergence'
  | 'concentration';

export interface Evidence {
  /** Stable, deterministic slug, e.g. `category-education`. Never a random id. */
  id: string;
  kind: EvidenceKind;
  /** Short human-readable statement of the fact. Safe to show to a model. */
  label: string;
  value: string | number;
}

// ---------------------------------------------------------------------------
// SignalSet — measured facts only. No scoring, no prose.
// ---------------------------------------------------------------------------

export interface CategorySignal {
  /** null for liked videos whose category was not resolvable. */
  categoryId: string | null;
  categoryName: string;
  likedCount: number;
  likedShare: number;
  subscribedCount: number;
  subscribedShare: number;
  /** subscribedShare - likedShare. Positive means "subscribes but does not like". */
  divergence: number;
}

export type KeywordBucketId =
  | 'tutorial'
  | 'gaming'
  | 'meme'
  | 'conspiracy'
  | 'finance'
  | 'self-improvement'
  | 'ambient'
  | 'news';

export interface KeywordBucketSignal {
  id: KeywordBucketId;
  label: string;
  /** Liked videos whose title matched, and their share of all liked videos. */
  likedMatchCount: number;
  likedShare: number;
  /** Subscribed channels whose title matched, and their share of all subscriptions. */
  subscribedMatchCount: number;
  subscribedShare: number;
  /** Up to 5 matched video titles, in input order. Evidence, not a summary. */
  sampleTitles: string[];
}

export interface HourSignal {
  hour: number;
  count: number;
  share: number;
}

export interface SignalSet {
  /** Copied from `activity.fetchedAt`. Keeps output reproducible. */
  generatedAt: ISODateString;
  timeZone: string;
  counts: {
    likedVideos: number;
    subscriptions: number;
    playlists: number;
    playlistItems: number;
    distinctLikedChannels: number;
    distinctCategories: number;
    /** likedVideos + subscriptions + playlists. Drives the "enough data?" decision. */
    total: number;
  };
  categories: CategorySignal[];
  keywords: KeywordBucketSignal[];
  /** Exactly 24 entries, index === local hour. */
  likeHours: HourSignal[];
  /** Share of likes made between 00:00 and 04:59 local time. */
  lateNightShare: number;
  peakLikeHour: number | null;
  shortForm: {
    thresholdSeconds: number;
    count: number;
    share: number;
    /** Denominator for `share`: likes whose duration was known. */
    denominator: number;
  };
  obscurity: {
    medianViewCount: number | null;
    countUnderThreshold: number;
    shareUnderThreshold: number;
    threshold: number;
    denominator: number;
  };
  recencyLag: {
    medianDays: number | null;
    countOlderThanYear: number;
    shareOlderThanYear: number;
    denominator: number;
  };
  velocity: {
    maxIn24h: number;
    maxIn7d: number;
    medianGapHours: number | null;
    activeDays: number;
    spanDays: number;
  };
  concentration: {
    topChannel: { channelId: string; channelTitle: string } | null;
    topChannelShare: number;
    herfindahl: number;
  };
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export type ScoreComponentId =
  | 'shortFormShare'
  | 'lateNight'
  | 'memeShare'
  | 'subscriptionVelocity'
  | 'categoryConcentration'
  | 'obscurity'
  | 'recencyLag'
  | 'collectionVolume';

export interface ScoreComponent {
  id: ScoreComponentId;
  weight: number;
  /** The measured value fed into this component (a share, or a count for velocity/volume). */
  raw: number;
  /** `raw` divided by its documented cap, clamped to [0, 1]. */
  normalized: number;
  /** weight * normalized. Sums to score/100. */
  contribution: number;
}

export interface BrainRotScore {
  /** Integer 0-100. Entertainment, not a measurement. */
  score: number;
  components: ScoreComponent[];
}

// ---------------------------------------------------------------------------
// Archetypes
// ---------------------------------------------------------------------------

/**
 * Frozen archetype ids. The backend selects one of these; a model may only write prose about
 * the selection it is given. Nothing downstream may invent a new archetype.
 */
export const ARCHETYPES = {
  'tutorial-hoarder': 'The Tutorial Hoarder',
  'ranked-menace': 'The Ranked-Game Menace',
  'productivity-procrastinator': 'The Productivity Procrastinator',
  'conspiracy-detective': 'The 2 AM Conspiracy Detective',
  'meme-curator': 'The Meme Curator',
  'hype-cycle-hostage': 'The Hype Cycle Hostage',
  'comfort-loop': 'The Comfort Loop Resident',
  'balanced-viewer': 'The Suspiciously Balanced Viewer',
  'insufficient-data': 'The Algorithm Has No Opinion Yet',
} as const;

export type ArchetypeId = keyof typeof ARCHETYPES;

export interface ArchetypeMatch {
  id: ArchetypeId;
  label: string;
  /** Rule-derived confidence in [0, 1]. Not a probability. */
  score: number;
}

// ---------------------------------------------------------------------------
// Red flags
// ---------------------------------------------------------------------------

export interface RedFlag {
  id: string;
  title: string;
  detail: string;
  /** Non-empty. Every id must exist in `AnalysisResult.evidence`. */
  evidenceIds: string[];
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------

export type AnalysisWarningCode =
  | 'invalid-time-zone'
  | 'invalid-fetched-at'
  | 'invalid-liked-date'
  | 'invalid-subscribed-date'
  | 'invalid-video-date'
  | 'duplicate-liked-video'
  | 'duplicate-subscription'
  | 'missing-liked-video-id'
  | 'missing-subscription-id'
  | 'missing-playlist-id'
  | 'missing-category'
  | 'invalid-duration'
  | 'invalid-view-count'
  | 'future-timestamp'
  | 'likes-may-be-incomplete'
  | 'sparse-data';

export interface AnalysisWarning {
  code: AnalysisWarningCode;
  message: string;
  /** How many records triggered it. 0 when it is a global caveat. */
  affected: number;
}

export interface AnalysisResult {
  signalSet: SignalSet;
  evidence: Evidence[];
  score: BrainRotScore;
  archetype: ArchetypeMatch;
  archetypeRunnersUp: ArchetypeMatch[];
  redFlags: RedFlag[];
  sources: DataSourceReport[];
  warnings: AnalysisWarning[];
  /** 'low' when there is too little data for the report to mean much. */
  confidence: 'high' | 'medium' | 'low';
}
