/**
 * Evidence assembly.
 *
 * Every fact the report may state — and every red flag — has to point at one of these records by
 * id. Downstream (Phase 2) the model receives this list and must cite ids from it; anything citing
 * an id that is not here is dropped. That is the mechanism that stops the app inventing videos,
 * channels or numbers.
 *
 * Labels are written to be safe to show a model and to a user: they describe what was *liked,
 * subscribed to, or saved*, never what was watched.
 */

import type { Evidence, KeywordBucketId, SignalSet } from './types';
import { LATE_NIGHT_END_HOUR } from './config';
import { fmtInt as fmt, percent as pct } from './util';

/**
 * Deterministic id builders. Kept in one place so red flags and (later) the prompt layer cannot
 * drift apart on spelling.
 */
export const evidenceIds = {
  counts: () => 'counts',
  category: (categoryId: string | null) => `category:${categoryId ?? 'uncategorised'}`,
  divergence: (categoryId: string | null) => `divergence:${categoryId ?? 'uncategorised'}`,
  deadSubscriptions: () => 'divergence:dead-subscriptions',
  keyword: (id: KeywordBucketId) => `keyword:${id}`,
  lateNight: () => 'timing:late-night',
  peakHour: () => 'timing:peak-hour',
  shortForm: () => 'duration:short-form',
  obscurity: () => 'obscurity:low-views',
  oldContent: () => 'recency:old-content',
  velocity24h: () => 'velocity:24h',
  velocity7d: () => 'velocity:7d',
  topChannel: () => 'concentration:top-channel',
} as const;

