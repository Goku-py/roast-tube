/**
 * Brain-rot score and archetype selection.
 *
 * Both are deterministic functions of the `SignalSet`. A language model is never consulted here,
 * and nothing downstream may override the selection — the model's job (Phase 2) is to write prose
 * about the archetype it was handed.
 *
 * The score is entertainment. It is labelled as such in the UI, its weights are exported, and its
 * component breakdown is returned so the report can show how it was reached.
 */

import { MIN_ITEMS_FOR_ARCHETYPE, SCORE_CAPS, SCORE_COMPONENT_IDS, SCORE_WEIGHTS } from './config';
import { ARCHETYPES } from './types';
import type {
  ArchetypeId,
  ArchetypeMatch,
  BrainRotScore,
  KeywordBucketId,
  ScoreComponent,
  ScoreComponentId,
  SignalSet,
} from './types';
import { clamp, round } from './util';

/** Declaration order of `ARCHETYPES`. Used as the final tie-break so selection is stable. */
export const ARCHETYPE_ORDER = Object.keys(ARCHETYPES) as ArchetypeId[];

function normalize(raw: number, cap: number): number {
  return clamp(raw / cap, 0, 1);
}

/** Largest value in the list, or 0 when it is empty. A loop instead of `Math.max(...values)` so a
 * large number of distinct categories cannot throw `RangeError` on the call stack. */
function maxOrZero(values: number[]): number {
  let best = 0;
  for (const value of values) {
    if (value > best) best = value;
  }
  return best;
}

function keywordShare(signalSet: SignalSet, id: KeywordBucketId): number {
  return signalSet.keywords.find((bucket) => bucket.id === id)?.likedShare ?? 0;
}

function keywordSubscribedShare(signalSet: SignalSet, id: KeywordBucketId): number {
  return signalSet.keywords.find((bucket) => bucket.id === id)?.subscribedShare ?? 0;
}

function keywordLikedMatches(signalSet: SignalSet, id: KeywordBucketId): number {
  return signalSet.keywords.find((bucket) => bucket.id === id)?.likedMatchCount ?? 0;
}

// ---------------------------------------------------------------------------
// Presentation bands
// ---------------------------------------------------------------------------
// This module has no band mapping. Bands are presentation-only: `score-gauge.tsx` uses
// Mild / Moderate / Serious while `hero-preview.tsx` and `page.tsx` use Mild / Notable /
// Severe, and the two label sets disagree. Nothing here implements either set — a future
// unifier owns picking one label set and mapping scores to it.

/**
 * The raw measured value behind every score component.
 *
 * `categoryConcentration` deliberately ignores the uncategorised bucket: a snapshot where YouTube
 * did not report categories would otherwise look like extreme single-category focus, which is a
 * data artefact rather than a behaviour.
 */
export function componentInputs(signalSet: SignalSet): Record<ScoreComponentId, number> {
  const namedCategoryShares = signalSet.categories
    .filter((category) => category.categoryId !== null)
    .map((category) => category.likedShare);
  const topNamedCategoryShare = maxOrZero(namedCategoryShares);

  return {
    shortFormShare: signalSet.shortForm.share,
    lateNight: signalSet.lateNightShare,
    memeShare: keywordShare(signalSet, 'meme'),
    subscriptionVelocity: signalSet.velocity.maxIn24h,
    categoryConcentration: topNamedCategoryShare,
    obscurity: signalSet.obscurity.shareUnderThreshold,
    recencyLag: signalSet.recencyLag.shareOlderThanYear,
    collectionVolume: signalSet.counts.total,
  };
}

export function computeBrainRotScore(signalSet: SignalSet): BrainRotScore {
  const inputs = componentInputs(signalSet);
  const components: ScoreComponent[] = SCORE_COMPONENT_IDS.map((id) => {
    const raw = inputs[id];
    const weight = SCORE_WEIGHTS[id];
    const normalized = clamp(raw / SCORE_CAPS[id], 0, 1);
    return {
      id,
      weight,
      raw: round(raw),
      normalized: round(normalized),
      contribution: round(weight * normalized),
    };
  });

  const total = components.reduce((sum, component) => sum + component.contribution, 0);
  return {
    score: clamp(Math.round(total * 100), 0, 100),
    components,
  };
}

// ---------------------------------------------------------------------------
// Archetype rules
// ---------------------------------------------------------------------------

/**
 * A rule returns a claimable confidence in [0, 1], or 0 when its precondition is not met.
 *
 * The precondition is the point: an archetype is only claimable with enough evidence to back it,
 * so a sparse account cannot be labelled "The Ranked-Game Menace" on the strength of one match.
 * Rules are additive blends of `normalize(...)`-scaled signals and raw shares, and the result is
 * clamped to [0, 1] so a future rule cannot break the documented range.
 */
