/**
 * All tunables for the analysis layer, in one place.
 *
 * Weights and caps encode product taste, not science. They are exported so the report UI can show
 * the breakdown and so tests can assert on them. Changing a weight changes every score, so
 * `SCORE_WEIGHTS` is versioned through `Report.promptVersion` upstream.
 */

import type { KeywordBucketId, ScoreComponentId } from './types';

/**
 * Brain-rot score weights. MUST sum to 1. Asserted in tests.
 *
 * The score is explicitly labelled entertainment in the UI, never a measurement.
 */
export const SCORE_WEIGHTS: Record<ScoreComponentId, number> = {
  shortFormShare: 0.2,
  lateNight: 0.15,
  categoryConcentration: 0.15,
  memeShare: 0.12,
  subscriptionVelocity: 0.12,
  collectionVolume: 0.1,
  obscurity: 0.08,
  recencyLag: 0.08,
} as const;

/**
 * The value at which a component is considered "maxed out" and maps to a normalized score of 1.
 * `normalized = clamp(raw / cap, 0, 1)`.
 *
 * Shares use 1 (all of them) unless noted. Counts use the count at which the signal stops being
 * informative — the 12th subscription in one day says more than the 11th did.
 */
export const SCORE_CAPS: Record<ScoreComponentId, number> = {
  /** 80% of likes being Shorts is as bad as it gets. */
  shortFormShare: 0.8,
  /** 50% of likes landing between midnight and 5am. */
  lateNight: 0.5,
  /** 40% of likes matching the meme lexicon. */
  memeShare: 0.4,
  /** 12 subscriptions in a single 24h window. */
  subscriptionVelocity: 12,
  /** A single category taking 70% of likes. */
  categoryConcentration: 0.7,
  /** 70% of liked videos having under 10k views. */
  obscurity: 0.7,
  /** 60% of likes being on videos over a year old at like time. */
  recencyLag: 0.6,
  /** 300 combined items (likes + subscriptions + playlists). */
  collectionVolume: 300,
} as const;

/** Number of score components whose weighted contributions must sum to the score. */
export const SCORE_COMPONENT_IDS = Object.keys(SCORE_WEIGHTS) as ScoreComponentId[];

// ---------------------------------------------------------------------------
// Signal thresholds
// ---------------------------------------------------------------------------

/** A "Short". YouTube's own cut-off for the Shorts shelf. */
export const SHORT_FORM_MAX_SECONDS = 60;

/** A liked video under this view count is "obscure". */
export const OBSCURE_VIEW_THRESHOLD = 10_000;

/** Local hours [0, 5) count as late night. */
export const LATE_NIGHT_START_HOUR = 0;
export const LATE_NIGHT_END_HOUR = 5;

/** Age of the video at like time, above which it counts as "old content". */
export const OLD_CONTENT_DAYS = 365;

/** Below this many combined items, the report is labelled low-confidence. */
export const MIN_ITEMS_FOR_CONFIDENCE = 10;

/** At or above this many combined items, the report is labelled high-confidence. */
export const MIN_ITEMS_FOR_HIGH_CONFIDENCE = 40;

/**
 * Below this many combined items no archetype and no red flags are claimed, so the report says
 * `insufficient-data` rather than reading tea leaves.
 */
export const MIN_ITEMS_FOR_ARCHETYPE = 10;

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;

// ---------------------------------------------------------------------------
// Red-flag thresholds. A rule that does not clear its threshold emits nothing.
// ---------------------------------------------------------------------------

export const RED_FLAG_THRESHOLDS = {
  /** Subscribes to a category far more than they like it. */
  divergenceMinSubscribedShare: 0.15,
  divergenceMinSubscribedCount: 3,
  divergenceMinGap: 0.2,

  tutorialHoardMinShare: 0.2,
  tutorialHoardMinMatches: 3,

  lateNightMinShare: 0.25,
  lateNightMinCount: 6,

  velocitySpikeMinIn24h: 8,

  shortFormMinShare: 0.4,
  shortFormMinCount: 8,

  obscurityMinShare: 0.5,
  obscurityMinCount: 5,

  concentrationMinShare: 0.4,
  concentrationMinLikes: 8,

  categoryTunnelMinShare: 0.5,
  categoryTunnelMinLikes: 8,

  oldContentMinShare: 0.4,
  oldContentMinCount: 8,

  memeMinShare: 0.3,
  memeMinCount: 5,

  /**
   * Follows a channel and has never liked a single video from it.
   *
   * Calibrated against the live recording of 2026-10-17: 134 of 150 subscription records were dead,
   * a share of 0.893. That makes 0.5 a floor rather than a tuned boundary — with one account measured
   * there is no baseline to tune against — and the count floor is what stops a small account from
   * firing on a single dead subscription.
   */
  deadSubscriptionMinShare: 0.5,
  deadSubscriptionMinCount: 10,
} as const;

