/**
 * Provider payloads -> the `Raw*` contract the analysis layer already consumes.
 *
 * Every mapping decision here encodes something the step-0 recording against a live account
 * (2026-10-17) actually showed, not something the API documentation implies:
 *
 *   - `statistics.*` arrive as numeric STRINGS. An absent value stays `null` and never becomes 0:
 *     a hidden like count read as 0 would fabricate an obscurity finding out of a measurement we
 *     never had (measured: 1 of 148 videos omitted `likeCount` entirely).
 *   - `contentDetails.duration` can be `P0D` for a livestream. That is `null`, not 0 seconds.
 *   - `subscriptions.list` carries no category at all (measured: 0 of 150), so every
 *     `RawSubscription.categoryId` is `null`. The per-channel divergence signal exists because of it.
 *   - On a subscription, `snippet.channelId` is the SUBSCRIBER — the account owner. The channel
 *     being subscribed to is `snippet.resourceId.channelId`. Getting these backwards would attribute
 *     every subscription to the user's own channel.
 *   - An offset-less date-time is rejected. It is a time in an unknown zone, and silently shifting it
 *     would corrupt the hour histogram the late-night flag is computed from.
 *
 * `videos.list` silently omits ids it cannot serve (measured: 148 items returned for 150 ids
 * requested, across three HTTP 200 responses, with no error at all). A like with no hydrated
 * metadata is dropped rather than invented, and the count is returned so it can be reported.
 *
 * No `process.env` reads: the client is passed in, already carrying its token.
 */

import type {
  DataSourceStatus,
  RawChannel,
  RawLikedVideo,
  RawPlaylist,
  RawSubscription,
} from '../analysis/types';
import { asRecord, type ClientOutcome, type PagedOutcome, type YouTubeClient } from './client';

/** A real account returned 150 liked videos with a `nextPageToken` still remaining, so the cap bites. */
const MAX_LIKES_PAGES = 3;
const MAX_SUBSCRIPTION_PAGES = 3;
const PAGE_SIZE = '50';
/** `playlists.list` is capped at 25 by the API itself; one page is the cap, and a leftover `nextPageToken` is reported as truncation. */
const PLAYLIST_PAGE_SIZE = '25';
/** `videos.list` accepts up to 50 ids per request. One request per 50 ids, never one per id. */
const VIDEOS_PER_REQUEST = 50;

/**
 * `YYYY-MM-DDThh:mm:ss[.sss](Z|±hh:mm)`. The recording showed every timestamp ending in `Z` and
 * none carrying an offset, but both forms are real UTC and both are accepted; what is rejected is a
 * value with no zone at all, which cannot be placed on a clock.
 */
const OFFSET_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const ISO_DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function stringOrNull(value: unknown): string | null {
  const text = asString(value);
  return text.length > 0 ? text : null;
}

/**
 * A count the provider sent as a numeric string (`"148"`), or `null`. Never 0 for an absent value:
 * "we were not told" and "there are none" are different facts, and only one of them is a measurement.
 */
function countOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function offsetTimestamp(value: unknown): string | null {
  return typeof value === 'string' && OFFSET_TIMESTAMP.test(value) ? value : null;
}

/**
 * ISO-8601 duration -> seconds, or `null` when it is not a length we can measure. `P0D` is what a
 * livestream reports, and a stream has no length; reading it as 0 would call every livestream a
 * Short. (Untested against real data: the recorded account had no livestream.)
 */
function parseIsoDuration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  if (value === 'P0D') return null;
  const match = ISO_DURATION.exec(value);
  if (match === null) return null;
  const [, days, hours, minutes, seconds] = match;
  return (
    Number(days ?? 0) * 86_400 +
    Number(hours ?? 0) * 3_600 +
    Number(minutes ?? 0) * 60 +
    Number(seconds ?? 0)
  );
}

function snippetOf(item: Record<string, unknown>): Record<string, unknown> {
  return asRecord(item['snippet']);
}

