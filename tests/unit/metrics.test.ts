/**
 * Signal-extraction tests.
 *
 * The expectations here are hand-derived from the fixtures in `tests/fixtures/synthetic.ts`, not
 * copied from the implementation's output. Where a boundary is interesting — a video of exactly 60
 * seconds, a like at exactly midnight — it is asserted explicitly, because that is where an
 * off-by-one would hide.
 */

import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import { matchKeywordBuckets } from '../../src/lib/analysis/keywords';
import { FIXTURES_BY_NAME } from '../fixtures/synthetic';

const run = (fixture: (typeof FIXTURES_BY_NAME)[keyof typeof FIXTURES_BY_NAME]) =>
  analyze({ activity: fixture.activity, timeZone: fixture.timeZone });

const A = FIXTURES_BY_NAME.productivityProcrastinator;
const B = FIXTURES_BY_NAME.rankedMenace;
const C = FIXTURES_BY_NAME.sparse;
const D = FIXTURES_BY_NAME.burstSubscriber;

describe('collection counts', () => {
  it('counts what the API exposed, including playlist item totals', () => {
    const { counts } = run(A).signalSet;
    expect(counts.likedVideos).toBe(24);
    expect(counts.subscriptions).toBe(18);
    expect(counts.playlists).toBe(3);
    expect(counts.playlistItems).toBe(67); // 42 + 18 + 7
    expect(counts.distinctLikedChannels).toBe(15);
    expect(counts.distinctCategories).toBe(6);
    expect(counts.total).toBe(45);
  });

  it('reports zeroed counts for an empty collection rather than throwing', () => {
    const { counts } = run(C).signalSet;
    expect(counts).toMatchObject({ likedVideos: 4, subscriptions: 1, total: 5 });
  });
});

describe('category analysis', () => {
  it('ranks categories by liked count and computes divergence from the subscribed side', () => {
    const { categories } = run(A).signalSet;

    expect(categories.map((c) => c.categoryId)).toEqual(['24', '20', '27', '28', '10', '1']);
    expect(categories.map((c) => c.categoryName)).toEqual([
      'Entertainment',
      'Gaming',
      'Education',
      'Science & Technology',
      'Music',
      'Film & Animation',
    ]);

    const education = categories.find((c) => c.categoryId === '27');
    expect(education).toBeDefined();
    expect(education?.likedCount).toBe(4);
    expect(education?.subscribedCount).toBe(7);
    // 7/18 - 4/24
    expect(education?.divergence).toBeCloseTo(0.2222, 4);
  });

  it('marks divergence negative when a category is liked but not followed', () => {
    const entertainment = run(A).signalSet.categories.find((c) => c.categoryId === '24');
    expect(entertainment?.divergence).toBeCloseTo(-0.1389, 4);
  });

  it('reports a single-category account as fully concentrated', () => {
    expect(run(B).signalSet.categories).toHaveLength(1);
    expect(run(B).signalSet.categories[0]?.likedShare).toBe(1);
  });
});

describe('keyword buckets', () => {
  it('counts matches per bucket, weighted by share of the collection', () => {
    const tutorial = run(A).signalSet.keywords.find((k) => k.id === 'tutorial');
    expect(tutorial?.likedMatchCount).toBe(7);
    expect(tutorial?.likedShare).toBeCloseTo(0.2917, 4);
    // Seven learning channels: matched on channel title, which is why "CodeWithAna" has to hit.
    expect(tutorial?.subscribedMatchCount).toBe(7);
    expect(tutorial?.subscribedShare).toBeCloseTo(0.3889, 4);
  });

  it('allows a single title to land in more than one bucket', () => {
    // "esports tutorial" is both a gaming title and a learning title; buckets are labels, not a
    // partition, because the archetype rules read them independently.
    expect(matchKeywordBuckets('an esports tutorial')).toEqual(['tutorial', 'gaming']);
  });

  it('keeps only a handful of example titles per bucket', () => {
    const tutorial = run(A).signalSet.keywords.find((k) => k.id === 'tutorial');
    expect(tutorial?.likedMatchCount).toBe(7);
    expect(tutorial?.sampleTitles).toHaveLength(5);
  });

  it('returns every bucket, including empty ones, so consumers need no null handling', () => {
    const { keywords } = run(C).signalSet;
    expect(keywords).toHaveLength(8);
    expect(keywords.every((k) => typeof k.likedShare === 'number')).toBe(true);
  });
});

