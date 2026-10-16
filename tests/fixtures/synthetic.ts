/**
 * SYNTHETIC FIXTURES — NOT REAL DATA.
 *
 * Every value in this file was written by hand to exercise the analysis layer. Nothing here was
 * captured from a live YouTube account, and no fixture has been validated against a real
 * `youtube/v3` response body. Field names follow the documented shapes for `playlistItems.list`,
 * `subscriptions.list` and `videos.list`, already flattened by the (not yet written) `youtube/`
 * layer into the `RawActivity` shape.
 *
 * When the Phase 0 OAuth spike happens these should be replaced by recorded responses. Until then
 * they are the only evidence that the analysis layer behaves, and every fixture declares
 * `provenance: 'synthetic'` so a test can prove nobody mistook them for real.
 */

import type { RawActivity, RawLikedVideo, RawSubscription } from '../../src/lib/analysis/types';

const DAY_MS = 86_400_000;

export interface SyntheticFixture {
  name: string;
  /** Machine-checkable proof that this is invented data. */
  provenance: 'synthetic';
  notes: string;
  activity: RawActivity;
  timeZone: string;
}

/** UTC instant helper, so fixture timestamps are unambiguous. */
function utc(year: number, month: number, day: number, hour: number, minute = 0): string {
  return new Date(Date.UTC(year, month - 1, day, hour, minute)).toISOString();
}

/**
 * Builds a liked video. `videoAgeDays` is the video's age *at like time*, which is what the recency
 * metric measures, so the fixture states the interesting quantity directly.
 */
function like(
  videoId: string,
  title: string,
  channelId: string,
  channelTitle: string,
  categoryId: string,
  likedAt: string,
  videoAgeDays: number,
  durationSeconds: number,
  viewCount: number,
): RawLikedVideo {
  return {
    videoId,
    title,
    channelId,
    channelTitle,
    categoryId,
    videoPublishedAt: new Date(Date.parse(likedAt) - videoAgeDays * DAY_MS).toISOString(),
    likedAt,
    durationSeconds,
    viewCount,
    likeCount: Math.min(viewCount, 5000),
  };
}

function sub(
  channelId: string,
  channelTitle: string,
  categoryId: string | null,
  subscribedAt: string,
): RawSubscription {
  return { channelId, channelTitle, categoryId, subscribedAt };
}

/** Mirrors the `videoCategories.list` ids that matter for these fixtures. */
const CATEGORY_NAMES: Record<string, string> = {
  '1': 'Film & Animation',
  '10': 'Music',
  '20': 'Gaming',
  '24': 'Entertainment',
  '27': 'Education',
  '28': 'Science & Technology',
};

const SOURCES = (likes: number, subscriptions: number, playlists: number, hasChannel = true) => [
  {
    source: 'channel' as const,
    status: (hasChannel ? 'ok' : 'empty') as 'ok' | 'empty',
    itemCount: hasChannel ? 1 : 0,
  },
  { source: 'likes' as const, status: (likes > 0 ? 'ok' : 'empty') as 'ok' | 'empty', itemCount: likes },
  {
    source: 'subscriptions' as const,
    status: (subscriptions > 0 ? 'ok' : 'empty') as 'ok' | 'empty',
    itemCount: subscriptions,
  },
  {
    source: 'playlists' as const,
    status: (playlists > 0 ? 'ok' : 'empty') as 'ok' | 'empty',
    itemCount: playlists,
  },
  { source: 'videoCategories' as const, status: 'ok' as const, itemCount: 6 },
  { source: 'videos' as const, status: (likes > 0 ? 'ok' : 'empty') as 'ok' | 'empty', itemCount: likes },
];

// ---------------------------------------------------------------------------
// A: the "Productivity Procrastinator" — heavy on learning subscriptions, light on learning likes.
// ---------------------------------------------------------------------------