/** One page's items, with the status the outcome carries. */
function readItems<T>(outcome: ClientOutcome<T[]>): { status: DataSourceStatus; items: T[] } {
  if (outcome.kind === 'unavailable') return { status: 'unavailable', items: [] };
  if (outcome.kind === 'empty') return { status: 'empty', items: [] };
  return { status: outcome.kind === 'truncated' ? 'truncated' : 'ok', items: outcome.value };
}

/** Several pages' items, with the status the outcome carries. */
function readPaged<T>(outcome: PagedOutcome<T>): { status: DataSourceStatus; items: T[] } {
  if (outcome.kind === 'unavailable') return { status: 'unavailable', items: [] };
  if (outcome.kind === 'empty') return { status: 'empty', items: [] };
  return { status: outcome.kind, items: outcome.items };
}

export interface ChannelResult {
  channel: RawChannel | null;
  /** `contentDetails.relatedPlaylists.likes`. Everything about likes depends on this, so it is read first. */
  likesPlaylistId: string | null;
  /** `snippet.country`, the only source of the region code `videoCategories.list` needs. */
  regionCode: string | null;
  status: DataSourceStatus;
  itemCount: number;
}

export async function fetchChannel(client: YouTubeClient): Promise<ChannelResult> {
  const outcome = await client.get<Record<string, unknown>>('channels', {
    part: 'snippet,contentDetails,statistics',
    mine: 'true',
  });
  const { status, items } = readItems(outcome);

  const item = items[0];
  if (item === undefined) {
    return { channel: null, likesPlaylistId: null, regionCode: null, status, itemCount: items.length };
  }

  const snippet = snippetOf(item);
  const statistics = asRecord(item['statistics']);
  const related = asRecord(asRecord(item['contentDetails'])['relatedPlaylists']);

  const channelId = stringOrNull(item['id']);
  const title = stringOrNull(snippet['title']);
  // A channel we cannot name or identify is reported unreadable rather than given an invented id.
  if (channelId === null || title === null) {
    return {
      channel: null,
      likesPlaylistId: stringOrNull(related['likes']),
      regionCode: null,
      status: 'unavailable',
      itemCount: items.length,
    };
  }

  // A channel that hides its subscriber count omits the number; `hiddenSubscriberCount: false` was
  // measured, and the hidden case must be `null` rather than 0 subscribers.
  const subscriberCount =
    statistics['hiddenSubscriberCount'] === true ? null : countOrNull(statistics['subscriberCount']);

  return {
    channel: { channelId, title, subscriberCount },
    likesPlaylistId: stringOrNull(related['likes']),
    regionCode: stringOrNull(snippet['country']),
    status,
    itemCount: items.length,
  };
}

export interface SubscriptionsResult {
  items: RawSubscription[];
  status: DataSourceStatus;
  itemCount: number;
}

export async function fetchSubscriptions(client: YouTubeClient): Promise<SubscriptionsResult> {
  const outcome = await client.listAll<Record<string, unknown>>(
    'subscriptions',
    { part: 'snippet', mine: 'true', maxResults: PAGE_SIZE },
    MAX_SUBSCRIPTION_PAGES,
  );
  const { status, items } = readPaged(outcome);

  const subscriptions: RawSubscription[] = [];
  for (const item of items) {
    const snippet = snippetOf(item);
    // The channel subscribed TO. `snippet.channelId` is the subscriber, which is the account owner.
    const channelId = stringOrNull(asRecord(snippet['resourceId'])['channelId']);
    const subscribedAt = offsetTimestamp(snippet['publishedAt']);
    // Both are structurally required by `RawSubscription`; a record missing either cannot be
    // represented. The recording showed 150 of 150 carrying both, so this is a defensive path.
    if (channelId === null || subscribedAt === null) continue;

    subscriptions.push({
      channelId,
      channelTitle: asString(snippet['title']),
      // Measured: subscriptions carry no category at all (0 of 150). Resolving one costs a call per
      // channel, which the plan rejected, so this stays null — and the per-channel divergence signal
      // covers what the category-based rule therefore cannot.
      categoryId: null,
      subscribedAt,
    });
  }

  return { items: subscriptions, status, itemCount: items.length };
}

