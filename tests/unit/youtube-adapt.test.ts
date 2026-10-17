/**
 * The adapter is where provider payloads become `RawActivity`, so this file is about two things the
 * analysis layer can never check for itself: that the measured field shapes are read the way the
 * recording said they are (numeric strings, absent counts, ISO-8601 durations, the nesting of a
 * failure), and that a read which failed is never mistaken for a library that is empty.
 *
 * It runs against `tests/fixtures/recorded.ts`, whose structure — not its content — came from a real
 * recording on 2026-10-17. No network: `fetch` and the clock are both injected.
 */

import { describe, expect, it } from 'vitest';
import { collectActivity } from '../../src/lib/youtube/adapt';
import type { YouTubeFetch } from '../../src/lib/youtube/client';
import type { RawLikedVideo } from '../../src/lib/analysis/types';
import {
  BAD_TOKEN_RESPONSE,
  CHANNELS_RESPONSE,
  LIKES_PAGES,
  PLAYLISTS_RESPONSE,
  QUOTA_EXCEEDED_RESPONSE,
  RECORDED_FACTS,
  RECORDED_IDS,
  SUBSCRIPTIONS_PAGES,
  VIDEO_CATEGORIES_RESPONSE,
  VIDEOS_RESPONSES,
  type RecordedResponse,
} from '../fixtures/recorded';

const TOKEN = 'ya29.DISTINCTIVE-FAKE-TOKEN-VALUE';
const { CHANNEL, VIDEO } = RECORDED_IDS;
const NOW = Date.parse('2026-10-17T05:00:00Z');

/** The recorded fixtures deliberately still carry a `nextPageToken`, so every walk asks for one more. */
const EMPTY_PAGE: RecordedResponse = { status: 200, ok: true, body: { items: [] } };

interface StubOptions {
  channel?: RecordedResponse;
  subscriptions?: RecordedResponse[];
  likes?: RecordedResponse[];
  videos?: RecordedResponse[];
  playlists?: RecordedResponse;
  categories?: RecordedResponse;
}

/**
 * Serves the recorded payloads by request path.
 *
 * Pages after the first are addressed by the token the previous page handed out — the recorded pages
 * chain `prevPageToken` to the preceding `nextPageToken`, exactly as the real provider does. A token we
 * do not recognise gets an empty, token-less page, which is how a `listAll` walk terminates.
 */
const recordedFetch = (options: StubOptions = {}): YouTubeFetch => {
  const routes: Record<string, RecordedResponse[]> = {
    channels: [options.channel ?? CHANNELS_RESPONSE],
    subscriptions: options.subscriptions ?? SUBSCRIPTIONS_PAGES,
    playlistItems: options.likes ?? LIKES_PAGES,
    videos: options.videos ?? VIDEOS_RESPONSES,
    playlists: [options.playlists ?? PLAYLISTS_RESPONSE],
    videoCategories: [options.categories ?? VIDEO_CATEGORIES_RESPONSE],
  };

  return (async (input: unknown) => {
    const url = input instanceof URL ? input : new URL(String(input));
    const route = url.pathname.split('/').pop() ?? '';
    const pages = routes[route] ?? [];
    const token = url.searchParams.get('pageToken');

    let page: RecordedResponse | undefined;
    if (token === null) {
      page = pages[0];
    } else {
      page = pages.find((candidate) => {
        const body = candidate.body as Record<string, unknown> | undefined;
        return body?.['prevPageToken'] === token;
      });
    }

    const chosen = page ?? EMPTY_PAGE;
    return {
      status: chosen.status,
      ok: chosen.ok,
      json: async () => chosen.body,
    };
  }) as unknown as YouTubeFetch;
};

const collect = (options: StubOptions = {}) =>
  collectActivity({ accessToken: TOKEN, fetch: recordedFetch(options), now: () => NOW });

const sourceStatus = (sources: Array<{ source: string; status: string }>, source: string) =>
  sources.find((entry) => entry.source === source)?.status;