const A_LIKES: RawLikedVideo[] = [
  // Nine likes between midnight and 05:00 UTC: the late-night signal.
  like('v001', 'cursed coding fails compilation', 'c-ent1', 'Late Show Bites', '24', utc(2025, 3, 4, 0), 900, 45, 8000),
  like('v002', 'dank memes that ruined my week', 'c-ent1', 'Late Show Bites', '24', utc(2025, 3, 6, 1), 800, 30, 9200),
  like('v003', 'funny moments from an empty lobby', 'c-ent1', 'Late Show Bites', '24', utc(2025, 3, 9, 2), 700, 55, 5400),
  like('v004', 'ranked clutch attempt number 41', 'c-game1', 'Ranked Clips', '20', utc(2025, 3, 12, 3), 40, 1200, 250000),
  like('v005', 'boss fight but the boss is lag', 'c-game1', 'Ranked Clips', '20', utc(2025, 3, 15, 4), 120, 900, 120000),
  like('v006', 'ranked but every round is worse', 'c-game1', 'Ranked Clips', '20', utc(2025, 3, 19, 0), 500, 45, 7000),
  like('v007', 'esports final, no commentary', 'c-game2', 'Esports Hub', '20', utc(2025, 3, 22, 1), 30, 1500, 900000),
  like('v008', 'shitpost compilation for the algorithm', 'c-game3', 'GG Central', '20', utc(2025, 3, 25, 2), 1100, 40, 3000),
  like('v009', 'how to structure a database schema', 'c-edu1', 'CodeWithAna', '27', utc(2025, 3, 28, 3), 200, 2400, 40000),
  // The rest of the day.
  like('v010', 'a tutorial on indexes that finally made sense', 'c-edu1', 'CodeWithAna', '27', utc(2025, 4, 2, 14), 60, 1800, 9500),
  like('v011', 'a guide to rate limiting from scratch', 'c-edu2', 'Pixel Academy', '27', utc(2025, 4, 5, 15), 400, 3300, 90000),
  like('v012', 'a course on regex in one sitting', 'c-edu2', 'Pixel Academy', '27', utc(2025, 4, 9, 16), 50, 60, 5000),
  like('v013', 'a beginner guide to vector databases', 'c-edu3', 'Tutorial Labs', '28', utc(2025, 4, 12, 17), 25, 55, 200000),
  like('v014', 'a lesson on how compilers actually work', 'c-edu3', 'Tutorial Labs', '28', utc(2025, 4, 16, 18), 90, 2400, 30000),
  like('v015', 'a walkthrough of the new phone nobody asked for', 'c-sci1', 'Everyday Physics', '28', utc(2025, 4, 19, 19), 700, 55, 4500),
  like('v016', 'a synth patch in twelve minutes', 'c-mus1', 'Synth Corner', '10', utc(2025, 4, 22, 12), 10, 210, 2000000),
  like('v017', 'a drum theory primer', 'c-mus2', 'Drum Theory', '10', utc(2025, 4, 25, 13), 950, 180, 1200),
  like('v018', 'an hour of ambient pads', 'c-mus2', 'Drum Theory', '10', utc(2025, 4, 28, 20), 60, 30, 300),
  like('v019', 'a documentary about a bridge', 'c-film1', 'Comedy Cellar Live', '1', utc(2025, 5, 2, 21), 420, 5400, 500),
  like('v020', 'an old sitcom rerun', 'c-film1', 'Comedy Cellar Live', '1', utc(2025, 5, 5, 11), 380, 7200, 800),
  like('v021', 'a short about stairs', 'c-film2', 'Good Mythical Vibes', '1', utc(2025, 5, 8, 22), 30, 45, 2500),
  like('v022', 'a quick clip nobody remembers', 'c-ent2', 'Late Show Bites', '24', utc(2025, 5, 11, 16), 20, 50, 12000),
  like('v023', 'a trailer for a thing', 'c-ent3', 'Good Mythical Vibes', '24', utc(2025, 5, 14, 17), 5, 1350, 3500000),
  like('v024', 'a behind the scenes piece', 'c-ent4', 'Comedy Cellar Live', '24', utc(2025, 5, 17, 18), 15, 1500, 60000),
];

