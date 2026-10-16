/**
 * The demo registry and the server pipeline behind every sample report.
 *
 * These are the entry points the landing page, the report route and the API route all share, so the
 * tests here are about the guarantees those callers rely on: an unknown key resolves to null rather
 * than a default library, a report is produced for every registered key, and the report is
 * byte-identical when nothing changed.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import {
  DEFAULT_DEMO_KEY,
  DEMO_FIXTURES,
  demoKeys,
  getDemoFixture,
  runDemoReport,
} from '../../src/lib/report/demo';

/** The demo must render with no credentials; an ambient key in the shell would hide that. */
const KEY = 'GEMINI_API_KEY';
let savedKey: string | undefined;

beforeEach(() => {
  savedKey = process.env[KEY];
  delete process.env[KEY];
});

afterEach(() => {
  if (savedKey === undefined) delete process.env[KEY];
  else process.env[KEY] = savedKey;
});

const KEYS = DEMO_FIXTURES.map((demo) => demo.key);

describe('the demo registry', () => {
  it('registers every synthetic fixture plus an empty library', () => {
    expect(KEYS).toEqual([
      'productivity-procrastinator',
      'ranked-menace',
      'sparse',
      'burst-subscriber',
      'empty-library',
    ]);
    expect(demoKeys()).toEqual(KEYS);
  });

  it('labels every entry as synthetic with copy for the UI', () => {
    for (const demo of DEMO_FIXTURES) {
      expect(demo.provenance, demo.key).toBe('synthetic');
      expect(demo.label.length, demo.key).toBeGreaterThan(0);
      expect(demo.blurb.length, demo.key).toBeGreaterThan(0);
      expect(demo.timeZone.length, demo.key).toBeGreaterThan(0);
    }
  });

  it('resolves a known key and refuses an unknown one', () => {
    const known = getDemoFixture('sparse');
    expect(known?.key).toBe('sparse');

    expect(getDemoFixture('not-a-library')).toBeNull();
    expect(getDemoFixture('')).toBeNull();
    expect(getDemoFixture('SPARSE')).toBeNull();
  });

  it('defaults to a key that actually exists', () => {
    expect(KEYS).toContain(DEFAULT_DEMO_KEY);
  });
});

describe('the server pipeline', () => {
  it.each(KEYS)('produces a labelled report for %s without any credentials', async (key) => {
    const demo = getDemoFixture(key);
    expect(demo).not.toBeNull();
    if (demo === null) return;

    const payload = await runDemoReport(demo);

    expect(payload.demo.fixture).toBe(key);
    expect(payload.demo.provenance).toBe('synthetic');
    expect(payload.evidence.length).toBeGreaterThan(0);
    expect(payload.roast.headline.text.length).toBeGreaterThan(0);
    expect(payload.roast.roastLines.length).toBeGreaterThan(0);
  });

  it.each(KEYS)('writes %s with the deterministic template when no key is configured', async (key) => {
    const demo = getDemoFixture(key);
    if (demo === null) throw new Error(`missing demo ${key}`);

    const { roast, notes } = await runDemoReport(demo);

    expect(roast.source).toBe('template');
    expect(roast.model).toBeNull();
    expect(roast.droppedLines).toBe(0);
    expect(notes.join(' ')).toContain('No Gemini API key');
  });

  it('takes the archetype and the score from the analysis, not from the prose', async () => {
    const demo = getDemoFixture('ranked-menace');
    if (demo === null) throw new Error('missing demo');
    const analysis = analyze({ activity: demo.activity, timeZone: demo.timeZone });

    const payload = await runDemoReport(demo);

    expect(payload.archetype.id).toBe(analysis.archetype.id);
    expect(payload.archetype.label).toBe(analysis.archetype.label);
    expect(payload.score).toBe(analysis.score.score);
    expect(payload.counts).toEqual(analysis.signalSet.counts);
  });

  it('carries the thin-library state through for the sparse fixture', async () => {
    const demo = getDemoFixture('sparse');
    if (demo === null) throw new Error('missing demo');

    const payload = await runDemoReport(demo);

    expect(payload.confidence).toBe('low');
    expect(payload.archetype.id).toBe('insufficient-data');
    expect(payload.redFlags).toEqual([]);
  });

  it('reports an empty library as empty rather than as a zero score to boast about', async () => {
    const demo = getDemoFixture('empty-library');
    if (demo === null) throw new Error('missing demo');

    const payload = await runDemoReport(demo);

    expect(payload.counts.total).toBe(0);
    expect(payload.counts.likedVideos).toBe(0);
    expect(payload.archetype.id).toBe('insufficient-data');
    expect(payload.evidence.length).toBeGreaterThan(0);
  });

  it('is deterministic: the same fixture renders byte-identically', async () => {
    const demo = getDemoFixture('productivity-procrastinator');
    if (demo === null) throw new Error('missing demo');

    const first = await runDemoReport(demo);
    const second = await runDemoReport(demo);

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});
