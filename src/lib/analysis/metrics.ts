/**
 * Signal extraction: sanitized records in, measured facts out.
 *
 * Every number here is a direct function of the input. There is no scoring and no prose in this
 * module, and nothing here infers *consumption*. Counts are of things the user did
 * (liked, subscribed, saved), never of things we assume they watched.
 *
 * Where a metric needs a field that some records lack (duration, view count, dates), the
 * denominator is the records that *had* the field, not all records. That keeps a partially hydrated
 * snapshot from reporting a fake 100%.
 */

import {
  DAY_MS,
  HOUR_MS,
  LATE_NIGHT_END_HOUR,
  LATE_NIGHT_START_HOUR,
  OBSCURE_VIEW_THRESHOLD,
  OLD_CONTENT_DAYS,
  SHORT_FORM_MAX_SECONDS,
} from './config';
import { matchKeywordBuckets, matchSubscriptionChannel } from './keywords';
import type { SanitizedActivity } from './sanitize';
import type {
  CategorySignal,
  HourSignal,
  KeywordBucketSignal,
  SignalSet,
} from './types';
import { KEYWORD_BUCKETS } from './config';
import { maxCountInWindow, median, ratio, round, toLocalParts } from './util';

export const UNCATEGORISED_ID = 'uncategorised';

function categoryDisplayName(categoryId: string | null, names: Map<string, string>): string {
  if (categoryId === null) return 'Uncategorised';
  return names.get(categoryId) ?? `Category ${categoryId}`;
}

/** Stable group key for a liked video's channel. */
function channelKey(channelId: string, channelTitle: string): string {
  if (channelId.length > 0) return channelId;
  if (channelTitle.length > 0) return `title:${channelTitle}`;
  return 'unknown';
}

function buildCategories(activity: SanitizedActivity): CategorySignal[] {
  const likedCounts = new Map<string, number>();
  const subscribedCounts = new Map<string, number>();

  for (const like of activity.likes) {
    const key = like.categoryId ?? UNCATEGORISED_ID;
    likedCounts.set(key, (likedCounts.get(key) ?? 0) + 1);
  }
  for (const sub of activity.subscriptions) {
    const key = sub.categoryId ?? UNCATEGORISED_ID;
    subscribedCounts.set(key, (subscribedCounts.get(key) ?? 0) + 1);
  }

  const totalLikes = activity.likes.length;
  const totalSubs = activity.subscriptions.length;
  const keys = new Set([...likedCounts.keys(), ...subscribedCounts.keys()]);

  const categories: CategorySignal[] = [];
  for (const key of keys) {
    const categoryId = key === UNCATEGORISED_ID ? null : key;
    const likedCount = likedCounts.get(key) ?? 0;
    const subscribedCount = subscribedCounts.get(key) ?? 0;
    const likedShare = ratio(likedCount, totalLikes);
    const subscribedShare = ratio(subscribedCount, totalSubs);
    categories.push({
      categoryId,
      categoryName: categoryDisplayName(categoryId, activity.categoryNames),
      likedCount,
      likedShare,
      subscribedCount,
      subscribedShare,
      divergence: round(subscribedShare - likedShare),
    });
  }

  categories.sort((a, b) => {
    if (b.likedCount !== a.likedCount) return b.likedCount - a.likedCount;
    if (b.subscribedCount !== a.subscribedCount) return b.subscribedCount - a.subscribedCount;
    if (a.categoryName !== b.categoryName) return a.categoryName < b.categoryName ? -1 : 1;
    if (a.categoryId === b.categoryId) return 0;
    if (a.categoryId === null) return 1;
    if (b.categoryId === null) return -1;
    return a.categoryId < b.categoryId ? -1 : 1;
  });

  return categories;
}

function buildKeywords(activity: SanitizedActivity): KeywordBucketSignal[] {
  const totalLikes = activity.likes.length;
  const totalSubs = activity.subscriptions.length;

  return KEYWORD_BUCKETS.map((bucket) => {
    const matchedTitles: string[] = [];
    for (const like of activity.likes) {
      if (bucket.pattern.test(like.title)) matchedTitles.push(like.title);
    }
    let subscribedMatchCount = 0;
    for (const sub of activity.subscriptions) {
      if (matchSubscriptionChannel(sub.channelTitle).includes(bucket.id)) subscribedMatchCount += 1;
    }
    return {
      id: bucket.id,
      label: bucket.label,
      likedMatchCount: matchedTitles.length,
      likedShare: ratio(matchedTitles.length, totalLikes),
      subscribedMatchCount,
      subscribedShare: ratio(subscribedMatchCount, totalSubs),
      sampleTitles: matchedTitles.slice(0, 5),
    } satisfies KeywordBucketSignal;
  });
}