function hourLabel(hour: number): string {
  const suffix = hour < 12 ? 'am' : 'pm';
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}${suffix}`;
}

export function buildEvidence(signalSet: SignalSet): Evidence[] {
  const evidence: Evidence[] = [];
  const { counts } = signalSet;
  const totalLikes = counts.likedVideos;
  const totalSubs = counts.subscriptions;

  evidence.push({
    id: evidenceIds.counts(),
    kind: 'volume',
    label:
      `Altogether: ${fmt(totalLikes)} liked videos, ${fmt(totalSubs)} subscriptions and ` +
      `${fmt(counts.playlists)} playlists (${fmt(counts.playlistItems)} items saved in those playlists, ` +
      `across ${fmt(counts.distinctLikedChannels)} different channels).`,
    value: counts.total,
  });

  for (const category of signalSet.categories) {
    evidence.push({
      id: evidenceIds.category(category.categoryId),
      kind: 'category',
      label:
        `${category.categoryName}: ${fmt(category.likedCount)} of your ${fmt(totalLikes)} liked videos ` +
        `(${pct(category.likedCount, totalLikes)}%) and ${fmt(category.subscribedCount)} of the ` +
        `${fmt(totalSubs)} channels you follow (${pct(category.subscribedCount, totalSubs)}%).`,
      value: category.likedCount,
    });
  }

  for (const category of signalSet.categories) {
    // Divergence compares the two sides, so it needs both. With no liked videos there is no liked
    // share to compare against, and "0% of 0 liked videos" would be a fabricated measurement rather
    // than a finding. The uncategorised bucket is skipped for the same reason concentration skips
    // it: it is a gap in the data, not a category the user follows.
    if (category.subscribedCount === 0) continue;
    if (category.categoryId === null || totalLikes === 0) continue;
    evidence.push({
      id: evidenceIds.divergence(category.categoryId),
      kind: 'divergence',
      label:
        `${category.categoryName} makes up ${pct(category.subscribedCount, totalSubs)}% of the ` +
        `channels you follow, but ${pct(category.likedCount, totalLikes)}% of your liked videos.`,
      value: category.divergence,
    });
  }

  for (const bucket of signalSet.keywords) {
    if (bucket.likedMatchCount === 0 && bucket.subscribedMatchCount === 0) continue;
    evidence.push({
      id: evidenceIds.keyword(bucket.id),
      kind: 'keyword',
      label:
        `Titles mentioning ${bucket.label}: ${fmt(bucket.likedMatchCount)} of your ` +
        `${fmt(totalLikes)} liked videos (${pct(bucket.likedMatchCount, totalLikes)}%), and ` +
        `${fmt(bucket.subscribedMatchCount)} of the ${fmt(totalSubs)} channels you follow ` +
        `(${pct(bucket.subscribedMatchCount, totalSubs)}%).`,
      value: bucket.likedMatchCount,
    });
  }

  const likedWithDates = signalSet.likeHours.reduce((sum, hour) => sum + hour.count, 0);
  if (likedWithDates > 0) {
    const lateNightCount = signalSet.likeHours
      .filter((hour) => hour.hour < LATE_NIGHT_END_HOUR)
      .reduce((sum, hour) => sum + hour.count, 0);
    evidence.push({
      id: evidenceIds.lateNight(),
      kind: 'timing',
      label:
        `${fmt(lateNightCount)} of the ${fmt(likedWithDates)} liked videos with a timestamp ` +
        `(${pct(lateNightCount, likedWithDates)}%) were liked between midnight and 5am, local time ` +
        `in ${signalSet.timeZone}.`,
      value: lateNightCount,
    });
  }

  if (signalSet.peakLikeHour !== null) {
    const hour = signalSet.likeHours[signalSet.peakLikeHour];
    if (hour) {
      evidence.push({
        id: evidenceIds.peakHour(),
        kind: 'timing',
        label:
          `Your busiest hour for liking is ${hourLabel(hour.hour)}: ${pct(hour.count, likedWithDates)}% ` +
          `of your timed likes land there (${fmt(hour.count)} liked videos).`,
        value: hour.count,
      });
    }
  }

  if (signalSet.shortForm.denominator > 0) {
    evidence.push({
      id: evidenceIds.shortForm(),
      kind: 'duration',
      label:
        `${fmt(signalSet.shortForm.count)} of the ${fmt(signalSet.shortForm.denominator)} liked videos ` +
        `with a known length (${pct(signalSet.shortForm.count, signalSet.shortForm.denominator)}%) ` +
        `run under ${signalSet.shortForm.thresholdSeconds} seconds.`,
      value: signalSet.shortForm.count,
    });
  }

  if (signalSet.obscurity.denominator > 0) {
    evidence.push({
      id: evidenceIds.obscurity(),
      kind: 'obscurity',
      label:
        `${fmt(signalSet.obscurity.countUnderThreshold)} of the ` +
        `${fmt(signalSet.obscurity.denominator)} liked videos with a view count ` +
        `(${pct(signalSet.obscurity.countUnderThreshold, signalSet.obscurity.denominator)}%) have ` +
        `under ${fmt(signalSet.obscurity.threshold)} views — a typical liked video has ` +
        `${fmt(signalSet.obscurity.medianViewCount ?? 0)}.`,
      value: signalSet.obscurity.countUnderThreshold,
    });
  }

  if (signalSet.recencyLag.denominator > 0) {
    evidence.push({
      id: evidenceIds.oldContent(),
      kind: 'recency',
      label:
        `${fmt(signalSet.recencyLag.countOlderThanYear)} of ` +
        `${fmt(signalSet.recencyLag.denominator)} liked videos ` +
        `(${pct(signalSet.recencyLag.countOlderThanYear, signalSet.recencyLag.denominator)}%) were ` +
        `already more than a year old on the day you liked them.`,
      value: signalSet.recencyLag.countOlderThanYear,
    });
  }

  if (totalSubs > 0) {
    evidence.push({
      id: evidenceIds.velocity24h(),
      kind: 'velocity',
      label:
        `Your busiest 24-hour stretch added ${fmt(signalSet.velocity.maxIn24h)} new subscriptions, ` +
        `and your busiest week added ${fmt(signalSet.velocity.maxIn7d)}.`,
      value: signalSet.velocity.maxIn24h,
    });
    evidence.push({
      id: evidenceIds.velocity7d(),
      kind: 'velocity',
      label:
        `Subscriptions span ${fmt(signalSet.velocity.spanDays)} days, and you subscribed on ` +
        `${fmt(signalSet.velocity.activeDays)} of them.`,
      // The label leads with the day span, so that is the value the model and UI cite.
      value: signalSet.velocity.spanDays,
    });
  }

  // Divergence compares two sides, so it needs both. With no liked videos there is no liked side, and
  // "all 500 of your subscriptions are dead" describes an empty collection rather than a finding — the
  // same reason the category divergence above skips a zero liked total.
  if (totalLikes > 0 && signalSet.divergence.deadSubscriptionCount > 0) {
    evidence.push({
      id: evidenceIds.deadSubscriptions(),
      kind: 'divergence',
      label:
        `${fmt(signalSet.divergence.deadSubscriptionCount)} of the ` +
        `${fmt(signalSet.divergence.subscriptionDenominator)} channels you follow have never made a ` +
        `video you liked.`,
      // The label leads with the dead-channel count, so that is the value (not the share).
      value: signalSet.divergence.deadSubscriptionCount,
    });
  }

  if (totalLikes > 0 && signalSet.concentration.topChannel !== null) {
    const top = signalSet.concentration.topChannel;
    evidence.push({
      id: evidenceIds.topChannel(),
      kind: 'concentration',
      label:
        `${top.channelTitle} alone supplies ${fmt(top.count)} of your ${fmt(totalLikes)} liked videos ` +
        `(${pct(top.count, totalLikes)}%).`,
      // The exact like count, not a back-derivation from the rounded share (off by one at scale).
      value: top.count,
    });
  }

  return evidence;
}
