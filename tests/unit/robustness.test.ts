/**
 * Adversarial-input tests.
 *
 * `analyze` accepts `unknown` and this file feeds it null, primitives, arrays, wrong-typed leaves,
 * duplicate ids, unparseable dates and hostile numbers. The contract is narrow: never throw, always
 * return a well-formed result, and never report a statistic the data cannot support.
 */

import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import { ARCHETYPES } from '../../src/lib/analysis/types';
import type { AnalysisResult } from '../../src/lib/analysis/types';
import { ADVERSARIAL_CASES, AdversarialFixtures } from '../fixtures/adversarial';

const CONFIDENCE_LEVELS = ['low', 'medium', 'high'];

/** Well-formed liked-video records with every measurement present, for building targeted inputs. */
function likeRecords(prefix: string, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    videoId: `${prefix}-${index}`,
    title: `a measurement numbered ${index}`,
    channelId: `${prefix}-channel-${index}`,
    channelTitle: `Channel ${index}`,
    categoryId: '24',
    videoPublishedAt: '2025-01-01T00:00:00.000Z',
    likedAt: '2025-01-02T00:00:00.000Z',
    durationSeconds: 600,
    viewCount: 50_000,
    likeCount: 10,
  }));
}

/** Walks a result looking for NaN or Infinity, which JSON trunks would silently turn into null. */
function findNonFiniteNumbers(value: unknown, path = '$'): string[] {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? [] : [`${path} = ${value}`];
  }
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => findNonFiniteNumbers(entry, `${path}[${index}]`));
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, entry]) => findNonFiniteNumbers(entry, `${path}.${key}`));
  }
  return [];
}

function expectWellFormed(result: AnalysisResult, label: string): void {
  const { counts, categories, keywords, likeHours, shortForm, obscurity, recencyLag, concentration } = result.signalSet;

  expect(Number.isInteger(result.score.score), label).toBe(true);
  expect(result.score.score, label).toBeGreaterThanOrEqual(0);
  expect(result.score.score, label).toBeLessThanOrEqual(100);
  expect(Object.keys(ARCHETYPES), label).toContain(result.archetype.id);
  expect(result.archetype.label.length, label).toBeGreaterThan(0);
  expect(CONFIDENCE_LEVELS, label).toContain(result.confidence);
  expect(result.evidence.length, label).toBeGreaterThan(0);
  expect(Array.isArray(result.redFlags), label).toBe(true);

  // The total is defined as the sum of the three collections, and nothing else.
  expect(counts.total, label).toBe(counts.likedVideos + counts.subscriptions + counts.playlists);
  expect(counts.likedVideos, label).toBeGreaterThanOrEqual(0);
  expect(counts.playlistItems, label).toBeGreaterThanOrEqual(0);

  for (const category of categories) {
    expect(category.likedCount, label).toBeGreaterThanOrEqual(0);
    expect(category.likedShare, label).toBeGreaterThanOrEqual(0);
    expect(category.likedShare, label).toBeLessThanOrEqual(1);
    expect(category.subscribedShare, label).toBeLessThanOrEqual(1);
  }

  expect(keywords, label).toHaveLength(8);
  for (const bucket of keywords) {
    expect(bucket.likedShare, label).toBeGreaterThanOrEqual(0);
    expect(bucket.likedShare, label).toBeLessThanOrEqual(1);
    expect(bucket.sampleTitles.length, label).toBeLessThanOrEqual(5);
  }

  expect(likeHours, label).toHaveLength(24);
  expect(likeHours.reduce((sum, hour) => sum + hour.count, 0), label).toBeLessThanOrEqual(counts.likedVideos);
  expect(result.signalSet.lateNightShare, label).toBeGreaterThanOrEqual(0);
  expect(result.signalSet.lateNightShare, label).toBeLessThanOrEqual(1);

  expect(shortForm.denominator, label).toBeLessThanOrEqual(counts.likedVideos);
  expect(shortForm.share, label).toBeLessThanOrEqual(1);
  expect(obscurity.denominator, label).toBeLessThanOrEqual(counts.likedVideos);
  expect(obscurity.shareUnderThreshold, label).toBeLessThanOrEqual(1);
  expect(recencyLag.denominator, label).toBeLessThanOrEqual(counts.likedVideos);
  expect(recencyLag.shareOlderThanYear, label).toBeLessThanOrEqual(1);
  expect(concentration.topChannelShare, label).toBeLessThanOrEqual(1);

  const evidenceIds = result.evidence.map((record) => record.id);
  expect(new Set(evidenceIds).size, label).toBe(evidenceIds.length);
  expect(evidenceIds, label).toContain('counts');

  const nonFinite = findNonFiniteNumbers(result);
  expect(nonFinite, label).toEqual([]);
}

