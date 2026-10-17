/**
 * The SHAPE of real YouTube Data API v3 responses, recorded from a live authenticated session on
 * 2026-10-17 (Phase 5 step 0, `scratch/record-youtube.mjs`).
 *
 * What is verbatim, and what is not:
 *
 *   - **Structural facts are verbatim.** Every field name, nesting, wrapper, type and nullability
 *     here was read off the recording. `subscriberCount` really is a numeric *string*; an absent
 *     `statistics.likeCount` really is an omitted field rather than `"0"`; `nextPageToken` and
 *     `prevPageToken` really sit beside `pageInfo`; the error reason really is nested at
 *     `body.error.errors[0].reason` with `body.error.status` a string.
 *   - **Every human-readable string is substituted** with a neutral placeholder. The recording
 *     belongs to the account owner: their channel title, their subscriptions, their liked-video
 *     titles and descriptions are all replaced. Ids are placeholders too, though shaped like real
 *     ones (11-character video ids, 24-character `UC…` channel ids, the `LL` liked-videos playlist).
 *   - **Thumbnails, `tags`, `description` and `pageInfo` are omitted.** They are large, ragged
 *     (sub-objects like `maxres` appear on some items and not others) and read by nothing in
 *     `src/lib/youtube/`. Omitting them keeps this file about the contract rather than about Google
 *     payload weight.
 *
 * Counts are deliberately small — this is a shape fixture, not a volume fixture. The volume facts
 * that matter (150 subscriptions and 150 liked videos, each still carrying a `nextPageToken` after
 * the 3-page cap) are asserted in the notes below rather than reproduced as 300 items.
 *
 * Kept SEPARATE from `FIXTURES`: `tests/unit/contract.test.ts` asserts every entry in `FIXTURES` has
 * `provenance: 'synthetic'`, and this data is not synthetic — it is real provider output with the
 * content stripped.
 */

export const RECORDED_AT = '2026-10-17';

/** The wrapper the probe stored every call as, so a status and a body never get separated. */
export interface RecordedResponse {
  status: number;
  ok: boolean;
  body: unknown;
}

const etag = '"recorded-etag-placeholder"';

/**
 * Ids. Shaped like the real thing, spelled so nobody mistakes them for the account owner's.
 * `channel.id` and `playlist.id` are 24 characters, video ids 11, and the liked-videos playlist is
 * `LL` — all as observed.
 */
const CHANNEL = {
  a: 'UCrecordedchanne1aaaaaaa',
  b: 'UCrecordedchanne1bbbbbbb',
  c: 'UCrecordedchanne1ccccccc',
  /** Subscribed to, and never liked from: one of the 134 dead subscriptions in the recording. */
  dead: 'UCrecordedchanne1ddddddd',
  /** Appears only on the like side below, so it is liked-but-not-subscribed. */
  unsubscribed: 'UCrecordedchanne1eeeeeee',
} as const;

const LIKED_PLAYLIST_ID = 'LL';

const VIDEO = {
  ordinary: 'rtVideo0001',
  /** `statistics.likeCount` is omitted entirely on this one, exactly as it was on 1 of 148. */
  noLikeCount: 'rtVideo0002',
  /** Its like precedes its own publication by 14.17 h — the A1 defect, kept as a real case. */
  likedBeforePublish: 'rtVideo0003',
  /** Long-form, so `PT…H…M…S` has to parse. */
  longForm: 'rtVideo0004',
  /**
   * Requested from `videos.list` and NOT returned — the provider silently omits ids it cannot serve.
   * Two real ids went missing this way (`Hj0k5EcjbXw`, `iayfb2SGR6g`).
   */
  unhydrated: 'rtVideo0005',
} as const;

export const RECORDED_IDS = { CHANNEL, VIDEO, LIKED_PLAYLIST_ID } as const;

// ---------------------------------------------------------------------------
// channels.list — 1 item. Note `country`, which is what selects the regionCode
// for videoCategories.list.
// ---------------------------------------------------------------------------