const likeOf = (videos: RawLikedVideo[], videoId: string) =>
  videos.find((video) => video.videoId === videoId);

// -- inline builders for the cases the recording does not contain ------------

const page = (
  items: unknown[],
  tokens: { next?: string; prev?: string } = {},
): RecordedResponse => ({
  status: 200,
  ok: true,
  body: {
    items,
    ...(tokens.next === undefined ? {} : { nextPageToken: tokens.next }),
    ...(tokens.prev === undefined ? {} : { prevPageToken: tokens.prev }),
  },
});

const likeItem = (videoId: string, likedAt: string, channelId: string = CHANNEL.a) => ({
  kind: 'youtube#playlistItem',
  id: `recorded-item-${videoId}`,
  snippet: {
    publishedAt: likedAt,
    channelId,
    title: 'Recorded Like Title Placeholder',
    playlistId: 'LL',
    position: 0,
    resourceId: { kind: 'youtube#video', videoId },
    videoOwnerChannelId: channelId,
  },
});

const videoItem = (
  videoId: string,
  duration: string,
  publishedAt = '2026-01-01T00:00:00Z',
) => ({
  kind: 'youtube#video',
  id: videoId,
  snippet: {
    publishedAt,
    channelId: CHANNEL.a,
    title: 'Recorded Video Title Placeholder',
    channelTitle: 'Recorded Channel A',
    categoryId: '10',
    liveBroadcastContent: 'none',
  },
  contentDetails: { duration },
  statistics: { viewCount: '10', likeCount: '1' },
});

describe('the adapter reads the measured field shapes', () => {
  it('assembles the channel, its likes playlist and every source', async () => {
    const { activity } = await collect();

    expect(activity.channel).not.toBeNull();
    expect(activity.channel?.subscriberCount).toBe(19);
    expect(RECORDED_FACTS.subscriberCountIsString).toBe(true);
    expect(activity.likedVideos).toHaveLength(4);
    expect(activity.subscriptions).toHaveLength(5);
    expect(activity.playlists).toHaveLength(2);
    expect(activity.fetchedAt).toBe(new Date(NOW).toISOString());
    expect(Object.keys(activity.categoryNames)).toHaveLength(5);
    expect(activity.sources.map((entry) => entry.source)).toEqual([
      'channel',
      'likes',
      'subscriptions',
      'playlists',
      'videos',
      'videoCategories',
    ]);
    expect(activity.sources.every((entry) => entry.status === 'ok')).toBe(true);
  });

  it('parses the recorded ISO-8601 durations', async () => {
    const { activity } = await collect();

    expect(likeOf(activity.likedVideos, VIDEO.ordinary)?.durationSeconds).toBe(831);
    expect(likeOf(activity.likedVideos, VIDEO.noLikeCount)?.durationSeconds).toBe(542);
    expect(likeOf(activity.likedVideos, VIDEO.likedBeforePublish)?.durationSeconds).toBe(4405);
    expect(likeOf(activity.likedVideos, VIDEO.longForm)?.durationSeconds).toBe(11895);
  });

  it('reads a numeric-string count and leaves an absent one null, never zero', async () => {
    const { activity } = await collect();

    const ordinary = likeOf(activity.likedVideos, VIDEO.ordinary);
    const hidden = likeOf(activity.likedVideos, VIDEO.noLikeCount);

    expect(ordinary?.viewCount).toBe(12043);
    expect(ordinary?.likeCount).toBe(311);
    expect(hidden?.viewCount).toBe(804);
    // 1 of 148 videos omitted `likeCount` entirely. Reading that as 0 would invent an obscurity
    // finding out of a measurement we were never given.
    expect(hidden?.likeCount).toBeNull();
  });

  it('gives every subscription a null category, because the collection carries none', async () => {
    const { activity } = await collect();

    expect(RECORDED_FACTS.subscriptionsCarryNoCategory).toBe(true);
    expect(activity.subscriptions.every((sub) => sub.categoryId === null)).toBe(true);
  });

  it('resolves a category id against the map and nulls one that does not resolve', async () => {
    const { activity } = await collect();

    expect(likeOf(activity.likedVideos, VIDEO.ordinary)?.categoryId).toBe('10');
    expect(likeOf(activity.likedVideos, VIDEO.noLikeCount)?.categoryId).toBe('27');
    // '24' is not among the five categories the fixture's videoCategories.list returned.
    expect(likeOf(activity.likedVideos, VIDEO.longForm)?.categoryId).toBeNull();
  });
});