describe('adversarial inputs', () => {
  it.each(ADVERSARIAL_CASES.map((testCase) => [testCase.name, testCase] as const))(
    'returns a well-formed result for %s',
    (_name, testCase) => {
      const result = analyze(testCase.input);
      expectWellFormed(result, testCase.name);
    },
  );

  it('treats anything that is not an object as an empty collection', () => {
    for (const value of [null, undefined, 'a string', 42, true, []]) {
      const result = analyze(value);
      expect(result.signalSet.counts.total).toBe(0);
      expect(result.score.score).toBe(0);
      expect(result.archetype.id).toBe('insufficient-data');
      expect(result.redFlags).toEqual([]);
      expect(result.confidence).toBe('low');
    }
  });

  it('reports wrong-typed leaves as missing data rather than salvaging them', () => {
    const result = analyze({ activity: AdversarialFixtures.WRONG_TYPES_EVERYWHERE, timeZone: 'UTC' });
    const codes = result.warnings.map((warning) => warning.code);

    expect(result.signalSet.counts.total).toBe(0);
    expect(codes).toContain('missing-liked-video-id');
    expect(codes).toContain('missing-subscription-id');
    expect(codes).toContain('missing-playlist-id');
    expect(codes).toContain('invalid-fetched-at');
  });
});

describe('duplicate records', () => {
  const result = analyze({ activity: AdversarialFixtures.DUPLICATES, timeZone: 'UTC' });

  it('keeps one copy of a repeated video, and the first one wins', () => {
    expect(result.signalSet.counts.likedVideos).toBe(1);
    expect(result.warnings.map((warning) => warning.code)).toContain('duplicate-liked-video');
    // The second copy had a 9000-second duration; the first had 30.
    expect(result.signalSet.shortForm.count).toBe(1);
  });

  it('keeps one copy of a repeated subscription', () => {
    expect(result.signalSet.counts.subscriptions).toBe(1);
    expect(result.warnings.map((warning) => warning.code)).toContain('duplicate-subscription');
  });

  it('drops records with no usable id and says so', () => {
    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain('missing-liked-video-id');
    expect(codes).toContain('missing-subscription-id');
  });
});

describe('unusable dates', () => {
  const result = analyze({ activity: AdversarialFixtures.BAD_TIMESTAMPS, timeZone: 'UTC' });
  const codes = result.warnings.map((warning) => warning.code);

  it('warns for each unusable date instead of silently guessing', () => {
    expect(codes).toContain('invalid-liked-date');
    expect(codes).toContain('invalid-video-date');
    expect(codes).toContain('invalid-subscribed-date');
  });

  it('flags a like that claims to have happened in the future', () => {
    expect(codes).toContain('future-timestamp');
  });

  it('still counts a like whose date is unreadable, but cannot place it in an hour', () => {
    expect(result.signalSet.counts.likedVideos).toBe(4);
    // Three of the four dates parse; only "bad-date" is dropped from the distribution.
    expect(result.signalSet.likeHours.reduce((sum, hour) => sum + hour.count, 0)).toBe(3);
  });
});