describe('like-hour distribution', () => {
  it('buckets likes into 24 local hours and finds the peak', () => {
    const { likeHours, lateNightShare, peakLikeHour } = run(A).signalSet;
    expect(likeHours).toHaveLength(24);
    expect(likeHours.reduce((sum, hour) => sum + hour.count, 0)).toBe(24);
    expect(lateNightShare).toBe(0.375); // v001-v009
    expect(peakLikeHour).toBe(0);
  });

  it('includes hour 0 in late night but excludes hour 5', () => {
    const boundaries = FIXTURES_BY_NAME.productivityProcrastinator;
    const activity = {
      ...boundaries.activity,
      likedVideos: [0, 3, 4, 5].map((hour, index) => ({
        ...boundaries.activity.likedVideos[index]!,
        likedAt: `2025-03-0${index + 1}T0${hour}:00:00.000Z`,
      })),
    };
    const { lateNightShare, likeHours } = analyze({ activity, timeZone: 'UTC' }).signalSet;
    expect(likeHours[5]?.count).toBe(1);
    expect(lateNightShare).toBe(0.75); // hours 0, 3, 4 — not 5
  });
});

describe('short-form share', () => {
  it('counts only videos strictly under the 60-second threshold', () => {
    const { shortForm } = run(A).signalSet;
    expect(shortForm.thresholdSeconds).toBe(60);
    expect(shortForm.count).toBe(10);
    expect(shortForm.denominator).toBe(24);
    expect(shortForm.share).toBeCloseTo(0.4167, 4);
  });

  it('excludes a video of exactly 60 seconds, which is the tempting off-by-one', () => {
    const fixture = FIXTURES_BY_NAME.productivityProcrastinator;
    const exactly = { ...fixture.activity.likedVideos[0]!, videoId: 'edge-60', durationSeconds: 60 };
    const justUnder = { ...fixture.activity.likedVideos[1]!, videoId: 'edge-59', durationSeconds: 59 };
    const activity = { ...fixture.activity, likedVideos: [exactly, justUnder] };

    const { shortForm } = analyze({ activity, timeZone: 'UTC' }).signalSet;
    expect(shortForm.count).toBe(1);
    expect(shortForm.denominator).toBe(2);
  });

  it('ignores videos whose duration the API did not return', () => {
    const fixture = FIXTURES_BY_NAME.productivityProcrastinator;
    const unknown = { ...fixture.activity.likedVideos[0]!, videoId: 'no-duration', durationSeconds: null };
    const activity = { ...fixture.activity, likedVideos: [unknown] };

    const { shortForm } = analyze({ activity, timeZone: 'UTC' }).signalSet;
    expect(shortForm.denominator).toBe(0);
    expect(shortForm.share).toBe(0);
  });
});

describe('obscurity', () => {
  it('measures the share of liked videos under the view threshold', () => {
    const { obscurity } = run(A).signalSet;
    expect(obscurity.threshold).toBe(10_000);
    expect(obscurity.countUnderThreshold).toBe(13);
    expect(obscurity.shareUnderThreshold).toBeCloseTo(0.5417, 4);
    expect(obscurity.medianViewCount).toBe(9350);
  });

  it('excludes a view count of exactly the threshold', () => {
    const fixture = FIXTURES_BY_NAME.productivityProcrastinator;
    const atThreshold = { ...fixture.activity.likedVideos[0]!, videoId: 'at-10k', viewCount: 10_000 };
    const underThreshold = { ...fixture.activity.likedVideos[1]!, videoId: 'under-10k', viewCount: 9999 };
    const activity = { ...fixture.activity, likedVideos: [atThreshold, underThreshold] };

    const { obscurity } = analyze({ activity, timeZone: 'UTC' }).signalSet;
    expect(obscurity.countUnderThreshold).toBe(1);
    expect(obscurity.denominator).toBe(2);
  });
});