const ARCHETYPE_RULES: Record<ArchetypeId, (signalSet: SignalSet, c: Record<ScoreComponentId, number>) => number> = {
  'insufficient-data': (signalSet) =>
    signalSet.counts.total < MIN_ITEMS_FOR_ARCHETYPE ? 1 : 0,

  // Collects learning material on a scale that suggests the collecting is the hobby.
  'tutorial-hoarder': (signalSet) => {
    const likedMatches = keywordLikedMatches(signalSet, 'tutorial');
    const subscribedMatches =
      signalSet.keywords.find((bucket) => bucket.id === 'tutorial')?.subscribedMatchCount ?? 0;
    if (likedMatches < 3 && subscribedMatches < 3) return 0;
    return 0.6 * normalize(keywordShare(signalSet, 'tutorial'), 0.4) +
      0.4 * normalize(keywordSubscribedShare(signalSet, 'tutorial'), 0.4);
  },

  // Gaming titles plus a strong late-night signature.
  'ranked-menace': (signalSet, c) => {
    if (keywordLikedMatches(signalSet, 'gaming') < 3) return 0;
    return 0.7 * normalize(keywordShare(signalSet, 'gaming'), 0.4) + 0.3 * c.lateNight;
  },

  // Follows people who get things done, without the same appetite for doing.
  'productivity-procrastinator': (signalSet) => {
    const id: KeywordBucketId = 'self-improvement';
    const likedMatches = keywordLikedMatches(signalSet, id);
    const bucket = signalSet.keywords.find((entry) => entry.id === id);
    const subscribedMatches = bucket?.subscribedMatchCount ?? 0;
    if (likedMatches + subscribedMatches < 3) return 0;
    // The divergence term is the "without the appetite for doing" half of the claim, so it needs a
    // liked side to measure and a named category to measure it against.
    const maxDivergence =
      signalSet.counts.likedVideos === 0
        ? 0
        : maxOrZero(
            signalSet.categories
              .filter((category) => category.categoryId !== null)
              .map((category) => category.divergence),
          );
    return 0.5 * normalize(keywordShare(signalSet, id), 0.3) +
      0.3 * normalize(keywordSubscribedShare(signalSet, id), 0.3) +
      0.2 * normalize(maxDivergence, 0.4);
  },

  // Conspiracy titles, weighted toward the hours such content belongs to.
  'conspiracy-detective': (signalSet, c) => {
    if (keywordLikedMatches(signalSet, 'conspiracy') < 2) return 0;
    return 0.7 * normalize(keywordShare(signalSet, 'conspiracy'), 0.25) + 0.3 * c.lateNight;
  },

  'meme-curator': (signalSet, c) => {
    if (keywordLikedMatches(signalSet, 'meme') < 3) return 0;
    return 0.8 * normalize(keywordShare(signalSet, 'meme'), 0.35) + 0.2 * c.shortFormShare;
  },

  // Subscribes in bursts and gravitates to recent releases over older ones.
  'hype-cycle-hostage': (signalSet, c) => {
    if (signalSet.counts.subscriptions < 5 || signalSet.velocity.maxIn24h < 3) return 0;
    return 0.6 * normalize(c.subscriptionVelocity, SCORE_CAPS.subscriptionVelocity) +
    0.4 * (1 - c.recencyLag);
  },

  // Few channels, revisited; the back catalogue keeps winning.
  'comfort-loop': (signalSet, c) => {
    if (signalSet.counts.likedVideos < 8 || signalSet.concentration.topChannelShare < 0.25) return 0;
    return 0.6 * normalize(signalSet.concentration.topChannelShare, 0.6) + 0.4 * c.recencyLag;
  },

  // Flat baseline, so it wins exactly when nothing else is claimable.
  'balanced-viewer': () => 0.1,
};

export interface ArchetypeSelection {
  archetype: ArchetypeMatch;
  runnersUp: ArchetypeMatch[];
}

export function selectArchetype(signalSet: SignalSet): ArchetypeSelection {
  // Below the minimum there is nothing to claim, and this must not depend on which rule happens to
  // score highest: a rule can legitimately reach 1.0 on five items, and a tie would then hand the
  // account a confident label. So the thin case is decided before any rule is consulted.
  if (signalSet.counts.total < MIN_ITEMS_FOR_ARCHETYPE) {
    return {
      archetype: { id: 'insufficient-data', label: ARCHETYPES['insufficient-data'], score: 1 },
      runnersUp: [],
    };
  }

  const c = componentInputs(signalSet);
  const scored = ARCHETYPE_ORDER.map((id) => ({
    id,
    label: ARCHETYPES[id],
    score: round(clamp(ARCHETYPE_RULES[id](signalSet, c), 0, 1), 4),
  }));

  // Highest score wins; ties resolve to declaration order via the stable sort.
  const ranked = [...scored].sort((a, b) => b.score - a.score);
  const winner = ranked[0] ?? { id: 'insufficient-data' as ArchetypeId, label: ARCHETYPES['insufficient-data'], score: 0 };

  // With too little data, claiming runner-ups would be inventing a story.
  const runnersUp =
    winner.id === 'insufficient-data'
      ? []
      : ranked.slice(1).filter((entry) => entry.score > 0).slice(0, 2);

  return { archetype: winner, runnersUp };
}