interface HourAnalysis {
  hours: HourSignal[];
  lateNightShare: number;
  peakLikeHour: number | null;
}

function buildLikeHours(activity: SanitizedActivity, timeZone: string): HourAnalysis {
  const counts = new Array<number>(24).fill(0);
  let denominator = 0;

  for (const like of activity.likes) {
    if (like.likedAtMs === null) continue;
    const parts = toLocalParts(like.likedAtMs, timeZone);
    if (parts === null) continue;
    const index = parts.hour;
    counts[index] = (counts[index] ?? 0) + 1;
    denominator += 1;
  }

  const hours: HourSignal[] = counts.map((count, hour) => ({
    hour,
    count,
    share: ratio(count, denominator),
  }));

  let lateNightCount = 0;
  for (let hour = LATE_NIGHT_START_HOUR; hour < LATE_NIGHT_END_HOUR; hour += 1) {
    lateNightCount += counts[hour] ?? 0;
  }

  let peakLikeHour: number | null = null;
  let peakCount = 0;
  // Lowest hour wins ties, which keeps the output stable for evenly distributed data.
  for (let hour = 0; hour < 24; hour += 1) {
    const count = counts[hour] ?? 0;
    if (count > peakCount) {
      peakCount = count;
      peakLikeHour = hour;
    }
  }

  return {
    hours,
    lateNightShare: ratio(lateNightCount, denominator),
    peakLikeHour: denominator > 0 ? peakLikeHour : null,
  };
}

function buildVelocity(activity: SanitizedActivity, timeZone: string) {
  const timestamps = activity.subscriptions
    .map((sub) => sub.subscribedAtMs)
    .filter((ms): ms is number => ms !== null)
    .sort((a, b) => a - b);

  const gaps: number[] = [];
  for (let i = 1; i < timestamps.length; i += 1) {
    const previous = timestamps[i - 1];
    const current = timestamps[i];
    if (previous === undefined || current === undefined) continue;
    gaps.push((current - previous) / HOUR_MS);
  }

  const days = new Set<string>();
  for (const ms of timestamps) {
    const parts = toLocalParts(ms, timeZone);
    if (parts !== null) days.add(parts.dateKey);
  }

  const first = timestamps[0];
  const last = timestamps[timestamps.length - 1];
  const spanDays =
    first === undefined || last === undefined ? 0 : round((last - first) / DAY_MS);

  return {
    maxIn24h: maxCountInWindow(timestamps, DAY_MS),
    maxIn7d: maxCountInWindow(timestamps, 7 * DAY_MS),
    medianGapHours: median(gaps),
    activeDays: days.size,
    spanDays,
  };
}

function buildShortForm(activity: SanitizedActivity) {
  const withDuration = activity.likes.filter((like) => like.durationSeconds !== null);
  const count = withDuration.filter(
    (like) => (like.durationSeconds ?? 0) < SHORT_FORM_MAX_SECONDS,
  ).length;
  return {
    thresholdSeconds: SHORT_FORM_MAX_SECONDS,
    count,
    share: ratio(count, withDuration.length),
    denominator: withDuration.length,
  };
}

function buildObscurity(activity: SanitizedActivity) {
  const views = activity.likes
    .map((like) => like.viewCount)
    .filter((value): value is number => value !== null);
  const under = views.filter((value) => value < OBSCURE_VIEW_THRESHOLD);
  return {
    medianViewCount: median(views),
    countUnderThreshold: under.length,
    shareUnderThreshold: ratio(under.length, views.length),
    threshold: OBSCURE_VIEW_THRESHOLD,
    denominator: views.length,
  };
}

function buildRecencyLag(activity: SanitizedActivity) {
  const lags: number[] = [];
  for (const like of activity.likes) {
    if (like.likedAtMs === null || like.videoPublishedAtMs === null) continue;
    // Clamped at 0: a video cannot be liked before it was published, so a negative lag is bad data.
    lags.push(Math.max(0, (like.likedAtMs - like.videoPublishedAtMs) / DAY_MS));
  }
  const old = lags.filter((lag) => lag > OLD_CONTENT_DAYS);
  return {
    medianDays: median(lags),
    countOlderThanYear: old.length,
    shareOlderThanYear: ratio(old.length, lags.length),
    denominator: lags.length,
  };
}