describe('hostile numbers', () => {
  const result = analyze({ activity: AdversarialFixtures.HOSTILE_NUMBERS, timeZone: 'UTC' });

  it('rejects negative, infinite and non-numeric durations and view counts', () => {
    const codes = result.warnings.map((warning) => warning.code);
    expect(codes).toContain('invalid-duration');
    expect(codes).toContain('invalid-view-count');
  });

  it('drops the unusable values from the denominators', () => {
    expect(result.signalSet.shortForm.denominator).toBeLessThan(result.signalSet.counts.likedVideos);
    expect(result.signalSet.obscurity.denominator).toBeLessThan(result.signalSet.counts.likedVideos);
  });

  it('produces no NaN or Infinity anywhere in the result', () => {
    expect(findNonFiniteNumbers(result)).toEqual([]);
  });
});

describe('missing categories', () => {
  const result = analyze({ activity: AdversarialFixtures.UNKNOWN_CATEGORIES, timeZone: 'UTC' });

  it('warns and groups the unlabelled videos together', () => {
    expect(result.warnings.map((warning) => warning.code)).toContain('missing-category');
    expect(result.evidence.map((record) => record.id)).toContain('category:uncategorised');
  });

  it('does not let the unlabelled group masquerade as a single category', () => {
    const uncategorised = result.signalSet.categories.find((category) => category.categoryId === null);
    expect(uncategorised?.categoryName).toBe('Uncategorised');
  });
});

describe('subscriptions without likes', () => {
  const result = analyze({ activity: AdversarialFixtures.SUBSCRIPTIONS_ONLY, timeZone: 'UTC' });

  it('counts the subscriptions', () => {
    expect(result.signalSet.counts.subscriptions).toBe(500);
    expect(result.signalSet.counts.likedVideos).toBe(0);
  });

  it('omits every evidence record that would require likes', () => {
    const ids = result.evidence.map((record) => record.id);
    expect(ids).toContain('velocity:24h');
    expect(ids).not.toContain('duration:short-form');
    expect(ids).not.toContain('obscurity:low-views');
    expect(ids).not.toContain('concentration:top-channel');
    expect(ids).not.toContain('timing:peak-hour');
  });

  it('does not warn about an incomplete likes list when there is no likes list', () => {
    expect(result.warnings.map((warning) => warning.code)).not.toContain('likes-may-be-incomplete');
  });

  it('claims no subscribe/like divergence when there is no liked side to compare against', () => {
    // Regression: every category here has a subscription share but a liked share of 0/0. Reporting
    // "0 of your 0 liked videos (0%)" would be a measurement the data cannot support, and the gap
    // would be a fabricated finding, so no divergence may be claimed at all.
    const divergenceFlags = result.redFlags.filter((flag) => flag.id.startsWith('flag:divergence'));
    const divergenceEvidence = result.evidence.filter((record) => record.id.startsWith('divergence:'));

    expect(result.signalSet.counts.likedVideos).toBe(0);
    expect(result.signalSet.categories.length).toBeGreaterThan(0);
    expect(divergenceEvidence).toEqual([]);
    expect(divergenceFlags).toEqual([]);
    // The subscription side is still reported honestly.
    expect(result.redFlags.map((flag) => flag.id)).toContain('flag:velocity-spike');
  });

  it('never blames the unlabelled group for a subscribe/like divergence', () => {
    // Subscriptions whose category could not be resolved land in one null bucket. With every
    // category unresolved that bucket holds 100% of subscriptions, which would otherwise read as a
    // total mismatch between subscribing and liking. It is a gap in the data, not a behaviour.
    const activity = {
      channel: null,
      likedVideos: likeRecords('unresolved', 10),
      subscriptions: ['u1', 'u2', 'u3', 'u4'].map((channelId) => ({
        channelId,
        channelTitle: `Channel ${channelId}`,
        categoryId: null,
        subscribedAt: '2025-04-01T00:00:00.000Z',
      })),
      playlists: [],
      categoryNames: {},
      fetchedAt: '2025-08-01T00:00:00.000Z',
      sources: [],
    };
    const unresolved = analyze({ activity, timeZone: 'UTC' });

    expect(unresolved.signalSet.categories.some((category) => category.categoryId === null)).toBe(true);
    expect(unresolved.evidence.map((record) => record.id)).not.toContain('divergence:uncategorised');
    expect(unresolved.redFlags.map((flag) => flag.id)).not.toContain('flag:divergence:uncategorised');
  });
});

