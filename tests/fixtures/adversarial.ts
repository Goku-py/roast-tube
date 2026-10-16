/**
 * ADVERSARIAL FIXTURES — deliberately malformed input.
 *
 * The analysis layer takes `unknown`, so these are fed straight to `analyze()` with no casting. The
 * only acceptable outcomes are: it returns a well-formed `AnalysisResult`, it never throws, and it
 * never reports a number it cannot derive from the data it actually received.
 *
 * Like `synthetic.ts`, none of this came from a live YouTube response.
 */

import type { RawActivity } from '../../src/lib/analysis/types';

export interface AdversarialCase {
  name: string;
  notes: string;
  input: unknown;
  /** Time zone to pass in the wrapper, where the case is specifically about one. */
  timeZone?: string;
}

/** A shape that is structurally valid but completely empty. */
export const EMPTY_ACTIVITY: RawActivity = {
  channel: null,
  likedVideos: [],
  subscriptions: [],
  playlists: [],
  categoryNames: {},
  fetchedAt: new Date(Date.UTC(2025, 5, 1)).toISOString(),
  sources: [],
};

function activity(overrides: Partial<RawActivity>): RawActivity {
  return { ...EMPTY_ACTIVITY, ...overrides };
}

/** The documented shape, but every leaf has the wrong type. */
const WRONG_TYPES_EVERYWHERE = {
  channel: { channelId: 42, title: ['not', 'a', 'string'], subscriberCount: 'many' },
  likedVideos: [
    {
      videoId: 12345,
      title: null,
      channelId: { nested: true },
      channelTitle: 0,
      categoryId: [],
      videoPublishedAt: 1717200000000,
      likedAt: { when: 'yesterday' },
      durationSeconds: 'four minutes',
      viewCount: -12,
      likeCount: Number.NaN,
    },
  ],
  subscriptions: [{ channelId: null, channelTitle: undefined, categoryId: 7, subscribedAt: '' }],
  playlists: [{ playlistId: '', title: 'no id', itemCount: -3, itemVideoIds: 'nope', itemTitles: null }],
  categoryNames: 'not a record',
  fetchedAt: { not: 'a date' },
  sources: ['not', 'a', 'record'],
};

/** Timestamps that parse, do not parse, or land in the future. */
const BAD_TIMESTAMPS = activity({
  likedVideos: [
    {
      videoId: 'ok-1',
      title: 'a perfectly ordinary video',
      channelId: 'c1',
      channelTitle: 'A Channel',
      categoryId: '24',
      videoPublishedAt: '2025-01-01T00:00:00.000Z',
      likedAt: '2025-01-02T00:00:00.000Z',
      durationSeconds: 300,
      viewCount: 1000,
      likeCount: 10,
    },
    {
      videoId: 'bad-date',
      title: 'a video liked never',
      channelId: 'c1',
      channelTitle: 'A Channel',
      categoryId: '24',
      videoPublishedAt: 'not-a-date',
      likedAt: 'also-not-a-date',
      durationSeconds: 300,
      viewCount: 1000,
      likeCount: 10,
    },
    {
      videoId: 'future-like',
      title: 'a video liked in the year 3000',
      channelId: 'c2',
      channelTitle: 'Another Channel',
      categoryId: '27',
      videoPublishedAt: '2999-01-01T00:00:00.000Z',
      likedAt: '2999-01-01T00:00:00.000Z',
      durationSeconds: 300,
      viewCount: 1000,
      likeCount: 10,
    },
    {
      videoId: 'published-after-like',
      title: 'a video published after it was liked',
      channelId: 'c2',
      channelTitle: 'Another Channel',
      categoryId: '27',
      videoPublishedAt: '2025-06-01T00:00:00.000Z',
      likedAt: '2025-01-01T00:00:00.000Z',
      durationSeconds: 300,
      viewCount: 1000,
      likeCount: 10,
    },
  ],
  subscriptions: [
    {
      channelId: 's-ok',
      channelTitle: 'A Channel',
      categoryId: '24',
      subscribedAt: '2025-02-01T00:00:00.000Z',
    },
    { channelId: 's-bad', channelTitle: 'Bad Date Channel', categoryId: '24', subscribedAt: 'whenever' },
  ],
  sources: [{ source: 'likes', status: 'ok', itemCount: 4 }],
});

