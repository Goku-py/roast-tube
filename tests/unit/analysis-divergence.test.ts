/**
 * Subscription-versus-attention divergence, per channel.
 *
 * These cases are hand-built rather than taken from a fixture because the whole point of the metric is
 * an exact threshold comparison: `deadSubscriptionMinCount` and `deadSubscriptionMinShare` are measured
 * against deliberately disjoint channel sets, so a case that sits *just* under each floor is asserted
 * explicitly. A fixture cannot express "9 dead of 16" without also carrying 9 likes.
 *
 * The two-sidedness is load-bearing. "All of your subscriptions are dead" is trivially true when the
 * account has liked nothing at all, so the metric must stay silent there — the same rule the
 * category-based divergence already follows.
 */

import { describe, expect, it } from 'vitest';
import { RED_FLAG_THRESHOLDS } from '../../src/lib/analysis/config';
import { analyze } from '../../src/lib/analysis/index';
import type { RawActivity, RawLikedVideo, RawSubscription } from '../../src/lib/analysis/types';

const DEAD_PREFIX = 'Dead Channel';
const ALIVE_PREFIX = 'Alive Channel';

function subscriptions(names: string[]): RawSubscription[] {
  return names.map((name) => ({
    channelId: `sub-${name}`,
    channelTitle: name,
    // Always null on the live path: `subscriptions.list` returns no category. The per-channel metric
    // must not depend on this field.
    categoryId: null,
    subscribedAt: '2025-01-01T00:00:00Z',
  }));
}

function likes(names: string[]): RawLikedVideo[] {
  return names.map((name, index) => ({
    // The sanitizer dedupes liked videos by id, so ids must be unique across the whole activity —
    // including across the two channel families a case builds.
    videoId: `video-${name}-${index}`,
    title: `Video ${index}`,
    channelId: `sub-${name}`,
    channelTitle: name,
    categoryId: '24',
    videoPublishedAt: '2025-01-01T00:00:00Z',
    likedAt: '2025-06-01T00:00:00Z',
    durationSeconds: 300,
    viewCount: 1_000,
    likeCount: 10,
  }));
}

/** `dead` channels are subscribed and never liked; `alive` channels are subscribed and liked. */
function build(dead: number, alive: number, likedButNotSubscribed = 0) {
  const deadNames = Array.from({ length: dead }, (_, i) => `${DEAD_PREFIX} ${i}`);
  const aliveNames = Array.from({ length: alive }, (_, i) => `${ALIVE_PREFIX} ${i}`);

  const activity: RawActivity = {
    channel: null,
    likedVideos: likes(aliveNames),
    subscriptions: subscriptions([...deadNames, ...aliveNames]),
    playlists: [],
    categoryNames: {},
    fetchedAt: '2025-06-01T00:00:00Z',
    sources: [],
  };

  if (likedButNotSubscribed > 0) {
    activity.likedVideos = [
      ...activity.likedVideos,
      ...likes(Array.from({ length: likedButNotSubscribed }, (_, i) => `Unsubscribed ${i}`)),
    ];
  }

  return analyze({ activity, timeZone: 'UTC' });
}

const divergenceFlag = (result: ReturnType<typeof analyze>) =>
  result.redFlags.find((flag) => flag.id === 'flag:divergence:dead-subscriptions');

const divergenceEvidence = (result: ReturnType<typeof analyze>) =>
  result.evidence.find((record) => record.id === 'divergence:dead-subscriptions');

describe('per-channel divergence counts', () => {
  it('counts subscribed channels with no liked video, and the mirror image', () => {
    const result = build(6, 4, 3);
    const { divergence } = result.signalSet;

    expect(divergence.deadSubscriptionCount).toBe(6);
    expect(divergence.subscriptionDenominator).toBe(10);
    expect(divergence.likedChannelDenominator).toBe(7);
    // 3 liked channels were never subscribed to: `Unsubscribed 0..2`.
    expect(divergence.likedButNotSubscribedCount).toBe(3);
    expect(divergence.deadSubscriptionShare).toBeCloseTo(0.6, 10);
  });

  it('never divides by zero, even with subscriptions but nothing liked', () => {
    const result = build(0, 0);
    const { divergence } = result.signalSet;

    expect(divergence.subscriptionDenominator).toBe(0);
    expect(divergence.likedChannelDenominator).toBe(0);
    expect(divergence.deadSubscriptionShare).toBe(0);
    expect(Number.isNaN(divergence.deadSubscriptionShare)).toBe(false);
  });
});

describe('per-channel divergence flags at its thresholds', () => {
  it('fires when both floors are exactly met', () => {
    // 10 dead of 20 subscribed is exactly `deadSubscriptionMinShare` (0.5) and exactly
    // `deadSubscriptionMinCount` (10). Both comparisons are inclusive.
    const result = build(RED_FLAG_THRESHOLDS.deadSubscriptionMinCount, 10);
    expect(divergenceFlag(result)).toBeDefined();
  });

  it('stays silent one subscription under the count floor', () => {
    // 9 dead of 16 is a share of 0.5625 — above the share floor — so this isolates the count floor.
    const dead = RED_FLAG_THRESHOLDS.deadSubscriptionMinCount - 1;
    const result = build(dead, 7);

    expect(result.signalSet.divergence.deadSubscriptionCount).toBe(dead);
    expect(result.signalSet.divergence.deadSubscriptionShare).toBeGreaterThanOrEqual(
      RED_FLAG_THRESHOLDS.deadSubscriptionMinShare,
    );
    expect(divergenceFlag(result)).toBeUndefined();
  });

  it('stays silent when the share floor is not met, however many are dead', () => {
    // 12 dead of 40 clears the count floor but is a share of 0.3, isolating the share floor.
    const result = build(12, 28);

    expect(result.signalSet.divergence.deadSubscriptionCount).toBeGreaterThanOrEqual(
      RED_FLAG_THRESHOLDS.deadSubscriptionMinCount,
    );
    expect(result.signalSet.divergence.deadSubscriptionShare).toBeLessThan(
      RED_FLAG_THRESHOLDS.deadSubscriptionMinShare,
    );
    expect(divergenceFlag(result)).toBeUndefined();
  });

  it('claims nothing when there is no liked side to compare against', () => {
    // Regression: with subscriptions but zero likes, every subscription is trivially "dead". That is a
    // statement about an empty collection, not a finding, so neither the flag nor its evidence may be
    // emitted. The counter-assertions below are what make the silence meaningful.
    const result = build(500, 0);

    expect(result.signalSet.counts.likedVideos).toBe(0);
    expect(result.signalSet.divergence.deadSubscriptionCount).toBe(500);
    expect(divergenceFlag(result)).toBeUndefined();
    expect(divergenceEvidence(result)).toBeUndefined();
  });
});

describe('per-channel divergence never names the account', () => {
  it('keeps channel titles out of the flag and its evidence', () => {
    const result = build(20, 2, 2);
    const flag = divergenceFlag(result);
    const evidence = divergenceEvidence(result);

    expect(flag).toBeDefined();
    expect(evidence).toBeDefined();

    const text = [flag?.title ?? '', flag?.detail ?? '', evidence?.label ?? ''].join(' ');

    // Channel titles identify the account owner's own subscriptions, so neither side of the
    // comparison may appear in the copy — only the counts.
    expect(text).not.toContain(DEAD_PREFIX);
    expect(text).not.toContain(ALIVE_PREFIX);
    // The counts, by contrast, must be stated.
    expect(flag?.detail).toContain('20');
    expect(evidence?.label).toContain('22');
  });
});