function buildConcentration(activity: SanitizedActivity) {
  const counts = new Map<string, { count: number; channelTitle: string; channelId: string }>();
  for (const like of activity.likes) {
    const key = channelKey(like.channelId, like.channelTitle);
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else
      counts.set(key, {
        count: 1,
        channelTitle: like.channelTitle,
        channelId: like.channelId,
      });
  }

  let topKey: string | null = null;
  let topCount = 0;
  // Sorted iteration for a deterministic winner when counts tie.
  for (const key of [...counts.keys()].sort()) {
    const entry = counts.get(key);
    if (!entry) continue;
    if (entry.count > topCount) {
      topCount = entry.count;
      topKey = key;
    }
  }

  const total = activity.likes.length;
  let herfindahl = 0;
  for (const entry of counts.values()) {
    const share = total > 0 ? entry.count / total : 0;
    herfindahl += share * share;
  }

  const top = topKey === null ? null : counts.get(topKey) ?? null;
  return {
    topChannel:
      top === null
        ? null
        : {
            channelId: top.channelId.length > 0 ? top.channelId : topKey ?? 'unknown',
            channelTitle: top.channelTitle.length > 0 ? top.channelTitle : 'an unnamed channel',
            count: top.count,
          },
    topChannelShare: ratio(topCount, total),
    herfindahl: round(herfindahl),
  };
}

/**
 * Subscriptions the user follows but has never liked a video from, measured per channel.
 *
 * `subscriptions.list` returns no category, so the category-based divergence in `buildCategories` can only
 * fire when a subscription carries one — which the live adapter never supplies. This needs nothing beyond the
 * two channel ids already held, so it works on real data at no extra cost.
 *
 * Counts only, deliberately: this block feeds the model prompt and the evidence panel, and channel titles
 * name the account owner's own subscriptions. `channelKey` is reused so this can never disagree with the
 * concentration metric about what "the same channel" means.
 */
function buildDivergence(activity: SanitizedActivity): SignalSet['divergence'] {
  const likedChannelKeys = new Set(
    activity.likes.map((like) => channelKey(like.channelId, like.channelTitle)),
  );
  const subscribedChannelKeys = new Set(
    activity.subscriptions.map((sub) => channelKey(sub.channelId, sub.channelTitle)),
  );

  // Counted per subscription record, not per distinct channel, so the numerator and denominator stay
  // consistent with the `counts.subscriptions` the report shows.
  let deadSubscriptionCount = 0;
  for (const sub of activity.subscriptions) {
    if (!likedChannelKeys.has(channelKey(sub.channelId, sub.channelTitle))) deadSubscriptionCount += 1;
  }

  let likedButNotSubscribedCount = 0;
  for (const key of likedChannelKeys) {
    if (!subscribedChannelKeys.has(key)) likedButNotSubscribedCount += 1;
  }

  return {
    deadSubscriptionCount,
    // `ratio` already returns 0 for a zero denominator, so this is never NaN.
    deadSubscriptionShare: ratio(deadSubscriptionCount, activity.subscriptions.length),
    likedButNotSubscribedCount,
    subscriptionDenominator: activity.subscriptions.length,
    likedChannelDenominator: likedChannelKeys.size,
  };
}

export function buildSignalSet(activity: SanitizedActivity, timeZone: string): SignalSet {
  const categories = buildCategories(activity);
  const hours = buildLikeHours(activity, timeZone);
  const distinctLikedChannels = new Set(
    activity.likes.map((like) => channelKey(like.channelId, like.channelTitle)),
  ).size;
  const distinctCategories = new Set(
    activity.likes.map((like) => like.categoryId).filter((id): id is string => id !== null),
  ).size;
  const playlistItems = activity.playlists.reduce((sum, playlist) => sum + playlist.itemCount, 0);

  return {
    generatedAt: activity.fetchedAtMs === null ? '' : new Date(activity.fetchedAtMs).toISOString(),
    timeZone,
    counts: {
      likedVideos: activity.likes.length,
      subscriptions: activity.subscriptions.length,
      playlists: activity.playlists.length,
      playlistItems,
      distinctLikedChannels,
      distinctCategories,
      total: activity.likes.length + activity.subscriptions.length + activity.playlists.length,
    },
    categories,
    keywords: buildKeywords(activity),
    likeHours: hours.hours,
    lateNightShare: hours.lateNightShare,
    peakLikeHour: hours.peakLikeHour,
    shortForm: buildShortForm(activity),
    obscurity: buildObscurity(activity),
    recencyLag: buildRecencyLag(activity),
    velocity: buildVelocity(activity, timeZone),
    concentration: buildConcentration(activity),
    divergence: buildDivergence(activity),
  };
}