export interface LikedVideosResult {
  items: RawLikedVideo[];
  status: DataSourceStatus;
  /** Like records the provider listed, before hydration. */
  itemCount: number;
  /** Likes the provider listed that `videos.list` returned no metadata for (locked decision R2). */
  droppedForMissingMetadata: number;
  /** Likes whose `likedAt` precedes the video's publication (locked decision R1). */
  likesBeforePublish: number;
  videos: { status: DataSourceStatus; itemCount: number };
}

interface Hydration {
  ok: boolean;
  status: DataSourceStatus;
  itemCount: number;
  byId: Map<string, Record<string, unknown>>;
}

async function hydrate(client: YouTubeClient, videoIds: string[]): Promise<Hydration> {
  const byId = new Map<string, Record<string, unknown>>();
  if (videoIds.length === 0) return { ok: true, status: 'empty', itemCount: 0, byId };

  let sawItems = false;
  for (let index = 0; index < videoIds.length; index += VIDEOS_PER_REQUEST) {
    const batch = videoIds.slice(index, index + VIDEOS_PER_REQUEST);
    const outcome = await client.get<Record<string, unknown>>('videos', {
      // Up to 50 comma-separated ids in ONE request, never a request per id.
      part: 'snippet,statistics,contentDetails',
      id: batch.join(','),
    });
    const read = readItems(outcome);
    if (read.status === 'unavailable') {
      // A half-hydrated library would look complete while being wrong, so the whole source fails
      // rather than quietly losing whichever batch went missing.
      return { ok: false, status: 'unavailable', itemCount: byId.size, byId };
    }
    if (read.items.length > 0) sawItems = true;
    for (const item of read.items) {
      const id = stringOrNull(item['id']);
      if (id !== null) byId.set(id, item);
    }
  }

  return { ok: true, status: sawItems ? 'ok' : 'empty', itemCount: byId.size, byId };
}

export async function fetchLikedVideos(
  client: YouTubeClient,
  likesPlaylistId: string,
): Promise<LikedVideosResult> {
  const outcome = await client.listAll<Record<string, unknown>>(
    'playlistItems',
    { part: 'snippet', playlistId: likesPlaylistId, maxResults: PAGE_SIZE },
    MAX_LIKES_PAGES,
  );
  const { status, items } = readPaged(outcome);

  // `playlistItems.list` -> `snippet.publishedAt` is when the item was added to the likes playlist,
  // which is the like time. Proven against the recording: 0 of 148 pairs matched the video's publish
  // date and the spread ran to ~14 years.
  const likeRecords: { videoId: string; likedAt: string }[] = [];
  for (const item of items) {
    const snippet = snippetOf(item);
    const videoId = stringOrNull(asRecord(snippet['resourceId'])['videoId']);
    const likedAt = offsetTimestamp(snippet['publishedAt']);
    if (videoId === null || likedAt === null) continue;
    likeRecords.push({ videoId, likedAt });
  }

  const hydrated = await hydrate(
    client,
    likeRecords.map((like) => like.videoId),
  );

  if (!hydrated.ok) {
    return {
      items: [],
      status: 'unavailable',
      itemCount: likeRecords.length,
      droppedForMissingMetadata: 0,
      likesBeforePublish: 0,
      videos: { status: 'unavailable', itemCount: hydrated.itemCount },
    };
  }

  const likedVideos: RawLikedVideo[] = [];
  let droppedForMissingMetadata = 0;
  let likesBeforePublish = 0;

  for (const like of likeRecords) {
    const video = hydrated.byId.get(like.videoId);
    const snippet = video === undefined ? null : snippetOf(video);

    // `videos.list` omits ids it cannot serve, with no error. `RawLikedVideo` requires a publication
    // date and a title, and inventing either would fabricate evidence, so the like is dropped and
    // counted rather than guessed at (R2).
    if (video === undefined || snippet === null) {
      droppedForMissingMetadata += 1;
      continue;
    }

    const videoPublishedAt = offsetTimestamp(snippet['publishedAt']);
    const title = stringOrNull(snippet['title']);
    const channelId = stringOrNull(snippet['channelId']);

    if (videoPublishedAt === null || title === null || channelId === null) {
      droppedForMissingMetadata += 1;
      continue;
    }

    // The provider's own timestamp can precede the video's publication (measured: 15 of 148, by
    // 0.89 h to 19.27 h, none a premiere or livestream). That is impossible for a real like, but the
    // item is real data and the field is overwhelmingly like-shaped, so it is kept exactly as sent,
    // never clamped, and counted here so the report can say so (R1).
    if (Date.parse(like.likedAt) < Date.parse(videoPublishedAt)) likesBeforePublish += 1;

    likedVideos.push({
      videoId: like.videoId,
      title,
      channelId,
      channelTitle: asString(snippet['channelTitle']),
      categoryId: stringOrNull(snippet['categoryId']),
      videoPublishedAt,
      likedAt: like.likedAt,
      durationSeconds: parseIsoDuration(asRecord(video['contentDetails'])['duration']),
      viewCount: countOrNull(asRecord(video['statistics'])['viewCount']),
      likeCount: countOrNull(asRecord(video['statistics'])['likeCount']),
    });
  }

  return {
    items: likedVideos,
    status,
    itemCount: likeRecords.length,
    droppedForMissingMetadata,
    likesBeforePublish,
    videos: { status: hydrated.status, itemCount: hydrated.itemCount },
  };
}

