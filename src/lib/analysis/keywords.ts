/**
 * Deterministic keyword bucketing.
 *
 * Matching is intentionally asymmetric and explainable:
 *   - A liked video is bucketed by its **title** (we have no other text for it).
 *   - A subscription is bucketed by its **channel title** (subscriptions carry no video).
 *
 * Buckets overlap on purpose — a title may mention both coding and gaming. Shares are therefore
 * per-bucket and do not sum to 1. This is documented rather than deduplicated, because "this title
 * mentions two of your interests" is true.
 *
 * A bucket match means the text *mentions* a topic. It is never evidence of consumption.
 */

import { KEYWORD_BUCKETS, SUBSCRIPTION_CHANNEL_PATTERNS } from './config';
import type { KeywordBucketId } from './types';

/** Bucket ids whose pattern matches `text`, in lexicon order. */
export function matchKeywordBuckets(text: string): KeywordBucketId[] {
  if (text.length === 0) return [];
  const matched: KeywordBucketId[] = [];
  for (const bucket of KEYWORD_BUCKETS) {
    if (bucket.pattern.test(text)) matched.push(bucket.id);
  }
  return matched;
}

/** Bucket ids whose subscription-channel pattern matches a channel title, in lexicon order. */
export function matchSubscriptionChannel(channelTitle: string): KeywordBucketId[] {
  if (channelTitle.length === 0) return [];
  const matched: KeywordBucketId[] = [];
  for (const bucket of KEYWORD_BUCKETS) {
    const pattern = SUBSCRIPTION_CHANNEL_PATTERNS[bucket.id];
    if (pattern.test(channelTitle)) matched.push(bucket.id);
  }
  return matched;
}