const A_SUBS: RawSubscription[] = [
  // Seven learning channels against four learning likes: the divergence red flag.
  sub('s1', 'CodeWithAna', '27', utc(2024, 6, 1, 10)),
  sub('s2', 'Pixel Academy', '27', utc(2024, 6, 1, 11)),
  sub('s3', 'The Dev Toolkit', '27', utc(2024, 6, 1, 12)),
  sub('s4', 'Learn Rust Now', '27', utc(2024, 6, 1, 13)),
  sub('s5', 'Bootcamp U', '27', utc(2024, 8, 14, 9)),
  sub('s6', 'CS School', '27', utc(2024, 8, 20, 9)),
  sub('s7', 'Tutorial Labs', '27', utc(2024, 9, 1, 9)),
  sub('s8', 'Everyday Physics', '28', utc(2024, 9, 15, 9)),
  sub('s9', 'Numberphile Vibes', '28', utc(2024, 9, 15, 10)),
  sub('s10', 'Deep Space Now', '28', utc(2024, 9, 15, 11)),
  sub('s11', 'Chem Corner', '28', utc(2024, 9, 15, 12)),
  sub('s12', 'Ranked Clips', '20', utc(2024, 11, 2, 14)),
  sub('s13', 'Esports Hub', '20', utc(2024, 11, 2, 15)),
  sub('s14', 'GG Central', '20', utc(2025, 1, 19, 16)),
  sub('s15', 'Late Show Bites', '24', utc(2025, 2, 3, 17)),
  sub('s16', 'Good Mythical Vibes', '24', utc(2025, 2, 10, 18)),
  sub('s17', 'Synth Corner', '10', utc(2025, 2, 14, 19)),
  sub('s18', 'Drum Theory', '10', utc(2025, 2, 21, 20)),
];

const FIXTURE_A: SyntheticFixture = {
  name: 'productivity-procrastinator',
  provenance: 'synthetic',
  notes:
    'Expects: divergence on Education, tutorial-hoard, late-night, short-form, obscurity, old-content. ' +
    '24 likes / 18 subscriptions / 3 playlists. 9 likes between 00:00 and 05:00 UTC; 10 likes under ' +
    '60s (v012 is exactly 60s and must NOT count); 13 likes under 10k views; 10 likes of videos ' +
    'already over a year old. Seven learning subscriptions vs four learning likes. No subscription ' +
    'burst, no single-channel concentration.',
  activity: {
    channel: { channelId: 'uc-self', title: 'Synthetic User', subscriberCount: 12 },
    likedVideos: A_LIKES,
    subscriptions: A_SUBS,
    playlists: [
      { playlistId: 'pl1', title: 'Collecting, Not Building', itemCount: 42, itemVideoIds: [], itemTitles: [] },
      { playlistId: 'pl2', title: 'Rust', itemCount: 18, itemVideoIds: [], itemTitles: [] },
      { playlistId: 'pl3', title: 'Actually Useful', itemCount: 7, itemVideoIds: [], itemTitles: [] },
    ],
    categoryNames: CATEGORY_NAMES,
    fetchedAt: utc(2025, 6, 1, 12),
    sources: SOURCES(24, 18, 3),
  },
  timeZone: 'UTC',
};

// ---------------------------------------------------------------------------
// B: the "Ranked-Game Menace" — one category, one dominant channel, no bursts.
// ---------------------------------------------------------------------------

const B_LIKES: RawLikedVideo[] = Array.from({ length: 30 }, (_, index) => {
  const position = index + 1;
  return like(
    `b${String(position).padStart(3, '0')}`,
    `ranked gameplay episode ${position}, no damage run`,
    position <= 14 ? 'c-me' : 'c-other',
    position <= 14 ? 'My Main Channel' : 'Some Other Channel',
    '20',
    utc(2025, 6, 1 + (index % 5), 22, index % 30),
    10,
    1500,
    500_000,
  );
});

const B_SUBS: RawSubscription[] = [
  // One subscription per day: deliberately no burst, so the velocity flag must stay silent.
  ...Array.from({ length: 22 }, (_, index) =>
    sub(`b-sub-${index}`, `Third Party Channel ${index}`, '20', utc(2025, 1, 5 + index, 12)),
  ),
];

const FIXTURE_B: SyntheticFixture = {
  name: 'ranked-menace',
  provenance: 'synthetic',
  notes:
    'Expects: concentration and category-tunnel only. 30 gaming likes all around 22:00 UTC, 14 from ' +
    'one channel. Long videos with large view counts, so short-form, obscurity and recency stay at ' +
    'zero and the brain-rot score stays low. 22 subscriptions, one per day, so no velocity spike.',
  activity: {
    channel: { channelId: 'uc-me', title: 'Synthetic Gamer', subscriberCount: 3 },
    likedVideos: B_LIKES,
    subscriptions: B_SUBS,
    playlists: [],
    categoryNames: CATEGORY_NAMES,
    fetchedAt: utc(2025, 6, 10, 12),
    sources: SOURCES(30, 22, 0),
  },
  timeZone: 'UTC',
};