/** Duplicate ids: the same video and the same channel twice, with disagreeing fields. */
const DUPLICATES = activity({
  likedVideos: [
    {
      videoId: 'dupe',
      title: 'first sighting',
      channelId: 'c1',
      channelTitle: 'A Channel',
      categoryId: '20',
      videoPublishedAt: '2025-01-01T00:00:00.000Z',
      likedAt: '2025-01-02T03:00:00.000Z',
      durationSeconds: 30,
      viewCount: 500,
      likeCount: 5,
    },
    {
      videoId: 'dupe',
      title: 'second sighting',
      channelId: 'c9',
      channelTitle: 'A Different Channel',
      categoryId: '10',
      videoPublishedAt: '2024-01-01T00:00:00.000Z',
      likedAt: '2025-05-02T03:00:00.000Z',
      durationSeconds: 9000,
      viewCount: 9_000_000,
      likeCount: 900_000,
    },
    {
      videoId: '',
      title: 'no id at all',
      channelId: 'c1',
      channelTitle: 'A Channel',
      categoryId: '20',
      videoPublishedAt: '2025-01-01T00:00:00.000Z',
      likedAt: '2025-01-03T03:00:00.000Z',
      durationSeconds: 30,
      viewCount: 500,
      likeCount: 5,
    },
  ],
  subscriptions: [
    { channelId: 's-dupe', channelTitle: 'A Channel', categoryId: '20', subscribedAt: '2025-01-01T00:00:00.000Z' },
    { channelId: 's-dupe', channelTitle: 'A Channel', categoryId: '10', subscribedAt: '2025-02-01T00:00:00.000Z' },
    { channelId: '', channelTitle: 'No Id Channel', categoryId: '10', subscribedAt: '2025-02-01T00:00:00.000Z' },
  ],
  sources: [{ source: 'likes', status: 'ok', itemCount: 3 }],
});

/** Numbers at the edge: negative, zero, NaN, Infinity. */
const HOSTILE_NUMBERS = activity({
  channel: { channelId: 'uc', title: 'A User', subscriberCount: -5 },
  likedVideos: Array.from({ length: 12 }, (_, index) => ({
    videoId: `h${index}`,
    title: 'a video with hostile numbers',
    channelId: 'c1',
    channelTitle: 'A Channel',
    categoryId: '24',
    videoPublishedAt: new Date(Date.UTC(2025, 0, 1 + index)).toISOString(),
    likedAt: new Date(Date.UTC(2025, 1, 1 + index)).toISOString(),
    durationSeconds: [(-0), 0, Number.NaN, Number.POSITIVE_INFINITY, 30, 60, 61][index % 7]!,
    viewCount: [-1, 0, Number.NaN, Number.POSITIVE_INFINITY, 999, 1000, 10_000][index % 7]!,
    likeCount: Number.NaN,
  })),
  subscriptions: [],
  sources: [{ source: 'videos', status: 'ok', itemCount: 12 }],
});

/** Everything in one category — the tunnel case with no counterweight. */
const SINGLE_CATEGORY = activity({
  likedVideos: Array.from({ length: 30 }, (_, index) => ({
    videoId: `t${index}`,
    title: `ranked clip ${index}`,
    channelId: `c${index % 20}`,
    channelTitle: `Channel ${index % 20}`,
    categoryId: '20',
    videoPublishedAt: new Date(Date.UTC(2025, 0, 1 + index)).toISOString(),
    likedAt: new Date(Date.UTC(2025, 2, 1 + index)).toISOString(),
    durationSeconds: 1200,
    viewCount: 1_000_000,
    likeCount: 1000,
  })),
  subscriptions: Array.from({ length: 30 }, (_, index) => ({
    channelId: `s${index}`,
    channelTitle: `Gaming Channel ${index}`,
    categoryId: '20',
    subscribedAt: new Date(Date.UTC(2024, 6, 1 + index)).toISOString(),
  })),
  sources: [
    { source: 'likes', status: 'ok', itemCount: 30 },
    { source: 'subscriptions', status: 'ok', itemCount: 30 },
  ],
});