describe('a read that failed is never an empty library', () => {
  it('marks every source unavailable when the token is rejected, and none of them empty', async () => {
    const { activity } = await collect({
      channel: BAD_TOKEN_RESPONSE,
      subscriptions: [BAD_TOKEN_RESPONSE],
      likes: [BAD_TOKEN_RESPONSE],
      videos: [BAD_TOKEN_RESPONSE],
      playlists: BAD_TOKEN_RESPONSE,
      categories: BAD_TOKEN_RESPONSE,
    });

    expect(RECORDED_FACTS.authFailure.status).toBe(401);
    expect(activity.sources.map((entry) => entry.status)).toEqual([
      'unavailable',
      'unavailable',
      'unavailable',
      'unavailable',
      'unavailable',
      'unavailable',
    ]);
    expect(activity.sources.some((entry) => entry.status === 'empty')).toBe(false);
  });

  it('degrades rather than failing when one source is exhausted', async () => {
    const { activity } = await collect({ categories: QUOTA_EXCEEDED_RESPONSE });

    expect(sourceStatus(activity.sources, 'videoCategories')).toBe('unavailable');
    expect(sourceStatus(activity.sources, 'likes')).toBe('ok');
    expect(activity.likedVideos).toHaveLength(4);
    expect(activity.subscriptions).toHaveLength(5);
    expect(activity.playlists).toHaveLength(2);
  });

  it('leaves the provider category id alone when the category read failed', async () => {
    // Nulling every id here would push the whole library into the uncategorised bucket and read as
    // "this user likes nothing in particular" — the same false-absence mistake, one layer down.
    const { activity } = await collect({ categories: QUOTA_EXCEEDED_RESPONSE });

    expect(likeOf(activity.likedVideos, VIDEO.longForm)?.categoryId).toBe('24');
  });

  it('never throws, however the provider misbehaves', async () => {
    const throwingFetch = (async () => {
      throw new Error('socket hang up');
    }) as unknown as YouTubeFetch;

    const { activity } = await collectActivity({
      accessToken: TOKEN,
      fetch: throwingFetch,
      now: () => NOW,
    });

    expect(activity.channel).toBeNull();
    expect(activity.likedVideos).toEqual([]);
    expect(activity.sources.every((entry) => entry.status === 'unavailable')).toBe(true);
  });
});

describe('the two counts only the adapter can know', () => {
  it('reports the liked videos YouTube declined to describe, and drops them', async () => {
    const { activity, warnings } = await collect();

    expect(RECORDED_FACTS.requestedVideoIds - RECORDED_FACTS.returnedVideoIds).toBe(1);
    expect(likeOf(activity.likedVideos, VIDEO.unhydrated)).toBeUndefined();

    const warning = warnings.find((entry) => entry.code === 'likes-missing-metadata');
    expect(warning?.affected).toBe(1);
  });

  it('keeps a like whose timestamp precedes publication, and says so', async () => {
    const { activity, warnings } = await collect();

    expect(RECORDED_FACTS.likePrecedesPublishMs).toBeLessThan(0);

    const impossible = likeOf(activity.likedVideos, VIDEO.likedBeforePublish);
    // Kept, never clamped and never dropped: the timestamp is the provider's own data.
    expect(impossible?.likedAt).toBe('2026-10-09T11:59:19Z');
    expect(impossible?.videoPublishedAt).toBe('2026-10-10T01:35:30Z');

    const warning = warnings.find((entry) => entry.code === 'like-before-publish');
    expect(warning?.affected).toBe(1);
  });

  it('says nothing when there is nothing to say', async () => {
    const { warnings } = await collect({
      likes: [page([likeItem(VIDEO.ordinary, '2026-10-13T16:13:16Z')])],
      videos: [
        page([videoItem(VIDEO.ordinary, 'PT13M51S', '2026-10-09T15:30:36Z')]),
      ],
    });

    expect(warnings).toEqual([]);
  });
});