// ---------------------------------------------------------------------------
// C: barely any data. Nothing should be claimed on this.
// ---------------------------------------------------------------------------

const FIXTURE_C: SyntheticFixture = {
  name: 'sparse',
  provenance: 'synthetic',
  notes:
    'Expects: insufficient-data archetype, low confidence, zero red flags. Four likes and one ' +
    'subscription, all readable, below every red-flag threshold.',
  activity: {
    channel: null,
    likedVideos: [
      like('c001', 'a tutorial about nothing', 'c1', 'Tutorial Labs', '27', utc(2025, 5, 1, 10), 5, 600, 1000),
      like('c002', 'another quiet video', 'c2', 'Chem Corner', '28', utc(2025, 5, 3, 11), 30, 700, 2000),
      like('c003', 'a third thing', 'c3', 'Synth Corner', '10', utc(2025, 5, 5, 12), 60, 800, 3000),
      like('c004', 'a fourth thing', 'c4', 'Drum Theory', '10', utc(2025, 5, 7, 13), 90, 900, 4000),
    ],
    subscriptions: [sub('cs1', 'Tutorial Labs', '27', utc(2025, 4, 1, 10))],
    playlists: [],
    categoryNames: CATEGORY_NAMES,
    fetchedAt: utc(2025, 5, 10, 12),
    sources: SOURCES(4, 1, 0, false),
  },
  timeZone: 'UTC',
};

// ---------------------------------------------------------------------------
// D: the "Hype Cycle Hostage" — subscribes in bursts, likes only recent uploads.
// ---------------------------------------------------------------------------

const D_LIKES: RawLikedVideo[] = [
  'a phone teardown nobody needed',
  'hardware roundup for the quarter',
  'a camera test in low light',
  'the new laptop, reviewed again',
  'an unboxing of cables',
  'a kitchen gadget test',
  'a bicycle maintenance session',
  'a quick tour of a workshop',
  'a garden update',
  'a coffee brewing session',
  'a solder joint inspection',
  'an old radio repaired',
].map((title, index) =>
  like(
    `d${String(index + 1).padStart(3, '0')}`,
    title,
    `c-d${Math.floor(index / 2) + 1}`,
    `Distinct Channel ${Math.floor(index / 2) + 1}`,
    index % 4 < 2 ? '20' : '24',
    utc(2025, 6, 1, 12 + index),
    5 + index,
    400 + index * 40,
    50_000 + index * 1_000,
  ),
);

const D_SUBS: RawSubscription[] = [
  // Nine subscriptions inside a single 24-hour window.
  ...Array.from({ length: 9 }, (_, index) =>
    sub(`d-burst-${index}`, `Sub Channel ${index}`, index % 2 === 0 ? '20' : '24', utc(2025, 5, 4, 9 + index)),
  ),
  ...Array.from({ length: 6 }, (_, index) =>
    sub(`d-calm-${index}`, `Sub Channel ${9 + index}`, index % 2 === 0 ? '24' : '20', utc(2025, 3, 1 + index * 18, 12)),
  ),
];

const FIXTURE_D: SyntheticFixture = {
  name: 'burst-subscriber',
  provenance: 'synthetic',
  notes:
    'Expects: velocity-spike only. 12 recent likes across 6 channels over 2 categories, plus 15 ' +
    'subscriptions of which 9 land in one 24-hour window. Category mix is deliberately matched ' +
    'between likes and subscriptions so the divergence rule stays silent.',
  activity: {
    channel: { channelId: 'uc-burst', title: 'Synthetic Subscriber', subscriberCount: 4 },
    likedVideos: D_LIKES,
    subscriptions: D_SUBS,
    playlists: [],
    categoryNames: CATEGORY_NAMES,
    fetchedAt: utc(2025, 6, 20, 12),
    sources: SOURCES(12, 15, 0),
  },
  timeZone: 'UTC',
};

export const FIXTURES: SyntheticFixture[] = [FIXTURE_A, FIXTURE_B, FIXTURE_C, FIXTURE_D];

export const FIXTURES_BY_NAME = {
  productivityProcrastinator: FIXTURE_A,
  rankedMenace: FIXTURE_B,
  sparse: FIXTURE_C,
  burstSubscriber: FIXTURE_D,
} as const;
