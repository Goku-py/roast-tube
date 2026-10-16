/**
 * Time-zone tests.
 *
 * Every hour-based signal is local, because "you like videos at 2am" is a claim about the user's
 * clock, not about UTC. These tests pin the conversion down, including the two things that are easy
 * to get wrong: the daylight-saving offset, and the fact that a local date can differ from the UTC
 * date of the same instant.
 */

import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import { resolveTimeZone, toLocalParts } from '../../src/lib/analysis/util';
import type { RawActivity, RawLikedVideo } from '../../src/lib/analysis/types';

const DAY_MS = 86_400_000;

function makeActivity(likedVideos: RawLikedVideo[], subscriptions: RawActivity['subscriptions'] = []): RawActivity {
  return {
    channel: { channelId: 'uc', title: 'A User', subscriberCount: 1 },
    likedVideos,
    subscriptions,
    playlists: [],
    categoryNames: { '24': 'Entertainment', '20': 'Gaming' },
    fetchedAt: '2025-08-01T00:00:00.000Z',
    sources: [{ source: 'likes', status: 'ok', itemCount: likedVideos.length }],
  };
}

/** Six likes, all at the same UTC time on consecutive days. */
function likesAtSameHour(utcTimes: string[]): RawLikedVideo[] {
  return utcTimes.map((likedAt, index) => ({
    videoId: `tz-${index}`,
    title: `a video ${index}`,
    channelId: `c${index % 2}`,
    channelTitle: `Channel ${index % 2}`,
    categoryId: '24',
    videoPublishedAt: new Date(Date.parse(likedAt) - DAY_MS).toISOString(),
    likedAt,
    durationSeconds: 600,
    viewCount: 500_000,
    likeCount: 100,
  }));
}

const sameHour = (hour: number, days: string[]) => days.map((day) => `${day}T${String(hour).padStart(2, '0')}:30:00.000Z`);

describe('resolveTimeZone', () => {
  it('accepts a real IANA zone', () => {
    expect(resolveTimeZone('Asia/Tokyo')).toEqual({ timeZone: 'Asia/Tokyo', valid: true });
  });

  it('falls back to UTC for anything it cannot resolve, without throwing', () => {
    for (const value of ['Mars/Olympus_Mons', '', '   ', 5, null, undefined, {}, 'UTC+5']) {
      const resolved = resolveTimeZone(value);
      expect(resolved.timeZone, String(value)).toBe('UTC');
      expect(resolved.valid, String(value)).toBe(false);
    }
  });
});

describe('toLocalParts', () => {
  it('reports the local hour for a UTC instant', () => {
    expect(toLocalParts(Date.parse('2025-06-10T04:30:00.000Z'), 'UTC')?.hour).toBe(4);
    expect(toLocalParts(Date.parse('2025-06-10T04:30:00.000Z'), 'Asia/Tokyo')?.hour).toBe(13);
  });

  it('handles the spring-forward gap without producing an invalid hour', () => {
    // 02:00-03:00 local does not exist in New York on 2025-03-09.
    const parts = toLocalParts(Date.parse('2025-03-09T07:30:00.000Z'), 'America/New_York');
    expect(parts?.hour).toBe(3);
  });

  it('returns null for an instant it cannot read', () => {
    expect(toLocalParts(Number.NaN, 'UTC')).toBeNull();
  });
});

