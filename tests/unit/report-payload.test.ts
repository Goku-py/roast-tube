/**
 * The report payload: the projection boundary between the server and the browser.
 *
 * Two things are being pinned here. First, the payload carries exactly the fields the UI needs and
 * nothing else — in particular no `sampleTitles`, which are raw liked-video titles. Second, no raw
 * YouTube record (video id, video title, playlist item title) survives the projection, which is
 * checked against the real fixtures and against an input that actually trips the one backend string
 * that embeds a raw record.
 */

import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import { renderTemplateRoast } from '../../src/lib/ai/template';
import { buildReportPayload, SCORE_COMPONENT_LABELS } from '../../src/lib/report/payload';
import type { DemoLabel, ReportPayload } from '../../src/lib/report/payload';
import { DEMO_FIXTURES, runDemoReport } from '../../src/lib/report/demo';
import { FIXTURES_BY_NAME } from '../fixtures/synthetic';
import type { SyntheticFixture } from '../fixtures/synthetic';
import type { RawActivity } from '../../src/lib/analysis/types';

const demoLabel = (fixture: SyntheticFixture): DemoLabel => ({
  fixture: fixture.name,
  label: fixture.name,
  blurb: 'test blurb',
  provenance: 'synthetic',
  note: fixture.notes,
});

/** Raw video and playlist item titles: the content itself, and the thing that must never leak. */
function rawTitles(activity: RawActivity): string[] {
  const { likedVideos, playlists } = activity;
  return [
    ...likedVideos.map((video) => video.title),
    ...playlists.flatMap((playlist) => playlist.itemTitles),
  ].filter((value) => value.length > 0);
}

/** Titles plus every identifier an activity holds. */
function rawRecords(activity: RawActivity): string[] {
  const { likedVideos, playlists } = activity;
  return [
    ...rawTitles(activity),
    ...likedVideos.map((video) => video.videoId),
    ...playlists.flatMap((playlist) => playlist.itemVideoIds),
  ].filter((value) => value.length > 0);
}

function payloadFor(fixture: SyntheticFixture): ReportPayload {
  const analysis = analyze({ activity: fixture.activity, timeZone: fixture.timeZone });
  return buildReportPayload(analysis, renderTemplateRoast(analysis), demoLabel(fixture));
}

describe('the payload is a projection, not a spread', () => {
  const fixture = FIXTURES_BY_NAME.productivityProcrastinator;
  const payload = payloadFor(fixture);

  it('carries the demo label so the UI can always show provenance', () => {
    expect(payload.demo.provenance).toBe('synthetic');
    expect(payload.demo.fixture).toBe('productivity-procrastinator');
    expect(payload.demo.label.length).toBeGreaterThan(0);
    expect(payload.demo.note.length).toBeGreaterThan(0);
  });

  it('has no sampleTitles anywhere, because those are raw video titles', () => {
    expect(JSON.stringify(payload)).not.toContain('sampleTitles');
    for (const bucket of payload.keywords) {
      expect(Object.keys(bucket)).toEqual(['label', 'likedMatchCount', 'subscribedMatchCount']);
    }
  });

  it('keeps the model prose and the backend facts in separate branches', () => {
    expect(payload.roast.source).toBe('template');
    expect(payload.roast.model).toBeNull();
    expect(payload.roast.droppedLines).toBe(0);
    expect(payload.score).toBe(analysisScore(fixture));
    expect(typeof payload.archetype.id).toBe('string');
    expect(Object.keys(payload).sort()).toEqual([
      'archetype',
      'archetypeRunnersUp',
      'categories',
      'confidence',
      'counts',
      'demo',
      'evidence',
      'generatedAt',
      'keywords',
      'notes',
      'redFlags',
      'roast',
      'score',
      'scoreComponents',
      'sources',
      'timeZone',
      'warnings',
    ]);
  });

  it('labels every score component and keeps the arithmetic coherent', () => {
    expect(payload.scoreComponents.length).toBe(Object.keys(SCORE_COMPONENT_LABELS).length);
    for (const component of payload.scoreComponents) {
      expect(component.label).toBe(SCORE_COMPONENT_LABELS[component.id]);
      expect(component.label.length).toBeGreaterThan(0);
      // The arithmetic is rounded to four decimals by the analysis layer, so this compares within
      // that rounding rather than exactly.
      expect(component.contribution).toBeCloseTo(component.weight * component.normalized, 3);
    }
  });

  it('stringifies every evidence value and keeps the counts intact', () => {
    expect(payload.counts.total).toBe(
      payload.counts.likedVideos + payload.counts.subscriptions + payload.counts.playlists,
    );
    for (const record of payload.evidence) {
      expect(typeof record.value).toBe('string');
      expect(record.value.length).toBeGreaterThan(0);
    }
  });

  it('passes the timezone and confidence through unchanged', () => {
    expect(payload.timeZone).toBe('UTC');
    expect(payload.confidence).toBe('high');
  });
});

