/**
 * Red flags: contradictions and blunt observations, each provable from the snapshot.
 *
 * Two rules govern this module:
 *   1. No rule, no red flag. Every flag states a threshold it cleared and cites the evidence
 *      records that back it. A flag whose evidence is missing is dropped rather than shown.
 *   2. Never assert consumption. A like is a like; it is not a watch. Flags describe what the user
 *      chose to like, subscribe to, or save.
 */

import { LATE_NIGHT_END_HOUR, RED_FLAG_THRESHOLDS as T } from './config';
import { evidenceIds } from './evidence';
import type { RedFlag, SignalSet } from './types';
import { fmtInt as fmt, percent as pct } from './util';

/**
 * @param signalSet measured facts
 * @param availableEvidenceIds ids present in the result's evidence list. Any id a rule mentions that
 *        is not in this set is stripped, and a flag left with no evidence is not emitted at all.
 */
export function buildRedFlags(signalSet: SignalSet, availableEvidenceIds: ReadonlySet<string>): RedFlag[] {
  const flags: (RedFlag & { evidenceIds: string[] })[] = [];
  const totalLikes = signalSet.counts.likedVideos;
  const totalSubs = signalSet.counts.subscriptions;

  const push = (flag: RedFlag): void => {
    const kept = flag.evidenceIds.filter((id) => availableEvidenceIds.has(id));
    if (kept.length === 0) return; // unprovable claims are never emitted
    flags.push({ ...flag, evidenceIds: kept });
  };

  // -- subscribe/like divergence, per category ------------------------------
  // shortcut: dormant on live data. `subscriptions.list` returns no category and the adapter never
  // resolves one, so `RawSubscription.categoryId` is always null and this loop only fires on synthetic
  // input. Upgrade when subscriptions can be categorised, e.g. by batching channels.list for the ids.
  for (const category of signalSet.categories) {
    // The comparison needs a liked side to compare against, and the uncategorised bucket is a gap
    // in the data rather than a category the user follows. Neither can support a claim.
    if (category.categoryId === null || totalLikes === 0) continue;
    if (
      category.subscribedCount < T.divergenceMinSubscribedCount ||
      category.subscribedShare < T.divergenceMinSubscribedShare ||
      category.divergence < T.divergenceMinGap
    ) {
      continue;
    }
    push({
      id: `flag:divergence:${category.categoryId ?? 'uncategorised'}`,
      title: `${category.categoryName} is where you subscribe, not what you like`,
      detail:
        `You follow ${fmt(category.subscribedCount)} ${category.categoryName} channels ` +
        `(${pct(category.subscribedCount, totalSubs)}% of your subscriptions), but only ` +
        `${fmt(category.likedCount)} of your liked videos (${pct(category.likedCount, totalLikes)}%) ` +
        `come from that category. That is a ${Math.round(category.divergence * 100)} point gap ` +
        `between what you follow and what you like.`,
      evidenceIds: [
        evidenceIds.divergence(category.categoryId),
        evidenceIds.category(category.categoryId),
      ],
    });
  }

  // -- subscribe/like divergence, per channel -------------------------------
  // Unlike the category rule above, this needs no category id — both channel ids are already in the
  // payload — so it works on live data at no extra API cost. It needs a liked side for the same reason
  // the category rule does: with no likes at all, "every subscription is dead" is an empty collection,
  // not a contradiction.
  if (
    totalLikes > 0 &&
    signalSet.divergence.deadSubscriptionCount >= T.deadSubscriptionMinCount &&
    signalSet.divergence.deadSubscriptionShare >= T.deadSubscriptionMinShare
  ) {
    const { deadSubscriptionCount, subscriptionDenominator, likedButNotSubscribedCount } =
      signalSet.divergence;
    push({
      id: 'flag:divergence:dead-subscriptions',
      title: 'You follow far more channels than you like anything from',
      detail:
        `${fmt(deadSubscriptionCount)} of the ${fmt(subscriptionDenominator)} channels you subscribe to ` +
        `have never had a video you liked, and ${fmt(likedButNotSubscribedCount)} channels you do like ` +
        `videos from you never subscribed to. That is ` +
        `${pct(deadSubscriptionCount, subscriptionDenominator)}% of your subscriptions sitting there ` +
        `doing nothing.`,
      evidenceIds: [evidenceIds.deadSubscriptions()],
    });
  }

  // -- tutorial collecting --------------------------------------------------
  const tutorial = signalSet.keywords.find((bucket) => bucket.id === 'tutorial');
  if (
    tutorial &&
    tutorial.likedShare >= T.tutorialHoardMinShare &&
    tutorial.likedMatchCount >= T.tutorialHoardMinMatches
  ) {
    push({
      id: 'flag:tutorial-hoard',
      title: 'The tutorial pile only grows',
      detail:
        `${pct(tutorial.likedMatchCount, totalLikes)}% of your liked videos ` +
        `(${fmt(tutorial.likedMatchCount)}) have titles about tutorials or how-to, and ` +
        `${fmt(tutorial.subscribedMatchCount)} of your subscriptions are learning-oriented channels. ` +
        `The collecting is doing a lot of the work here.`,
      evidenceIds: [evidenceIds.keyword('tutorial'), evidenceIds.counts()],
    });
  }

  // -- late-night signature -------------------------------------------------
  const datedLikes = signalSet.likeHours.reduce((sum, hour) => sum + hour.count, 0);
  const lateNightCount = signalSet.likeHours
    .filter((hour) => hour.hour < LATE_NIGHT_END_HOUR)
    .reduce((sum, hour) => sum + hour.count, 0);
  if (
    datedLikes > 0 &&
    signalSet.lateNightShare >= T.lateNightMinShare &&
    lateNightCount >= T.lateNightMinCount
  ) {
    const peak = signalSet.peakLikeHour === null ? null : signalSet.likeHours[signalSet.peakLikeHour];
    push({
      id: 'flag:late-night',
      title: 'Your likes land after midnight',
      detail:
        `${pct(lateNightCount, datedLikes)}% of your dated liked videos ` +
        `(${fmt(lateNightCount)} of ${fmt(datedLikes)}) were liked between midnight and 5am local ` +
        `time${peak ? `, and the busiest local hour is ${peak.hour}:00` : ''}.`,
      evidenceIds: [
        evidenceIds.lateNight(),
        ...(signalSet.peakLikeHour === null ? [] : [evidenceIds.peakHour()]),
      ],
    });
  }

  // -- subscription bursts --------------------------------------------------
  if (signalSet.velocity.maxIn24h >= T.velocitySpikeMinIn24h) {
    push({
      id: 'flag:velocity-spike',
      title: 'You subscribe in bursts',
      detail:
        `Your busiest 24-hour window contains ${fmt(signalSet.velocity.maxIn24h)} new ` +
        `subscriptions, and your busiest week contains ${fmt(signalSet.velocity.maxIn7d)}. ` +
        `Subscriptions span ${fmt(signalSet.velocity.spanDays)} days in total.`,
      evidenceIds: [evidenceIds.velocity24h(), evidenceIds.velocity7d()],
    });
  }

  // -- short-form heavy -----------------------------------------------------
  if (
    signalSet.shortForm.share >= T.shortFormMinShare &&
    signalSet.shortForm.count >= T.shortFormMinCount
  ) {
    push({
      id: 'flag:short-form',
      title: 'Short-form does the heavy lifting',
      detail:
        `${pct(signalSet.shortForm.count, signalSet.shortForm.denominator)}% of your liked videos ` +
        `with a known duration (${fmt(signalSet.shortForm.count)} of ` +
        `${fmt(signalSet.shortForm.denominator)}) are under ` +
        `${signalSet.shortForm.thresholdSeconds} seconds.`,
      evidenceIds: [evidenceIds.shortForm(), evidenceIds.counts()],
    });
  }

  // -- obscure taste --------------------------------------------------------
  if (
    signalSet.obscurity.shareUnderThreshold >= T.obscurityMinShare &&
    signalSet.obscurity.countUnderThreshold >= T.obscurityMinCount
  ) {
    push({
      id: 'flag:obscurity',
      title: 'You like videos almost nobody has seen',
      detail:
        `${pct(signalSet.obscurity.countUnderThreshold, signalSet.obscurity.denominator)}% of your ` +
        `liked videos with a known view count (${fmt(signalSet.obscurity.countUnderThreshold)} of ` +
        `${fmt(signalSet.obscurity.denominator)}) sit under ` +
        `${fmt(signalSet.obscurity.threshold)} views, against a median of ` +
        `${fmt(signalSet.obscurity.medianViewCount ?? 0)}.`,
      evidenceIds: [evidenceIds.obscurity()],
    });
  }

  // -- one-channel concentration -------------------------------------------
  if (
    signalSet.concentration.topChannelShare >= T.concentrationMinShare &&
    totalLikes >= T.concentrationMinLikes
  ) {
    const top = signalSet.concentration.topChannel;
    if (top) {
      push({
        id: 'flag:concentration',
        title: 'One channel owns a chunk of your likes',
        detail:
          `${top.channelTitle} accounts for ` +
          `${pct(signalSet.concentration.topChannelShare * totalLikes, totalLikes)}% of your liked ` +
          `videos. Out of ${fmt(signalSet.counts.distinctLikedChannels)} channels you have liked, ` +
          `one is carrying that much of it.`,
        evidenceIds: [evidenceIds.topChannel(), evidenceIds.counts()],
      });
    }
  }

  // -- single-category tunnel ----------------------------------------------
  const dominant = signalSet.categories
    .filter((category) => category.categoryId !== null)
    .reduce<(typeof signalSet.categories)[number] | null>(
      (best, category) => (best === null || category.likedShare > best.likedShare ? category : best),
      null,
    );
  if (
    dominant &&
    dominant.likedShare >= T.categoryTunnelMinShare &&
    dominant.likedCount >= T.categoryTunnelMinLikes
  ) {
    push({
      id: `flag:category-tunnel:${dominant.categoryId}`,
      title: 'You live in one category',
      detail:
        `${dominant.categoryName} takes ${pct(dominant.likedCount, totalLikes)}% of your liked ` +
        `videos (${fmt(dominant.likedCount)} of ${fmt(totalLikes)}), across ` +
        `${fmt(signalSet.counts.distinctCategories)} categories you touch at all.`,
      evidenceIds: [evidenceIds.category(dominant.categoryId), evidenceIds.counts()],
    });
  }

  // -- back catalogue -------------------------------------------------------
  if (
    signalSet.recencyLag.shareOlderThanYear >= T.oldContentMinShare &&
    signalSet.recencyLag.countOlderThanYear >= T.oldContentMinCount
  ) {
    push({
      id: 'flag:old-content',
      title: 'You like the back catalogue',
      detail:
        `${pct(signalSet.recencyLag.countOlderThanYear, signalSet.recencyLag.denominator)}% of your ` +
        `liked videos (${fmt(signalSet.recencyLag.countOlderThanYear)} of ` +
        `${fmt(signalSet.recencyLag.denominator)}) were already over a year old at the moment you ` +
        `liked them. Median age at like time: ` +
        `${fmt(signalSet.recencyLag.medianDays ?? 0)} days.`,
      evidenceIds: [evidenceIds.oldContent()],
    });
  }

  // -- meme diet ------------------------------------------------------------
  const memes = signalSet.keywords.find((bucket) => bucket.id === 'meme');
  if (memes && memes.likedShare >= T.memeMinShare && memes.likedMatchCount >= T.memeMinCount) {
    push({
      id: 'flag:meme-diet',
      title: 'The timeline is mostly memes',
      detail:
        `${pct(memes.likedMatchCount, totalLikes)}% of your liked videos ` +
        `(${fmt(memes.likedMatchCount)}) carry titles that read like memes, compilations or fails.` +
        (memes.sampleTitles[0] ? ` Example: "${memes.sampleTitles[0]}".` : ''),
      evidenceIds: [evidenceIds.keyword('meme'), evidenceIds.counts()],
    });
  }

  return flags;
}