export interface PlaylistsResult {
  items: RawPlaylist[];
  status: DataSourceStatus;
  itemCount: number;
}

export async function fetchPlaylists(client: YouTubeClient): Promise<PlaylistsResult> {
  // One page is the cap: `playlists.list` tops out at 25 results, and any `nextPageToken` that
  // survives it is reported as truncation rather than silently dropped.
  const outcome = await client.listAll<Record<string, unknown>>(
    'playlists',
    { part: 'snippet,contentDetails', mine: 'true', maxResults: PLAYLIST_PAGE_SIZE },
    1,
  );
  const { status, items } = readPaged(outcome);

  const playlists: RawPlaylist[] = [];
  for (const item of items) {
    const playlistId = stringOrNull(item['id']);
    if (playlistId === null) continue;
    playlists.push({
      playlistId,
      title: asString(snippetOf(item)['title']),
      // The declared total is the only count there is: playlist contents are deliberately never
      // paged, so there is no page size for it to disagree with.
      itemCount: countOrNull(asRecord(item['contentDetails'])['itemCount']) ?? 0,
    });
  }

  return { items: playlists, status, itemCount: items.length };
}

export interface CategoryNamesResult {
  names: Record<string, string>;
  status: DataSourceStatus;
  itemCount: number;
}

export async function fetchCategoryNames(
  client: YouTubeClient,
  regionCode: string | null,
): Promise<CategoryNamesResult> {
  // `videoCategories.list` needs either an `id` or a `regionCode`, and the channel's country is the
  // only place a region code comes from. Without it this is a read that could not be attempted —
  // `'unavailable'`, not `'empty'` — and no request is made.
  if (regionCode === null) return { names: {}, status: 'unavailable', itemCount: 0 };

  const outcome = await client.get<Record<string, unknown>>('videoCategories', {
    part: 'snippet',
    regionCode,
  });
  const { status, items } = readItems(outcome);

  const names: Record<string, string> = {};
  for (const item of items) {
    const id = stringOrNull(item['id']);
    const title = stringOrNull(snippetOf(item)['title']);
    if (id !== null && title !== null) names[id] = title;
  }

  return { names, status, itemCount: items.length };
}