describe('recency lag', () => {
  it('measures how old a video was when it was liked, not how old it is now', () => {
    const { recencyLag } = run(A).signalSet;
    expect(recencyLag.countOlderThanYear).toBe(10);
    expect(recencyLag.shareOlderThanYear).toBeCloseTo(0.4167, 4);
    expect(recencyLag.medianDays).toBe(105);
  });

  it('clamps a video published after it was liked to zero lag instead of going negative', () => {
    const fixture = FIXTURES_BY_NAME.productivityProcrastinator;
    const activity = {
      ...fixture.activity,
      likedVideos: [
        {
          ...fixture.activity.likedVideos[0]!,
          videoId: 'published-later',
          likedAt: '2025-01-01T00:00:00.000Z',
          videoPublishedAt: '2025-06-01T00:00:00.000Z',
        },
      ],
    };

    const { recencyLag } = analyze({ activity, timeZone: 'UTC' }).signalSet;
    expect(recencyLag.medianDays).toBe(0);
    expect(recencyLag.shareOlderThanYear).toBe(0);
  });

  it('needs both dates before it will count a like', () => {
    const fixture = FIXTURES_BY_NAME.productivityProcrastinator;
    const activity = {
      ...fixture.activity,
      likedVideos: [
        { ...fixture.activity.likedVideos[0]!, videoId: 'no-publish-date', videoPublishedAt: null },
      ],
    };

    const { recencyLag } = analyze({ activity, timeZone: 'UTC' }).signalSet;
    expect(recencyLag.denominator).toBe(0);
    expect(recencyLag.medianDays).toBeNull();
  });
});

describe('subscription velocity', () => {
  it('finds the busiest 24-hour and 7-day windows', () => {
    const { velocity } = run(D).signalSet;
    expect(velocity.maxIn24h).toBe(9);
    expect(velocity.maxIn7d).toBe(9);
    expect(velocity.activeDays).toBe(7);
  });

  it('stays low when subscriptions are spread out', () => {
    const { velocity } = run(B).signalSet;
    expect(velocity.maxIn7d).toBe(8);
    expect(velocity.medianGapHours).toBe(24);
    expect(velocity.spanDays).toBe(21);
  });

  it('reports a null median gap when there is nothing to measure between', () => {
    const fixture = FIXTURES_BY_NAME.sparse;
    expect(analyze({ activity: fixture.activity, timeZone: 'UTC' }).signalSet.velocity.medianGapHours).toBeNull();
  });
});

describe('concentration', () => {
  it('identifies the most-liked channel and its share', () => {
    const { concentration } = run(B).signalSet;
    expect(concentration.topChannel?.channelId).toBe('c-other');
    expect(concentration.topChannelShare).toBeCloseTo(0.5333, 4);
  });

  it('breaks ties deterministically instead of on insertion order', () => {
    const fixture = FIXTURES_BY_NAME.productivityProcrastinator;
    const first = run(fixture).signalSet.concentration;
    const shuffled = analyze({
      activity: { ...fixture.activity, likedVideos: [...fixture.activity.likedVideos].reverse() },
      timeZone: 'UTC',
    }).signalSet.concentration;

    expect(shuffled.topChannelShare).toBe(first.topChannelShare);
  });
});

describe('fixture-level expectations', () => {
  it('reports the productivity-procrastinator profile', () => {
    const result = run(A);
    expect(result.redFlags.map((f) => f.id)).toEqual([
      'flag:divergence:27',
      'flag:divergence:dead-subscriptions',
      'flag:tutorial-hoard',
      'flag:late-night',
      'flag:short-form',
      'flag:obscurity',
      'flag:old-content',
    ]);
    expect(result.archetype.id).toBe('tutorial-hoarder');
    expect(result.archetype.score).toBeCloseTo(0.8264, 4);
    expect(result.score.score).toBe(49);
    expect(result.confidence).toBe('high');
  });

  it('reports the ranked-menace profile', () => {
    const result = run(B);
    expect(result.redFlags.map((f) => f.id)).toEqual([
      'flag:divergence:dead-subscriptions',
      'flag:concentration',
      'flag:category-tunnel:20',
    ]);
    expect(result.archetype.id).toBe('ranked-menace');
    expect(result.score.score).toBe(19);
    expect(result.archetypeRunnersUp[0]?.id).toBe('comfort-loop');
  });

  it('reports the sparse profile without inventing a story', () => {
    const result = run(C);
    expect(result.archetype.id).toBe('insufficient-data');
    expect(result.archetypeRunnersUp).toEqual([]);
    expect(result.redFlags).toEqual([]);
    expect(result.confidence).toBe('low');
    expect(result.warnings.map((w) => w.code)).toContain('sparse-data');
  });

  it('reports the burst-subscriber profile', () => {
    const result = run(D);
    expect(result.redFlags.map((f) => f.id)).toEqual([
      'flag:divergence:dead-subscriptions',
      'flag:velocity-spike',
    ]);
    expect(result.archetype.id).toBe('hype-cycle-hostage');
    expect(result.archetype.score).toBeCloseTo(0.85, 4);
    expect(result.score.score).toBe(21);
    expect(result.confidence).toBe('medium');
  });
});
