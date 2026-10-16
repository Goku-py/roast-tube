/**
 * The ingestion contract the fixtures already satisfy.
 *
 * These assertions describe what the not-yet-written `youtube/` layer must produce for the analysis
 * layer to be correct: source counts that match what was actually retrieved, category ids the name map
 * can resolve, timestamps the parser accepts, and a playlist total that is never smaller than the page
 * that was fetched. Each one is a place where a real API response could differ from hand-written
 * fixtures, so each one is a decision Phase 4A has to make rather than discover.
 *
 * Nothing here touches the network. A failure means the assumption was wrong, not that the code broke.
 * `PHASE-4A-CHECKLIST.md` records the same assumptions for the calls that cannot be exercised at all.
 */

import { describe, expect, it } from 'vitest';
import { sanitizeActivity } from '../../src/lib/analysis/sanitize';
import { DEMO_FIXTURES } from '../../src/lib/report/demo';

const DEMOS = DEMO_FIXTURES.map((demo) => [demo.key, demo] as const);

/** The only timestamp shape `parseDateMs` accepts: a date-time carrying an offset. */
const OFFSET_TIMESTAMP = /(?:Z|[+-]\d{2}:?\d{2})$/;

describe('source counts match what the snapshot actually contains', () => {
  it('covers the demo libraries that declare sources', () => {
    const declaring = DEMO_FIXTURES.filter((demo) => demo.activity.sources.length > 0);
    expect(declaring.length).toBeGreaterThan(0);
  });

  it.each(DEMOS)('%s reports the number of records it shipped', (_key, demo) => {
    const { activity } = demo;
    const actual: Record<string, number> = {
      channel: activity.channel === null ? 0 : 1,
      likes: activity.likedVideos.length,
      videos: activity.likedVideos.length,
      subscriptions: activity.subscriptions.length,
      playlists: activity.playlists.length,
      // `videoCategories` counts the id -> name map, not a collection.
      videoCategories: Object.keys(activity.categoryNames).length,
    };

    for (const source of activity.sources) {
      const expected = actual[source.source];
      expect(expected, `${demo.key}: unrecognised source ${source.source}`).toBeDefined();
      expect(source.itemCount, `${demo.key}:${source.source}`).toBe(expected);
      expect(source.status, `${demo.key}:${source.source}`).toBe(expected === 0 ? 'empty' : 'ok');
    }
  });
});

describe('category ids are resolvable against the name map', () => {
  it.each(DEMOS)('%s only cites ids its own categoryNames can name', (_key, demo) => {
    const known = new Set(Object.keys(demo.activity.categoryNames));

    for (const like of demo.activity.likedVideos) {
      if (like.categoryId === null) continue;
      expect(known.has(like.categoryId), `${demo.key}: like ${like.videoId} cites ${like.categoryId}`).toBe(
        true,
      );
    }

    for (const subscription of demo.activity.subscriptions) {
      if (subscription.categoryId === null) continue;
      expect(
        known.has(subscription.categoryId),
        `${demo.key}: subscription ${subscription.channelId} cites ${subscription.categoryId}`,
      ).toBe(true);
    }
  });
});

describe('timestamps are the shape the parser accepts', () => {
  it.each(DEMOS)('%s carries offsets, and nothing is stamped after the fetch', (_key, demo) => {
    const { activity } = demo;
    const fetchedAt = Date.parse(activity.fetchedAt);

    expect(activity.fetchedAt, `${demo.key}: fetchedAt`).toMatch(OFFSET_TIMESTAMP);
    expect(Number.isFinite(fetchedAt), `${demo.key}: fetchedAt`).toBe(true);

    for (const like of activity.likedVideos) {
      const where = `${demo.key}:${like.videoId}`;
      expect(like.likedAt, where).toMatch(OFFSET_TIMESTAMP);
      expect(like.videoPublishedAt, where).toMatch(OFFSET_TIMESTAMP);

      const likedAt = Date.parse(like.likedAt);
      const publishedAt = Date.parse(like.videoPublishedAt);
      expect(Number.isFinite(likedAt) && Number.isFinite(publishedAt), where).toBe(true);
      // A like cannot predate the video, and neither can postdate the snapshot.
      expect(publishedAt, where).toBeLessThanOrEqual(likedAt);
      expect(likedAt, where).toBeLessThanOrEqual(fetchedAt);
    }

    for (const subscription of activity.subscriptions) {
      const where = `${demo.key}:${subscription.channelId}`;
      expect(subscription.subscribedAt, where).toMatch(OFFSET_TIMESTAMP);
      expect(Date.parse(subscription.subscribedAt), where).toBeLessThanOrEqual(fetchedAt);
    }
  });
});

describe('a playlist never reports fewer items than the page that was fetched', () => {
  // `RawPlaylist.itemVideoIds` is documented as "first page ... if fetched", so a real snapshot can
  // hold fewer ids than the playlist holds videos. The count must never shrink to the page size.
  it('prefers the declared count, but takes the fetched page when it is larger', () => {
    const { playlists } = sanitizeActivity({
      playlists: [
        { playlistId: 'declared', title: 'declared larger', itemCount: 42, itemVideoIds: [], itemTitles: [] },
        {
          playlistId: 'fetched',
          title: 'page larger',
          itemCount: 1,
          itemVideoIds: ['a', 'b', 'c'],
          itemTitles: ['A', 'B', 'C'],
        },
      ],
    });

    expect(playlists.map((playlist) => [playlist.playlistId, playlist.itemCount])).toEqual([
      ['declared', 42],
      ['fetched', 3],
    ]);
  });
});