describe('durations the recording did not contain', () => {
  it('parses minutes, treats zero as zero, and treats a livestream as unknown', async () => {
    const { activity } = await collect({
      likes: [
        page([
          likeItem('rtVideo00d1', '2026-01-02T00:00:00Z'),
          likeItem('rtVideo00d2', '2026-01-02T00:00:00Z'),
          likeItem('rtVideo00d3', '2026-01-02T00:00:00Z'),
        ]),
      ],
      videos: [
        page([
          videoItem('rtVideo00d1', 'PT1M30S'),
          videoItem('rtVideo00d2', 'PT0S'),
          videoItem('rtVideo00d3', 'P0D'),
        ]),
      ],
    });

    expect(likeOf(activity.likedVideos, 'rtVideo00d1')?.durationSeconds).toBe(90);
    expect(likeOf(activity.likedVideos, 'rtVideo00d2')?.durationSeconds).toBe(0);
    // `P0D` is a stream with no length. 0 would call every livestream a Short. This case has never
    // been observed on real data: the recorded account had no livestream.
    expect(RECORDED_FACTS.livestreamObserved).toBe(false);
    expect(likeOf(activity.likedVideos, 'rtVideo00d3')?.durationSeconds).toBeNull();
  });
});

describe('pagination', () => {
  it('reports truncation on the source our own cap cut short', async () => {
    const overflowing = [
      page([likeItem('rtVideo00t1', '2026-01-02T00:00:00Z')], { next: 't1' }),
      page([likeItem('rtVideo00t2', '2026-01-02T00:00:00Z')], { prev: 't1', next: 't2' }),
      page([likeItem('rtVideo00t3', '2026-01-02T00:00:00Z')], { prev: 't2', next: 't3' }),
    ];

    const { activity } = await collect({
      likes: overflowing,
      videos: [
        page([
          videoItem('rtVideo00t1', 'PT1M0S'),
          videoItem('rtVideo00t2', 'PT1M0S'),
          videoItem('rtVideo00t3', 'PT1M0S'),
        ]),
      ],
    });

    expect(RECORDED_FACTS.truncationIsNormal).toBe(true);
    expect(sourceStatus(activity.sources, 'likes')).toBe('truncated');
  });
});

describe('timestamps', () => {
  it('drops a subscription whose date has no UTC offset rather than guessing its zone', async () => {
    const { activity } = await collect({
      subscriptions: [
        page([
          {
            kind: 'youtube#subscription',
            id: 'recorded-sub-1',
            snippet: {
              publishedAt: '2026-01-01T10:00:00',
              title: 'Recorded Channel A',
              resourceId: { kind: 'youtube#channel', channelId: CHANNEL.a },
            },
          },
          {
            kind: 'youtube#subscription',
            id: 'recorded-sub-2',
            snippet: {
              publishedAt: '2026-01-01T10:00:00Z',
              title: 'Recorded Channel B',
              resourceId: { kind: 'youtube#channel', channelId: CHANNEL.b },
            },
          },
        ]),
      ],
    });

    // An offset-less time is a time in an unknown zone. Shifting it would corrupt the hour histogram,
    // and `RawSubscription.subscribedAt` is required, so the record is skipped rather than filled in.
    expect(activity.subscriptions).toHaveLength(1);
    expect(activity.subscriptions[0]?.channelId).toBe(CHANNEL.b);
  });
});