export const CHANNELS_RESPONSE: RecordedResponse = {
  status: 200,
  ok: true,
  body: {
    kind: 'youtube#channelListResponse',
    etag,
    pageInfo: { totalResults: 1, resultsPerPage: 5 },
    items: [
      {
        kind: 'youtube#channel',
        etag,
        id: CHANNEL.a,
        snippet: {
          title: 'Recorded Channel Placeholder',
          description: '',
          customUrl: '@recorded-user',
          publishedAt: '2026-01-15T04:05:06.000000Z',
          country: 'IN',
          localized: { title: 'Recorded Channel Placeholder', description: '' },
        },
        contentDetails: {
          relatedPlaylists: { likes: LIKED_PLAYLIST_ID, uploads: CHANNEL.a.replace('UC', 'UU') },
        },
        statistics: {
          // Strings, not numbers. This is the fact the adapter must not "fix".
          viewCount: '4821',
          subscriberCount: '19',
          hiddenSubscriberCount: false,
          videoCount: '0',
        },
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// videoCategories.list — 31 items for regionCode IN, with the assignable flag.
// ---------------------------------------------------------------------------

export const VIDEO_CATEGORIES_RESPONSE: RecordedResponse = {
  status: 200,
  ok: true,
  body: {
    kind: 'youtube#videoCategoryListResponse',
    etag,
    items: [
      { kind: 'youtube#videoCategory', etag, id: '1', snippet: { channelId: CHANNEL.a, title: 'Film & Animation', assignable: true } },
      { kind: 'youtube#videoCategory', etag, id: '10', snippet: { channelId: CHANNEL.a, title: 'Music', assignable: true } },
      { kind: 'youtube#videoCategory', etag, id: '20', snippet: { channelId: CHANNEL.a, title: 'Gaming', assignable: true } },
      { kind: 'youtube#videoCategory', etag, id: '22', snippet: { channelId: CHANNEL.a, title: 'People & Blogs', assignable: true } },
      { kind: 'youtube#videoCategory', etag, id: '27', snippet: { channelId: CHANNEL.a, title: 'Education', assignable: true } },
    ],
  },
};

// ---------------------------------------------------------------------------
// playlists.list — 10 items. `contentDetails.itemCount` is a NUMBER, and the
// snippet carries `channelId` (unlike subscriptions).
// ---------------------------------------------------------------------------

export const PLAYLISTS_RESPONSE: RecordedResponse = {
  status: 200,
  ok: true,
  body: {
    kind: 'youtube#playlistListResponse',
    etag,
    pageInfo: { totalResults: 2, resultsPerPage: 5 },
    items: [
      {
        kind: 'youtube#playlist',
        etag,
        id: 'PLrecorded0000000001',
        snippet: {
          channelId: CHANNEL.a,
          title: 'Recorded Playlist One',
          description: '',
          publishedAt: '2024-07-01T10:00:00.000000Z',
          localized: { title: 'Recorded Playlist One', description: '' },
        },
        contentDetails: { itemCount: 122 },
      },
      {
        kind: 'youtube#playlist',
        etag,
        id: 'PLrecorded0000000002',
        snippet: {
          channelId: CHANNEL.a,
          title: 'Recorded Playlist Two',
          description: '',
          publishedAt: '2025-02-11T10:00:00.000000Z',
          localized: { title: 'Recorded Playlist Two', description: '' },
        },
        contentDetails: { itemCount: 1 },
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// subscriptions.list — paginated. No `categoryId` anywhere: 0 of 150 items had
// one, which is why per-channel divergence exists. `snippet.channelId` is the
// subscriber (the account owner), `snippet.resourceId.channelId` is the channel
// subscribed to.
// ---------------------------------------------------------------------------

const subscription = (subscribedTo: string, title: string, publishedAt: string) => ({
  kind: 'youtube#subscription',
  etag,
  id: `recorded-subscription-${subscribedTo.slice(-6)}`,
  snippet: {
    publishedAt,
    channelId: CHANNEL.a,
    title,
    description: 'Substituted channel description.',
    resourceId: { kind: 'youtube#channel', channelId: subscribedTo },
  },
});

export const SUBSCRIPTIONS_PAGES: RecordedResponse[] = [
  {
    status: 200,
    ok: true,
    body: {
      kind: 'youtube#subscriptionListResponse',
      etag,
      pageInfo: { totalResults: 5, resultsPerPage: 3 },
      // Truncation is the NORMAL case: the real read returned exactly 150 items with a token left.
      nextPageToken: 'recorded-subscriptions-token-1',
      items: [
        subscription(CHANNEL.a, 'Recorded Channel A', '2024-04-02T17:32:11.319303Z'),
        subscription(CHANNEL.b, 'Recorded Channel B', '2024-05-09T05:54:33.054199Z'),
        subscription(CHANNEL.dead, 'Recorded Dead Channel', '2026-09-23T04:51:11.922202Z'),
      ],
    },
  },
  {
    status: 200,
    ok: true,
    body: {
      kind: 'youtube#subscriptionListResponse',
      etag,
      pageInfo: { totalResults: 5, resultsPerPage: 3 },
      // A later page carries the previous token as well as the next one.
      prevPageToken: 'recorded-subscriptions-token-1',
      nextPageToken: 'recorded-subscriptions-token-2',
      items: [
        subscription(CHANNEL.c, 'Recorded Channel C', '2025-01-08T09:10:11.121314Z'),
        subscription(CHANNEL.unsubscribed, 'Recorded Channel E', '2025-06-30T22:33:44.556677Z'),
      ],
    },
  },
];

// ---------------------------------------------------------------------------
// playlistItems.list on the liked-videos playlist. `snippet.publishedAt` here is
// a LIKE-shaped time, NOT the video's publish time (0 of 148 pairs matched, and
// the spread ran to ~14 years) — but 15 of 148 landed up to 19.27 h BEFORE the
// video was published, which is the defect R1 keeps and counts.
// ---------------------------------------------------------------------------

const likedItem = (position: number, videoId: string, channelId: string, likedAt: string) => ({
  kind: 'youtube#playlistItem',
  etag,
  id: `recorded-playlist-item-${position}`,
  snippet: {
    publishedAt: likedAt,
    channelId: CHANNEL.a,
    title: 'Recorded Liked Video Title Placeholder',
    description: 'Substituted video description.',
    playlistId: LIKED_PLAYLIST_ID,
    position,
    resourceId: { kind: 'youtube#video', videoId },
    videoOwnerChannelId: channelId,
    videoOwnerChannelTitle: 'Recorded Owner Channel Placeholder',
  },
});

export const LIKES_PAGES: RecordedResponse[] = [
  {
    status: 200,
    ok: true,
    body: {
      kind: 'youtube#playlistItemListResponse',
      etag,
      pageInfo: { totalResults: 5, resultsPerPage: 3 },
      nextPageToken: 'recorded-likes-token-1',
      items: [
        likedItem(0, VIDEO.ordinary, CHANNEL.a, '2026-10-13T16:13:16Z'),
        likedItem(1, VIDEO.noLikeCount, CHANNEL.b, '2026-10-10T06:15:34Z'),
        likedItem(2, VIDEO.likedBeforePublish, CHANNEL.c, '2026-10-09T11:59:19Z'),
      ],
    },
  },
  {
    status: 200,
    ok: true,
    body: {
      kind: 'youtube#playlistItemListResponse',
      etag,
      pageInfo: { totalResults: 5, resultsPerPage: 3 },
      prevPageToken: 'recorded-likes-token-1',
      nextPageToken: 'recorded-likes-token-2',
      items: [
        likedItem(3, VIDEO.longForm, CHANNEL.a, '2026-10-05T20:00:00Z'),
        likedItem(4, VIDEO.unhydrated, CHANNEL.unsubscribed, '2026-10-01T08:00:00Z'),
      ],
    },
  },
];

// ---------------------------------------------------------------------------
// videos.list — batched. Five ids were requested and four came back: the provider
// drops ids it cannot serve with no error at all. `contentDetails.duration` is
// ISO-8601; `liveBroadcastContent` was `none` on all 148 hydrated videos, so the
// `P0D` livestream case is still UNTESTED against real data.
// ---------------------------------------------------------------------------

const video = (options: {
  videoId: string;
  channelId: string;
  channelTitle: string;
  categoryId: string;
  publishedAt: string;
  duration: string;
  viewCount: string;
  /** Omitted entirely when the channel hides it — never `"0"`. */
  likeCount?: string;
}) => ({
  kind: 'youtube#video',
  etag,
  id: options.videoId,
  snippet: {
    publishedAt: options.publishedAt,
    channelId: options.channelId,
    title: 'Recorded Liked Video Title Placeholder',
    description: 'Substituted video description.',
    channelTitle: options.channelTitle,
    localized: { title: 'Recorded Liked Video Title Placeholder', description: 'Substituted video description.' },
    categoryId: options.categoryId,
    defaultLanguage: 'en',
    defaultAudioLanguage: 'en',
    liveBroadcastContent: 'none',
  },
  contentDetails: {
    duration: options.duration,
    dimension: '2d',
    definition: 'hd',
    caption: 'false',
    licensedContent: true,
    projection: 'rectangular',
    regionRestriction: { allowed: ['IN'] },
  },
  statistics: {
    viewCount: options.viewCount,
    // NOTE: `likeCount` may be absent. Spread conditionally so the key genuinely does not exist.
    ...(options.likeCount === undefined ? {} : { likeCount: options.likeCount }),
    favoriteCount: '0',
    commentCount: '12',
  },
});

export const VIDEOS_RESPONSES: RecordedResponse[] = [
  {
    status: 200,
    ok: true,
    body: {
      kind: 'youtube#videoListResponse',
      etag,
      pageInfo: { totalResults: 4, resultsPerPage: 5 },
      items: [
        video({
          videoId: VIDEO.ordinary,
          channelId: CHANNEL.a,
          channelTitle: 'Recorded Channel A',
          categoryId: '10',
          publishedAt: '2026-10-09T15:30:36Z',
          duration: 'PT13M51S',
          viewCount: '12043',
          likeCount: '311',
        }),
        video({
          videoId: VIDEO.noLikeCount,
          channelId: CHANNEL.b,
          channelTitle: 'Recorded Channel B',
          categoryId: '27',
          publishedAt: '2026-10-08T11:00:00Z',
          duration: 'PT9M2S',
          viewCount: '804',
          // likeCount deliberately omitted.
        }),
        video({
          videoId: VIDEO.likedBeforePublish,
          channelId: CHANNEL.c,
          channelTitle: 'Recorded Channel C',
          categoryId: '20',
          // Published AFTER the like above, by 13.60 h. Physically impossible for a like.
          publishedAt: '2026-10-10T01:35:30Z',
          duration: 'PT1H13M25S',
          viewCount: '251003',
          likeCount: '9012',
        }),
        video({
          videoId: VIDEO.longForm,
          channelId: CHANNEL.a,
          channelTitle: 'Recorded Channel A',
          categoryId: '24',
          publishedAt: '2024-01-02T03:04:05Z',
          duration: 'PT3H18M15S',
          viewCount: '980',
          likeCount: '44',
        }),
      ],
    },
  },
];

// ---------------------------------------------------------------------------
// A deliberately invalid token. This one must NEVER be read as "you have
// nothing": the read failed, so every source it touched is `unavailable`. Note
// the reason is nested under `error`, next to a STRING `status`.
// ---------------------------------------------------------------------------

export const BAD_TOKEN_RESPONSE: RecordedResponse = {
  status: 401,
  ok: false,
  body: {
    error: {
      code: 401,
      message: 'Substituted: the request had invalid credentials.',
      errors: [
        {
          message: 'Substituted: invalid credentials.',
          domain: 'global',
          reason: 'authError',
          location: 'Authorization',
          locationType: 'header',
        },
      ],
      status: 'UNAUTHENTICATED',
    },
  },
};

/** A quota refusal, which is also a failure and must also never read as `empty`. */
export const QUOTA_EXCEEDED_RESPONSE: RecordedResponse = {
  status: 403,
  ok: false,
  body: {
    error: {
      code: 403,
      message: 'Substituted: quota exceeded.',
      errors: [{ message: 'Substituted: quota exceeded.', domain: 'youtube.quota', reason: 'quotaExceeded' }],
      status: 'RESOURCE_EXHAUSTED',
    },
  },
};

// ---------------------------------------------------------------------------
// Facts the shape above encodes, in one place, so a test can assert the adapter
// honoured them without restating the payloads.
// ---------------------------------------------------------------------------

export const RECORDED_FACTS = {
  /** `subscriberCount` is a string in the recording ("19"), never a number. */
  subscriberCountIsString: true,
  /** `nextPageToken` still existed after the 3-page cap on BOTH collections (150 items each). */
  truncationIsNormal: true,
  /** Subscriptions carry no category, so `RawSubscription.categoryId` is always null live. */
  subscriptionsCarryNoCategory: true,
  /**
   * `videos.list` was asked for 5 ids here and returned 4. Measured: 150 requested, 148 returned.
   * Those likes are dropped and counted under `likes-missing-metadata`.
   */
  requestedVideoIds: 5,
  returnedVideoIds: 4,
  /** A like that precedes its own video's publication. Measured: 15 of 148, by 0.89 h to 19.27 h. */
  likePrecedesPublishMs: Date.parse('2026-10-09T11:59:19Z') - Date.parse('2026-10-10T01:35:30Z'),
  /** No livestream appeared, so the `P0D` → null rule is still unproven on real data. */
  livestreamObserved: false,
  /** HTTP status carries the failure; the reason lives at `error.errors[0].reason`. */
  authFailure: { status: 401, reason: 'authError', errorStatus: 'UNAUTHENTICATED' },
} as const;
