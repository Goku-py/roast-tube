/**
 * The live report pipeline, run over the synthetic fixtures.
 *
 * `runLibraryReport` is what both the POST route and the deep link call, so these tests are about the
 * guarantees those callers rely on: a report is produced for every fixture with no OAuth client and
 * no Gemini key installed, the score and the archetype come from the analysis rather than from the
 * prose, the same activity renders byte-identically, and a thin or empty library is explained rather
 * than guessed at.
 *
 * The fixtures are test data now — the app no longer ships a picker over them — so they are read
 * straight from `tests/fixtures/` instead of through an application-level registry.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import { cachedLibraryReport, resetLibraryReportCache, runLibraryReport } from '../../src/lib/report/library';
import { EMPTY_ACTIVITY } from '../fixtures/adversarial';
import { FIXTURES, FIXTURES_BY_NAME } from '../fixtures/synthetic';

/** The report must render with no credentials; an ambient key in the shell would hide that. */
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

const NAMES = FIXTURES.map((fixture) => fixture.name);

describe('the live pipeline', () => {
  it.each(NAMES)('produces a live-labelled report for %s without any credentials', async (name) => {
    const fixture = FIXTURES.find((entry) => entry.name === name);
    if (fixture === undefined) throw new Error(`missing fixture ${name}`);

    const payload = await runLibraryReport(fixture.activity, fixture.timeZone);

    // A live report is never labelled with a fixture key: the visitor's own library has no key.
    expect(payload.demo.fixture).toBe('live');
    expect(payload.demo.provenance).toBe('live');
    expect(payload.evidence.length).toBeGreaterThan(0);
    expect(payload.roast.headline.text.length).toBeGreaterThan(0);
    expect(payload.roast.roastLines.length).toBeGreaterThan(0);
  });

  it.each(NAMES)('writes %s with the deterministic template when no key is configured', async (name) => {
    const fixture = FIXTURES.find((entry) => entry.name === name);
    if (fixture === undefined) throw new Error(`missing fixture ${name}`);

    const { roast, notes } = await runLibraryReport(fixture.activity, fixture.timeZone);

    expect(roast.source).toBe('template');
    expect(roast.model).toBeNull();
    expect(roast.droppedLines).toBe(0);
    expect(notes.join(' ')).toContain('No Gemini API key');
  });

  it('takes the archetype and the score from the analysis, not from the prose', async () => {
    const { activity, timeZone } = FIXTURES_BY_NAME.rankedMenace;
    const analysis = analyze({ activity, timeZone });

    const payload = await runLibraryReport(activity, timeZone);

    expect(payload.archetype.id).toBe(analysis.archetype.id);
    expect(payload.archetype.label).toBe(analysis.archetype.label);
    expect(payload.score).toBe(analysis.score.score);
    expect(payload.counts).toEqual(analysis.signalSet.counts);
  });

  it('carries the thin-library state through for the sparse fixture', async () => {
    const { activity, timeZone } = FIXTURES_BY_NAME.sparse;

    const payload = await runLibraryReport(activity, timeZone);

    expect(payload.confidence).toBe('low');
    expect(payload.archetype.id).toBe('insufficient-data');
    expect(payload.redFlags).toEqual([]);
  });

  it('reports an empty library as empty rather than as a zero score to boast about', async () => {
    const payload = await runLibraryReport(EMPTY_ACTIVITY, 'UTC');

    expect(payload.counts.total).toBe(0);
    expect(payload.counts.likedVideos).toBe(0);
    expect(payload.archetype.id).toBe('insufficient-data');
    expect(payload.evidence.length).toBeGreaterThan(0);
  });

  it('is deterministic: the same activity renders byte-identically', async () => {
    const { activity, timeZone } = FIXTURES_BY_NAME.productivityProcrastinator;

    const first = await runLibraryReport(activity, timeZone);
    const second = await runLibraryReport(activity, timeZone);

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});

describe('the 24h cache', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const KEY = 'a-cache-key-for-this-suite-only';
  const NOW = 1_700_000_000_000;

  // The cache is module state keyed by a caller-supplied hash; nothing may leak between tests.
  beforeEach(() => resetLibraryReportCache());
  afterEach(() => resetLibraryReportCache());

  it('serves a report inside the window and stops serving it once 24 hours are up', async () => {
    const { activity, timeZone } = FIXTURES_BY_NAME.sparse;
    const stored = await runLibraryReport(activity, timeZone, { cacheKey: KEY, now: () => NOW });

    // A report labelled "read just now" must not outlive the day it was read.
    expect(cachedLibraryReport(KEY, NOW + DAY_MS - 1)).toEqual(stored);
    expect(cachedLibraryReport(KEY, NOW + DAY_MS)).toBeNull();
  });
});
