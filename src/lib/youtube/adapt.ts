/**
 * The adapter: live provider data in, the contract the analysis engine already consumes out.
 *
 * It assembles a `RawActivity` and reports what the read could not answer. It does not analyse, score
 * or phrase anything, and it never throws: a source that failed contributes an empty array plus an
 * `'unavailable'` status and the caller decides what that means. Turning a failed read into an empty
 * library would tell the visitor something false about their own account.
 *
 * This is also the only place that knows two facts the analysis layer structurally cannot:
 *   - how many liked videos YouTube declined to describe (`videos.list` silently omits ids it cannot
 *     serve — measured 148 items returned for 150 ids, across three HTTP 200 responses with no error);
 *   - how many likes carry a timestamp earlier than the video's own publish date (measured 15 of 148,
 *     by 0.89 h to 19.27 h, none of them a livestream or a premiere).
 * Both are reported as warnings rather than folded in silently. Neither is a reason to drop or adjust
 * the underlying record.
 *
 * No `process.env` reads: the access token arrives as an argument.
 */

import type {
  AnalysisWarning,
  DataSourceReport,
  RawActivity,
  RawLikedVideo,
} from '../analysis/types';
import { createYouTubeClient, type YouTubeFetch } from './client';
import {
  fetchCategoryNames,
  fetchChannel,
  fetchLikedVideos,
  fetchPlaylists,
  fetchSubscriptions,
} from './sources';

export interface CollectedActivity {
  activity: RawActivity;
  warnings: AnalysisWarning[];
}

export interface CollectActivityParams {
  accessToken: string;
  /** Injected for tests. Defaults to the global fetch. */
  fetch?: YouTubeFetch;
  /** Injected for tests, so `fetchedAt` is deterministic without stubbing a global clock. */
  now?: () => number;
}

export async function collectActivity({
  accessToken,
  fetch: fetchImpl,
  now = Date.now,
}: CollectActivityParams): Promise<CollectedActivity> {
  const client = createYouTubeClient(accessToken, fetchImpl ? { fetch: fetchImpl } : {});

  // The channel has to go first and alone: it carries the likes playlist id, and without that id the
  // liked-videos read cannot even be attempted. Everything else can run at the same time.
  const channel = await fetchChannel(client);

  const [subscriptions, likes, playlists, categories] = await Promise.all([
    fetchSubscriptions(client),
    channel.likesPlaylistId === null
      ? Promise.resolve({
          items: [] as RawLikedVideo[],
          // A read that could not be attempted is `'unavailable'`, never `'empty'`.
          status: 'unavailable' as const,
          itemCount: 0,
          droppedForMissingMetadata: 0,
          likesBeforePublish: 0,
          videos: { status: 'unavailable' as const, itemCount: 0 },
        })
      : fetchLikedVideos(client, channel.likesPlaylistId),
    fetchPlaylists(client),
    fetchCategoryNames(client, channel.regionCode),
  ]);

  // Category names need the region code, which only the channel call produces, so the two run at the
  // same time and the resolution has to happen here. When the category read itself failed, the
  // provider's raw id is left alone: nulling every id then would push the entire library into the
  // uncategorised bucket and read as "this user likes nothing in particular" — the same false-absence
  // mistake, one layer down.
  const likedVideos =
    categories.status === 'unavailable'
      ? likes.items
      : likes.items.map((video) =>
          video.categoryId !== null && !(video.categoryId in categories.names)
            ? { ...video, categoryId: null }
            : video,
        );

  const warnings: AnalysisWarning[] = [];

  if (likes.droppedForMissingMetadata > 0) {
    warnings.push({
      code: 'likes-missing-metadata',
      message:
        `YouTube returned no metadata for ${likes.droppedForMissingMetadata} of the videos you liked, ` +
        `so they were left out of the analysis rather than given details we were never sent.`,
      affected: likes.droppedForMissingMetadata,
    });
  }

  if (likes.likesBeforePublish > 0) {
    warnings.push({
      code: 'like-before-publish',
      message:
        `${likes.likesBeforePublish} likes carry a timestamp earlier than the video's publish date, ` +
        `which is what YouTube reported. They are counted where they landed rather than adjusted.`,
      affected: likes.likesBeforePublish,
    });
  }

  const sources: DataSourceReport[] = [
    { source: 'channel', status: channel.status, itemCount: channel.itemCount },
    { source: 'likes', status: likes.status, itemCount: likes.itemCount },
    { source: 'subscriptions', status: subscriptions.status, itemCount: subscriptions.itemCount },
    { source: 'playlists', status: playlists.status, itemCount: playlists.itemCount },
    { source: 'videos', status: likes.videos.status, itemCount: likes.videos.itemCount },
    { source: 'videoCategories', status: categories.status, itemCount: categories.itemCount },
  ];

  return {
    activity: {
      channel: channel.channel,
      likedVideos,
      subscriptions: subscriptions.items,
      playlists: playlists.items,
      categoryNames: categories.names,
      fetchedAt: new Date(now()).toISOString(),
      sources,
    },
    warnings,
  };
}