describe('local hours drive the late-night signal', () => {
  const activity = makeActivity(likesAtSameHour(sameHour(4, ['2025-06-01', '2025-06-02', '2025-06-03', '2025-06-04', '2025-06-05', '2025-06-06'])));

  it('counts a 04:30 UTC like as late night in UTC', () => {
    const result = analyze({ activity, timeZone: 'UTC' });
    expect(result.signalSet.peakLikeHour).toBe(4);
    expect(result.signalSet.lateNightShare).toBe(1);
  });

  it('does not call the same like late night in Tokyo, where it is lunchtime', () => {
    const result = analyze({ activity, timeZone: 'Asia/Tokyo' });
    expect(result.signalSet.peakLikeHour).toBe(13);
    expect(result.signalSet.lateNightShare).toBe(0);
  });

  it('reports the zone it actually used', () => {
    expect(analyze({ activity, timeZone: 'Asia/Tokyo' }).signalSet.timeZone).toBe('Asia/Tokyo');
  });

  it('warns and falls back to UTC when the zone is unusable', () => {
    const result = analyze({ activity, timeZone: 'Mars/Olympus_Mons' });
    expect(result.warnings.map((warning) => warning.code)).toContain('invalid-time-zone');
    expect(result.signalSet.timeZone).toBe('UTC');
    expect(result.signalSet.peakLikeHour).toBe(4);
  });
});

describe('daylight saving', () => {
  const january = makeActivity(likesAtSameHour(sameHour(4, ['2025-01-15', '2025-01-16', '2025-01-17'])));
  const july = makeActivity(likesAtSameHour(sameHour(4, ['2025-07-15', '2025-07-16', '2025-07-17'])));

  it('reads the same wall-clock UTC time as EST in January and EDT in July', () => {
    // UTC-5 in January: 04:30Z is 23:30 the previous day.
    expect(analyze({ activity: january, timeZone: 'America/New_York' }).signalSet.peakLikeHour).toBe(23);
    // UTC-4 in July: the same 04:30Z is 00:30.
    expect(analyze({ activity: july, timeZone: 'America/New_York' }).signalSet.peakLikeHour).toBe(0);
  });

  it('applies the offset per instant, not once for the whole collection', () => {
    // A collection that straddles the transition must not shift as a block. The switch happens at
    // 07:00Z on 2025-03-09, so 06:30Z is still EST that morning and EDT the next day.
    const straddling = makeActivity(likesAtSameHour(sameHour(6, ['2025-03-08', '2025-03-09', '2025-03-10'])));
    const result = analyze({ activity: straddling, timeZone: 'America/New_York' });
    // 06:30Z is 01:30 EST on 03-08 and 03-09, then 02:30 EDT on 03-10.
    expect(result.signalSet.likeHours[1]?.count).toBe(2);
    expect(result.signalSet.likeHours[2]?.count).toBe(1);
  });
});

describe('local dates differ from UTC dates', () => {
  const subscriptions = [
    { channelId: 'sub-1', channelTitle: 'First Channel', categoryId: '20', subscribedAt: '2025-06-10T02:00:00.000Z' },
    { channelId: 'sub-2', channelTitle: 'Second Channel', categoryId: '20', subscribedAt: '2025-06-10T23:00:00.000Z' },
  ];
  const activity = makeActivity([], subscriptions);

  it('counts both subscriptions on one active day in UTC', () => {
    const result = analyze({ activity, timeZone: 'UTC' });
    expect(result.signalSet.velocity.activeDays).toBe(1);
  });

  it('counts them on two active days in New York, where they straddle midnight', () => {
    const result = analyze({ activity, timeZone: 'America/New_York' });
    expect(result.signalSet.velocity.activeDays).toBe(2);
  });

  it('leaves the measured span in real time', () => {
    const utc = analyze({ activity, timeZone: 'UTC' }).signalSet.velocity;
    const newYork = analyze({ activity, timeZone: 'America/New_York' }).signalSet.velocity;
    expect(newYork.spanDays).toBeCloseTo(utc.spanDays, 6);
    expect(newYork.maxIn24h).toBe(2);
  });
});

describe('peak hour tie-breaking', () => {
  it('picks the earliest hour when two hours tie', () => {
    const fixture = makeActivity(
      likesAtSameHour(['2025-02-01T00:10:00.000Z', '2025-02-02T03:10:00.000Z', '2025-02-03T00:10:00.000Z', '2025-02-04T03:10:00.000Z']),
    );
    expect(analyze({ activity: fixture, timeZone: 'UTC' }).signalSet.peakLikeHour).toBe(0);
  });
});