/** Every like is under 60 seconds. */
const ALL_SHORTS = activity({
  likedVideos: Array.from({ length: 20 }, (_, index) => ({
    videoId: `s${index}`,
    title: `a short clip ${index}`,
    channelId: `c${index % 5}`,
    channelTitle: `Shorts Channel ${index % 5}`,
    categoryId: '24',
    videoPublishedAt: new Date(Date.UTC(2025, 3, 1 + index)).toISOString(),
    likedAt: new Date(Date.UTC(2025, 4, 1 + index, 1)).toISOString(),
    durationSeconds: 15,
    viewCount: 2_000_000,
    likeCount: 100_000,
  })),
  subscriptions: [],
  sources: [{ source: 'likes', status: 'ok', itemCount: 20 }],
});

/** Subscriptions only — the "no likes at all" case. */
const SUBSCRIPTIONS_ONLY = activity({
  likedVideos: [],
  subscriptions: Array.from({ length: 500 }, (_, index) => ({
    channelId: `s${index}`,
    channelTitle: `Channel ${index}`,
    categoryId: String(20 + (index % 4)),
    subscribedAt: new Date(Date.UTC(2025, 0, 1) + index * 3_600_000).toISOString(),
  })),
  sources: [{ source: 'subscriptions', status: 'ok', itemCount: 500 }],
});

/** Large volume, to catch quadratic behaviour and any accidental truncation. */
const LARGE_VOLUME = activity({
  likedVideos: Array.from({ length: 2000 }, (_, index) => ({
    videoId: `l${index}`,
    title: index % 3 === 0 ? `a tutorial number ${index}` : `a video number ${index}`,
    channelId: `c${index % 200}`,
    channelTitle: `Channel ${index % 200}`,
    categoryId: String(1 + (index % 30)),
    videoPublishedAt: new Date(Date.UTC(2020, 0, 1) + index * 86_400_000).toISOString(),
    likedAt: new Date(Date.UTC(2024, 0, 1) + index * 3_600_000).toISOString(),
    durationSeconds: index % 2 === 0 ? 30 : 1200,
    viewCount: index * 37,
    likeCount: index,
  })),
  subscriptions: Array.from({ length: 500 }, (_, index) => ({
    channelId: `s${index}`,
    channelTitle: `Channel ${index}`,
    categoryId: String(1 + (index % 30)),
    subscribedAt: new Date(Date.UTC(2024, 6, 1) + index * 7_200_000).toISOString(),
  })),
  sources: [
    { source: 'likes', status: 'ok', itemCount: 2000 },
    { source: 'subscriptions', status: 'ok', itemCount: 500 },
  ],
});

/** Categories that do not exist in the supplied name map. */
const UNKNOWN_CATEGORIES = activity({
  likedVideos: Array.from({ length: 10 }, (_, index) => ({
    videoId: `u${index}`,
    title: `an unlabelled video ${index}`,
    channelId: `c${index % 3}`,
    channelTitle: `Channel ${index % 3}`,
    categoryId: index % 3 === 0 ? '999' : null,
    videoPublishedAt: new Date(Date.UTC(2025, 0, 1 + index)).toISOString(),
    likedAt: new Date(Date.UTC(2025, 1, 1 + index)).toISOString(),
    durationSeconds: 300,
    viewCount: 50_000,
    likeCount: 100,
  })),
  subscriptions: [],
  categoryNames: { '999': 'Not A Real Category' },
  sources: [{ source: 'likes', status: 'ok', itemCount: 10 }],
});