// ---------------------------------------------------------------------------
// Keyword lexicon
// ---------------------------------------------------------------------------

/**
 * Deterministic regex lexicons. No embeddings, no model calls — bucket membership is inspectable
 * and reproducible, which is the whole point.
 *
 * Matching is multi-label: a title may match several buckets. Shares are therefore computed
 * per-bucket over all liked videos and do not sum to 1.
 *
 * Membership means "the title *mentions* the topic", which is all a title can tell us. It is never
 * evidence that the user watched anything.
 */
export const KEYWORD_BUCKETS: ReadonlyArray<{
  id: KeywordBucketId;
  label: string;
  pattern: RegExp;
}> = [
  {
    id: 'tutorial',
    label: 'tutorials and how-to',
    pattern:
      /\b(tutorial|how ?to|crash course|beginners?|for beginners|explained|guide|learn|lesson|course|bootcamp|walkthrough|deep dive|from scratch|roadmap)\b/i,
  },
  {
    id: 'gaming',
    label: 'gaming',
    pattern:
      /\b(gameplay|let'?s play|ranked|esports?|speedrun|fps|valorant|minecraft|roblox|fortnite|gta|elden ring|boss fight|no damage|clutch|nerf|meta build)\b/i,
  },
  {
    id: 'meme',
    label: 'memes and shitposts',
    pattern:
      /\b(memes?|meme compilation|shitpost|dank|cursed|compilation|funny moments|fails?|brainrot|brain rot)\b/i,
  },
  {
    id: 'conspiracy',
    label: 'conspiracy and the unexplained',
    pattern:
      /\b(conspirac(y|ies)|declassified|uap|ufo|illuminati|simulation theory|redacted|they don'?t want you|hidden history|cover ?up|secret files)\b/i,
  },
  {
    id: 'finance',
    label: 'money and markets',
    pattern:
      /\b(crypto|bitcoin|ethereum|stocks?|stock market|invest(ing|ment|or)?|portfolio|passive income|dropship(ing)?|side hustle|tax)\b/i,
  },
  {
    id: 'self-improvement',
    label: 'productivity and self-improvement',
    pattern:
      /\b(discipline|motivation|habit|morning routine|mindset|grind|productivity|dopamine|stoic|self[- ]improvement|5 ?am|deep work)\b/i,
  },
  {
    id: 'ambient',
    label: 'ambient, lofi and relaxation',
    pattern: /\b(asmr|lofi|lo[- ]fi|rain sounds|ambience|ambient|relax(ing|ation)?|sleep|study with me|white noise)\b/i,
  },
  {
    id: 'news',
    label: 'news and politics',
    pattern: /\b(news|election|geopolitic(s|al)?|politics|breaking|current events|panel discussion)\b/i,
  },
];

/** Channel-title lexicons used to bucket *subscriptions*, where there is no video title to read. */
export const SUBSCRIPTION_CHANNEL_PATTERNS: Record<KeywordBucketId, RegExp> = {
  // No trailing word boundary: channel names concatenate words ("CodeWithAna", "DevToolkit").
  tutorial: /\b(academy|tutorials?|coding|code|develop\w*|dev|learn\w*|school|course\w*|university|bootcamp|labs?)/i,
  gaming: /\b(gaming|gameplay|plays?|esports|clips|gg)\b/i,
  meme: /\b(memes?|shitpost|dank|clips daily|daily dose)\b/i,
  conspiracy: /\b(conspiracy|conspiracies|paranormal|unexplained|truth|awake)\b/i,
  finance: /\b(finance|invest(ing)?|money|markets?|crypto|stocks?|wealth)\b/i,
  'self-improvement': /\b(motivation|mindset|productivity|discipline|self improvement|stoic)\b/i,
  ambient: /\b(asmr|lofi|lo[- ]fi|ambient|chill|sleep|relax)\b/i,
  news: /\b(news|politics|report|daily|network|times|post)\b/i,
};

/**
 * Language that would assert consumption we cannot observe. The YouTube Data API exposes no watch
 * history, so any of these in generated output is a fabrication.
 *
 * Enforced by tests over this layer's output today, and intended for the prompt template and model
 * output validation in Phase 2.
 */
export const CONSUMPTION_LANGUAGE: readonly string[] = [
  'watch history',
  'watched',
  'watching',
  'you watch',
  'watch time',
  'screen time',
  'how long you',
  'binge',
  'binged',
  'completed',
  'finished',
  'unfinished',
  'rewatched',
  'consumed',
  'consumption',
  'addicted',
  'addiction',
] as const;
