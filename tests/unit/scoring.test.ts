/**
 * Scoring tests: the arithmetic itself, plus the properties that must hold for any input.
 *
 * The properties matter more than the numbers here. A weight change is a product decision; a score
 * that escapes [0, 100] is a bug.
 */

import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_ORDER,
  componentInputs,
  computeBrainRotScore,
  selectArchetype,
} from '../../src/lib/analysis/scoring';
import { analyze } from '../../src/lib/analysis/index';
import { ARCHETYPES } from '../../src/lib/analysis/types';
import { SCORE_CAPS, SCORE_COMPONENT_IDS, SCORE_WEIGHTS } from '../../src/lib/analysis/config';
import { FIXTURES, FIXTURES_BY_NAME } from '../fixtures/synthetic';
import { ADVERSARIAL_CASES, AdversarialFixtures } from '../fixtures/adversarial';
import type { SignalSet } from '../../src/lib/analysis/types';

const signalSetFor = (fixture: (typeof FIXTURES)[number]): SignalSet =>
  analyze({ activity: fixture.activity, timeZone: fixture.timeZone }).signalSet;

const ALL_SIGNAL_SETS: SignalSet[] = [
  ...FIXTURES.map(signalSetFor),
  ...ADVERSARIAL_CASES.map((testCase) => analyze(testCase.input).signalSet),
];

describe('weights and caps', () => {
  it('has weights that sum to exactly one', () => {
    const total = SCORE_COMPONENT_IDS.reduce((sum, id) => sum + SCORE_WEIGHTS[id], 0);
    expect(total).toBeCloseTo(1, 10);
  });

  it('gives every weighted component a positive cap', () => {
    for (const id of SCORE_COMPONENT_IDS) {
      expect(SCORE_CAPS[id], `cap for ${id}`).toBeGreaterThan(0);
      expect(SCORE_WEIGHTS[id], `weight for ${id}`).toBeGreaterThan(0);
    }
  });

  it('covers every component id exactly once', () => {
    expect(new Set(SCORE_COMPONENT_IDS).size).toBe(SCORE_COMPONENT_IDS.length);
  });
});

describe('components', () => {
  it('reports raw, normalized and weighted contribution consistently for every fixture', () => {
    for (const fixture of FIXTURES) {
      const signalSet = signalSetFor(fixture);
      const inputs = componentInputs(signalSet);
      const { components } = computeBrainRotScore(signalSet);

      expect(components.map((c) => c.id), fixture.name).toEqual([...SCORE_COMPONENT_IDS]);

      for (const component of components) {
        const expectedNormalized = Math.min(Math.max(inputs[component.id] / SCORE_CAPS[component.id], 0), 1);
        expect(component.weight, `${fixture.name}:${component.id}`).toBe(SCORE_WEIGHTS[component.id]);
        expect(component.raw, `${fixture.name}:${component.id}`).toBeCloseTo(inputs[component.id], 3);
        expect(component.normalized, `${fixture.name}:${component.id}`).toBeCloseTo(expectedNormalized, 3);
        expect(
          component.contribution,
          `${fixture.name}:${component.id}`,
        ).toBeCloseTo(component.weight * expectedNormalized, 4);
      }
    }
  });

  it('derives the published score from the sum of its components', () => {
    for (const fixture of FIXTURES) {
      const { score, components } = computeBrainRotScore(signalSetFor(fixture));
      const sum = components.reduce((total, component) => total + component.contribution, 0);
      expect(score, fixture.name).toBe(Math.round(sum * 100));
    }
  });

  it('excludes uncategorised videos from category concentration', () => {
    // A snapshot where the API returned no categories would otherwise look like total focus.
    const signalSet = signalSetFor(FIXTURES_BY_NAME.sparse);
    const withCategory = componentInputs(signalSet).categoryConcentration;

    const stripped: SignalSet = {
      ...signalSet,
      categories: signalSet.categories.map((category) => ({
        ...category,
        categoryId: null,
        categoryName: 'Uncategorised',
      })),
    };

    expect(componentInputs(stripped).categoryConcentration).toBe(0);
    expect(withCategory).toBeGreaterThan(0);
  });
});

