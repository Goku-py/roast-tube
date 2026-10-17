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
import { FIXTURES } from '../fixtures/synthetic';

const FIXTURE_ENTRIES = FIXTURES.map((fixture) => [fixture.name, fixture] as const);

/** The only timestamp shape `parseDateMs` accepts: a date-time carrying an offset. */
const OFFSET_TIMESTAMP = /(?:Z|[+-]\d{2}:?\d{2})$/;

describe('source counts match what the snapshot actually contains', () => {
  it('covers the fixtures that declare sources', () => {
    const declaring = FIXTURES.filter((fixture) => fixture.activity.sources.length > 0);
    expect(declaring.length).toBeGreaterThan(0);
  });

  it.each(FIXTURE_ENTRIES)('%s reports the number of records it shipped', (_name, fixture) => {
    const { activity } = fixture;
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
      expect(expected, `${fixture.name}: unrecognised source ${source.source}`).toBeDefined();
      expect(source.itemCount, `${fixture.name}:${source.source}`).toBe(expected);
      expect(source.status, `${fixture.name}:${source.source}`).toBe(expected === 0 ? 'empty' : 'ok');
    }
  });
});

describe('category ids are resolvable against the name map', () => {
  it.each(FIXTURE_ENTRIES)('%s only cites ids its own categoryNames can name', (_name, fixture) => {
    const known = new Set(Object.keys(fixture.activity.categoryNames));

    for (const like of fixture.activity.likedVideos) {
      if (like.categoryId === null) continue;
      expect(
        known.has(like.categoryId),
        `${fixture.name}: like ${like.videoId} cites ${like.categoryId}`,
      ).toBe(true);
    }

    for (const subscription of fixture.activity.subscriptions) {
      if (subscription.categoryId === null) continue;
      expect(
        known.has(subscription.categoryId),
        `${fixture.name}: subscription ${subscription.channelId} cites ${subscription.categoryId}`,
      ).toBe(true);
    }
  });
});

describe('timestamps are the shape the parser accepts', () => {
  it.each(FIXTURE_ENTRIES)(
    '%s carries offsets, and nothing is stamped after the fetch',
    (_name, fixture) => {
      const { activity } = fixture;
      const fetchedAt = Date.parse(activity.fetchedAt);

      expect(activity.fetchedAt, `${fixture.name}: fetchedAt`).toMatch(OFFSET_TIMESTAMP);
      expect(Number.isFinite(fetchedAt), `${fixture.name}: fetchedAt`).toBe(true);

      for (const like of activity.likedVideos) {
        const where = `${fixture.name}:${like.videoId}`;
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
        const where = `${fixture.name}:${subscription.channelId}`;
        expect(subscription.subscribedAt, where).toMatch(OFFSET_TIMESTAMP);
        expect(Date.parse(subscription.subscribedAt), where).toBeLessThanOrEqual(fetchedAt);
      }
    },
  );
});

describe('a playlist reports the count the API declared, and nothing else', () => {
  // The adapter does not page a playlist's contents: `playlists.list`'s declared `itemCount` is the only
  // count there is. It must pass straight through — never inflated, and never shrunk to a page size,
  // because there is no page. `RawPlaylist` carries no item ids or item titles for the same reason.
  it('passes the declared count through verbatim', () => {
    const { playlists } = sanitizeActivity({
      playlists: [
        { playlistId: 'big', title: 'declared', itemCount: 42 },
        { playlistId: 'one', title: 'also declared', itemCount: 1 },
      ],
    });

    expect(playlists.map((playlist) => [playlist.playlistId, playlist.itemCount])).toEqual([
      ['big', 42],
      ['one', 1],
    ]);
  });
});