function analysisScore(fixture: SyntheticFixture): number {
  return analyze({ activity: fixture.activity, timeZone: fixture.timeZone }).score.score;
}

describe('no synthetic fixture leaks a raw YouTube record into the payload', () => {
  it.each(DEMO_FIXTURES.map((demo) => demo.key))('%s', async (key) => {
    const demo = DEMO_FIXTURES.find((entry) => entry.key === key);
    expect(demo).toBeDefined();
    if (demo === undefined) return;

    const payload = await runDemoReport(demo);
    const serialised = JSON.stringify(payload);
    const selfTitle = demo.activity.channel?.title;

    // Titles are checked against everything, including the demo copy.
    const leakedTitles = rawTitles(demo.activity).filter((record) => serialised.includes(record));
    expect(leakedTitles, `raw titles in the payload for ${key}`).toEqual([]);

    // Identifiers are checked against the report itself. `demo.note` is our own fixture-authored
    // documentation — already labelled `provenance: 'synthetic'` above — and a fixture is allowed to
    // name its own synthetic ids while explaining what it exercises.
    const reportBranch = JSON.stringify({ ...payload, demo: null });
    const leakedIds = rawRecords(demo.activity).filter((record) => reportBranch.includes(record));
    expect(leakedIds, `raw records in the report for ${key}`).toEqual([]);

    if (selfTitle !== undefined) {
      expect(serialised).not.toContain(selfTitle);
    }
  });
});

describe('the one backend string that embeds a raw record is stripped at the projection', () => {
  // `flag:meme-diet` quotes a liked video's title as an example, so the payload builder has to strip
  // it the same way the prompt path does. Without a case that actually trips the flag this test would
  // pass for the wrong reason.
  const title = 'dank memes compilation number seven';
  const likes = Array.from({ length: 12 }, (_, index) => ({
    videoId: `meme-${index}`,
    title: index < 6 ? title : `an unremarkable entry numbered ${index}`,
    channelId: 'c-meme',
    channelTitle: 'Meme Archive',
    categoryId: '24',
    videoPublishedAt: '2025-01-01T00:00:00.000Z',
    likedAt: '2025-01-02T00:00:00.000Z',
    durationSeconds: 600,
    viewCount: 90_000,
    likeCount: 10,
  }));
  const activity = {
    channel: null,
    likedVideos: likes,
    subscriptions: [],
    playlists: [],
    categoryNames: { '24': 'Entertainment' },
    fetchedAt: '2025-08-01T00:00:00.000Z',
    sources: [],
  };

  const analysis = analyze({ activity, timeZone: 'UTC' });
  const payload = buildReportPayload(analysis, renderTemplateRoast(analysis), {
    fixture: 'meme-heavy',
    label: 'Meme heavy',
    blurb: 'inline',
    provenance: 'synthetic',
    note: 'inline',
  });

  it('trips the flag, so the strip is actually exercised', () => {
    const flag = analysis.redFlags.find((entry) => entry.id === 'flag:meme-diet');
    expect(flag).toBeDefined();
    expect(flag?.detail).toContain(title);
  });

  it('removes the quoted title from the flag detail', () => {
    const flag = payload.redFlags.find((entry) => entry.id === 'flag:meme-diet');
    expect(flag).toBeDefined();
    expect(flag?.detail).not.toContain(title);
    expect(flag?.detail).not.toContain('Example:');
    // The flag itself survives: this is a strip, not a deletion.
    expect(flag?.title).toBe('The timeline is mostly memes');
  });

  it('leaves the title in no field of the payload at all', () => {
    expect(JSON.stringify(payload)).not.toContain(title);
    expect(JSON.stringify(payload)).not.toContain('meme-0');
  });
});