describe('score boundaries', () => {
  it('always reports an integer in [0, 100]', () => {
    for (const signalSet of ALL_SIGNAL_SETS) {
      const { score } = computeBrainRotScore(signalSet);
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  it('scores a valid-but-empty account at exactly zero', () => {
    expect(analyze({ activity: AdversarialFixtures.EMPTY_ACTIVITY, timeZone: 'UTC' }).score.score).toBe(0);
  });

  it('never falls when short-form share rises, holding everything else fixed', () => {
    const fixture = FIXTURES_BY_NAME.productivityProcrastinator;
    const withShorts = (count: number) => {
      const likedVideos = fixture.activity.likedVideos.map((video, index) =>
        index < count ? { ...video, durationSeconds: 20 } : { ...video, durationSeconds: 2400 },
      );
      return analyze({ activity: { ...fixture.activity, likedVideos }, timeZone: 'UTC' }).score.score;
    };

    const scores = Array.from({ length: 25 }, (_, count) => withShorts(count));
    for (let index = 1; index < scores.length; index += 1) {
      expect(scores[index]!, `count ${index}`).toBeGreaterThanOrEqual(scores[index - 1]!);
    }
    expect(scores.at(-1)!).toBeGreaterThan(scores[0]!);
  });

  it('saturates at the cap instead of exceeding it', () => {
    const signalSet = signalSetFor(FIXTURES_BY_NAME.productivityProcrastinator);
    const doubled: SignalSet = {
      ...signalSet,
      shortForm: { ...signalSet.shortForm, share: SCORE_CAPS.shortFormShare * 10 },
    };

    const component = computeBrainRotScore(doubled).components.find((c) => c.id === 'shortFormShare');
    expect(component?.normalized).toBe(1);
    expect(component?.contribution).toBe(SCORE_WEIGHTS.shortFormShare);
  });
});

describe('archetype selection', () => {
  it('exposes every archetype in a frozen declaration order', () => {
    expect(ARCHETYPE_ORDER).toEqual(Object.keys(ARCHETYPES));
    expect(ARCHETYPE_ORDER).toHaveLength(9);
  });

  it('keeps every archetype score inside [0, 1] — the documented contract', () => {
    for (const signalSet of ALL_SIGNAL_SETS) {
      const selection = selectArchetype(signalSet);
      expect(selection.archetype.score).toBeGreaterThanOrEqual(0);
      expect(selection.archetype.score).toBeLessThanOrEqual(1);
      for (const runnerUp of selection.runnersUp) {
        expect(runnerUp.score).toBeLessThanOrEqual(selection.archetype.score);
        expect(runnerUp.score).toBeGreaterThan(0);
      }
    }
  });

  it('refuses to name an archetype below the minimum item count', () => {
    // Nine gaming likes is a strong ranked-menace signal, but not enough to make the claim.
    const fixture = FIXTURES_BY_NAME.rankedMenace;
    const activity = { ...fixture.activity, likedVideos: fixture.activity.likedVideos.slice(0, 9), subscriptions: [] };
    const result = analyze({ activity, timeZone: 'UTC' });

    expect(result.signalSet.counts.total).toBeLessThan(10);
    expect(result.archetype.id).toBe('insufficient-data');
  });

  it('claims no runner-ups when the data is too thin', () => {
    const selection = selectArchetype(signalSetFor(FIXTURES_BY_NAME.sparse));
    expect(selection.archetype.id).toBe('insufficient-data');
    expect(selection.runnersUp).toEqual([]);
  });

  it('withholds the archetype even when a rule scores a full one below the minimum', () => {
    // Regression: three tutorial likes and three tutorial subscriptions are both a 100% share, so
    // tutorial-hoarder reaches 1.0 and would win a tie against insufficient-data by declaration
    // order. Six items is not enough to label anyone, whatever the rule scores.
    const tutorialLike = {
      videoId: 'tiny-1',
      title: 'a tutorial for beginners',
      channelId: 'tiny-channel',
      channelTitle: 'Code Academy',
      categoryId: '27',
      videoPublishedAt: '2025-01-01T00:00:00.000Z',
      likedAt: '2025-01-02T00:00:00.000Z',
      durationSeconds: 600,
      viewCount: 50_000,
      likeCount: 10,
    };
    const activity = {
      channel: null,
      likedVideos: ['tiny-1', 'tiny-2', 'tiny-3'].map((videoId) => ({ ...tutorialLike, videoId })),
      subscriptions: ['tiny-s1', 'tiny-s2', 'tiny-s3'].map((channelId) => ({
        channelId,
        channelTitle: 'Code Academy',
        categoryId: '27',
        subscribedAt: '2025-02-01T00:00:00.000Z',
      })),
      playlists: [],
      categoryNames: { '27': 'Education' },
      fetchedAt: '2025-08-01T00:00:00.000Z',
      sources: [],
    };

    const result = analyze({ activity, timeZone: 'UTC' });
    const selection = selectArchetype(result.signalSet);

    // The rule really does reach 1.0 on these inputs (0.6*1 + 0.4*1); the minimum is what stops it
    // from being reported, so this test fails if the tie-break ever regresses.
    const tutorial = result.signalSet.keywords.find((bucket) => bucket.id === 'tutorial');
    expect(tutorial?.likedMatchCount).toBe(3);
    expect(tutorial?.likedShare).toBe(1);
    expect(tutorial?.subscribedMatchCount).toBe(3);
    expect(tutorial?.subscribedShare).toBe(1);
    expect(result.signalSet.counts.total).toBe(6);

    expect(selection.archetype.id).toBe('insufficient-data');
    expect(selection.runnersUp).toEqual([]);
    expect(result.redFlags).toEqual([]);
  });

  it('falls back to the flat baseline when no specific archetype is claimable', () => {
    const selection = selectArchetype(analyze({ activity: AdversarialFixtures.ALL_SHORTS, timeZone: 'UTC' }).signalSet);
    expect(selection.archetype.id).toBe('balanced-viewer');
  });

  it('is deterministic across repeated calls', () => {
    for (const signalSet of ALL_SIGNAL_SETS) {
      expect(JSON.stringify(selectArchetype(signalSet))).toBe(JSON.stringify(selectArchetype(signalSet)));
    }
  });

  it('orders runner-ups by score', () => {
    const { runnersUp } = selectArchetype(signalSetFor(FIXTURES_BY_NAME.productivityProcrastinator));
    expect(runnersUp.map((r) => r.id)).toEqual(['meme-curator', 'hype-cycle-hostage']);
  });
});
