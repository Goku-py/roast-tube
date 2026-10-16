/**
 * The demo libraries, and the server-side pipeline that turns one into a report.
 *
 * Every demo is a synthetic fixture from the test suite, so this phase ships no live YouTube access
 * and no fabricated account data — the provenance label travels with the payload and the UI shows it.
 *
 * `runDemoReport` is the single entry point used by both the API route and the report page, so the
 * two can never drift apart on what "a report" means.
 */

import type { RawActivity } from '../analysis/types';
import { analyze } from '../analysis/index';
import { generateRoast } from '../ai/generate';
import { EMPTY_ACTIVITY } from '../../../tests/fixtures/adversarial';
import { FIXTURES } from '../../../tests/fixtures/synthetic';
import { buildReportPayload, type ReportPayload } from './payload';

export interface DemoFixture {
  /** URL-safe key, also the accepted value for the API's `fixture` field. */
  key: string;
  label: string;
  blurb: string;
  provenance: 'synthetic';
  timeZone: string;
  activity: RawActivity;
  /** What the sample contains, asserted by the fixtures themselves. */
  note: string;
}

/** Presentation copy, keyed by fixture name. Anything unlisted still works, just plainer. */
const PRESENTATION: Record<string, { label: string; blurb: string }> = {
  'productivity-procrastinator': {
    label: 'The Productivity Procrastinator',
    blurb: 'Saved tutorials, subscribed learning channels, and likes that never follow through.',
  },
  'ranked-menace': {
    label: 'The Ranked-Game Menace',
    blurb: 'One category, one channel, and a suspicious amount of late-night queuing.',
  },
  'burst-subscriber': {
    label: 'The Hype Cycle Hostage',
    blurb: 'Subscriptions arrive in bursts and the likes all point at this month.',
  },
  sparse: {
    label: 'The Thin Library',
    blurb: 'Too little data to label anyone — included to show the honest version of that.',
  },
};

const EMPTY_DEMO: DemoFixture = {
  key: 'empty-library',
  label: 'The Empty Library',
  blurb: 'A connected account with nothing in it yet. The report says so instead of inventing a personality.',
  provenance: 'synthetic',
  timeZone: 'UTC',
  activity: EMPTY_ACTIVITY,
  note: 'Structurally valid account data with no items in any collection.',
};

export const DEMO_FIXTURES: readonly DemoFixture[] = [
  ...FIXTURES.map((fixture): DemoFixture => {
    const presentation = PRESENTATION[fixture.name];
    return {
      key: fixture.name,
      label: presentation?.label ?? fixture.name,
      blurb: presentation?.blurb ?? 'A synthetic library.',
      provenance: fixture.provenance,
      timeZone: fixture.timeZone,
      activity: fixture.activity,
      note: fixture.notes,
    };
  }),
  EMPTY_DEMO,
];

export const DEFAULT_DEMO_KEY = 'productivity-procrastinator';

export function getDemoFixture(key: string): DemoFixture | null {
  return DEMO_FIXTURES.find((fixture) => fixture.key === key) ?? null;
}

export function demoKeys(): string[] {
  return DEMO_FIXTURES.map((fixture) => fixture.key);
}

/** Analyze, generate, project. Never throws for a valid fixture: `generateRoast` falls back to the template. */
export async function runDemoReport(fixture: DemoFixture): Promise<ReportPayload> {
  const analysis = analyze({ activity: fixture.activity, timeZone: fixture.timeZone });
  const roast = await generateRoast(analysis);
  return buildReportPayload(analysis, roast, {
    fixture: fixture.key,
    label: fixture.label,
    blurb: fixture.blurb,
    provenance: fixture.provenance,
    note: fixture.note,
  });
}