export const ADVERSARIAL_CASES: AdversarialCase[] = [
  { name: 'null-input', notes: 'Not an object at all.', input: null },
  { name: 'undefined-input', notes: 'No argument value.', input: undefined },
  { name: 'string-input', notes: 'A primitive where an object belongs.', input: 'CHANNEL_ID_HERE' },
  { name: 'number-input', notes: 'A number where an object belongs.', input: 42 },
  { name: 'array-input', notes: 'An array where an object belongs.', input: [1, 2, 3] },
  {
    name: 'no-activity-key',
    notes: 'Object present but the activity field is missing entirely.',
    input: { timeZone: 'UTC' },
  },
  {
    name: 'activity-not-object',
    notes: 'activity is a string.',
    input: { activity: 'everything is fine', timeZone: 'UTC' },
  },
  {
    name: 'wrong-types-everywhere',
    notes: 'Documented shape, every leaf the wrong type.',
    input: { activity: WRONG_TYPES_EVERYWHERE, timeZone: 'UTC' },
  },
  {
    name: 'bad-timestamps',
    notes: 'Unparseable dates, a future like, a video published after it was liked.',
    input: { activity: BAD_TIMESTAMPS, timeZone: 'UTC' },
  },
  {
    name: 'duplicate-ids',
    notes: 'Same videoId twice with conflicting fields, plus blank ids that must be dropped.',
    input: { activity: DUPLICATES, timeZone: 'UTC' },
  },
  {
    name: 'hostile-numbers',
    notes: 'Negative, zero, NaN and Infinity durations and view counts.',
    input: { activity: HOSTILE_NUMBERS, timeZone: 'UTC' },
  },
  {
    name: 'unknown-time-zone',
    notes: 'An IANA name that does not exist.',
    input: { activity: SINGLE_CATEGORY, timeZone: 'Mars/Olympus_Mons' },
    timeZone: 'Mars/Olympus_Mons',
  },
  {
    name: 'empty-time-zone',
    notes: 'Empty string as a time zone.',
    input: { activity: SINGLE_CATEGORY, timeZone: '' },
    timeZone: '',
  },
  {
    name: 'time-zone-not-a-string',
    notes: 'A number as a time zone.',
    input: { activity: SINGLE_CATEGORY, timeZone: 5 },
    timeZone: 'UTC',
  },
  { name: 'empty-activity', notes: 'Valid shape, nothing in it.', input: { activity: EMPTY_ACTIVITY, timeZone: 'UTC' } },
  { name: 'single-category', notes: 'Thirty likes and thirty subscriptions, one category.', input: { activity: SINGLE_CATEGORY, timeZone: 'UTC' } },
  { name: 'all-shorts', notes: 'Every liked video is 15 seconds.', input: { activity: ALL_SHORTS, timeZone: 'UTC' } },
  {
    name: 'subscriptions-only',
    notes: 'Five hundred subscriptions, zero likes. Nothing about taste is knowable.',
    input: { activity: SUBSCRIPTIONS_ONLY, timeZone: 'UTC' },
  },
  { name: 'large-volume', notes: '2000 likes and 500 subscriptions.', input: { activity: LARGE_VOLUME, timeZone: 'UTC' } },
  { name: 'unknown-categories', notes: 'Category ids missing from the name map, plus nulls.', input: { activity: UNKNOWN_CATEGORIES, timeZone: 'UTC' } },
  {
    name: 'activity-as-null',
    notes: 'Explicit null activity.',
    input: { activity: null, timeZone: 'UTC' },
  },
];

export const AdversarialFixtures = {
  EMPTY_ACTIVITY,
  WRONG_TYPES_EVERYWHERE,
  BAD_TIMESTAMPS,
  DUPLICATES,
  HOSTILE_NUMBERS,
  SINGLE_CATEGORY,
  ALL_SHORTS,
  SUBSCRIPTIONS_ONLY,
  LARGE_VOLUME,
  UNKNOWN_CATEGORIES,
};