describe('measurements that arrive as empty or offset-less strings', () => {
  const like = (overrides: Record<string, unknown>) => ({
    videoId: 'blank',
    title: 'a blank measurement',
    channelId: 'c-blank',
    channelTitle: 'Blank Channel',
    categoryId: '24',
    videoPublishedAt: '2025-01-01T00:00:00.000Z',
    likedAt: '2025-01-02T00:00:00.000Z',
    durationSeconds: 600,
    viewCount: 50_000,
    likeCount: 10,
    ...overrides,
  });

  it('treats an empty duration as unknown rather than as a zero-second short', () => {
    // Number('') is 0, which would silently classify an unmeasured video as a Short.
    const result = analyze({
      activity: {
        channel: null,
        likedVideos: [like({ durationSeconds: '' }), like({ videoId: 'blank-2', durationSeconds: 30 })],
        subscriptions: [],
        playlists: [],
        categoryNames: { '24': 'Entertainment' },
        fetchedAt: '2025-08-01T00:00:00.000Z',
        sources: [],
      },
      timeZone: 'UTC',
    });

    expect(result.signalSet.shortForm.denominator).toBe(1);
    expect(result.signalSet.shortForm.count).toBe(1);
  });

  it('treats an empty view count as unknown rather than as an obscure video', () => {
    const result = analyze({
      activity: {
        channel: null,
        likedVideos: [like({ viewCount: '   ' }), like({ videoId: 'blank-2', viewCount: 400 })],
        subscriptions: [],
        playlists: [],
        categoryNames: { '24': 'Entertainment' },
        fetchedAt: '2025-08-01T00:00:00.000Z',
        sources: [],
      },
      timeZone: 'UTC',
    });

    expect(result.signalSet.obscurity.denominator).toBe(1);
    expect(result.signalSet.obscurity.countUnderThreshold).toBe(1);
  });

  it('rejects a timestamp with no offset instead of reading the machine clock zone', () => {
    // '2025-01-02T00:00:00' parses in whatever zone the process runs in, so the same fixture would
    // bucket into different hours on different machines. Real YouTube timestamps carry an offset.
    const result = analyze({
      activity: {
        channel: null,
        likedVideos: [like({ likedAt: '2025-01-02T00:00:00' })],
        subscriptions: [],
        playlists: [],
        categoryNames: { '24': 'Entertainment' },
        fetchedAt: '2025-08-01T00:00:00.000Z',
        sources: [],
      },
      timeZone: 'UTC',
    });

    expect(result.warnings.map((warning) => warning.code)).toContain('invalid-liked-date');
    expect(result.signalSet.likeHours.every((hour) => hour.count === 0)).toBe(true);
    expect(result.signalSet.recencyLag.denominator).toBe(0);
  });
});

describe('volume', () => {
  it('handles 2000 likes and 500 subscriptions without truncating', () => {
    const started = Date.now();
    const result = analyze({ activity: AdversarialFixtures.LARGE_VOLUME, timeZone: 'UTC' });

    expect(result.signalSet.counts.likedVideos).toBe(2000);
    expect(result.signalSet.counts.subscriptions).toBe(500);
    expect(result.archetype.id).not.toBe('insufficient-data');
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
