/**
 * The report dashboard, rendered to static markup.
 *
 * `renderToStaticMarkup` needs no jsdom and no test-renderer dependency, and it exercises the real
 * component tree the server page produces. Two things are being proven here:
 *
 *  1. The dashboard shows what the contract promises — the provenance label the payload carries, the
 *     score, the evidence ids a reader can check, and the plain statement of what the report cannot
 *     say.
 *  2. Untrusted text is escaped at the rendering boundary. Payload strings can carry a channel or
 *     category name the user chose, and a model can echo it back, so a hostile string must come out
 *     as inert text rather than markup.
 */

import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReportDashboard } from '../../components/report/report-dashboard';
import { runLibraryReport } from '../../src/lib/report/library';
import type { RawActivity } from '../../src/lib/analysis/types';
import type { ReportPayload } from '../../src/lib/report/payload';
import { EMPTY_ACTIVITY } from '../fixtures/adversarial';
import { FIXTURES_BY_NAME } from '../fixtures/synthetic';

const HOSTILE = '<script>alert(1)</script>';
const HOSTILE_TAG = '"><img src=x onerror=alert(1)>';

/** The fixtures, plus the empty library, which is the one state no fixture covers. */
const ACTIVITIES: Record<string, { activity: RawActivity; timeZone: string }> = {
  'productivity-procrastinator': FIXTURES_BY_NAME.productivityProcrastinator,
  sparse: FIXTURES_BY_NAME.sparse,
  'empty-library': { activity: EMPTY_ACTIVITY, timeZone: 'UTC' },
};

async function render(kind: string): Promise<{ payload: ReportPayload; markup: string }> {
  const entry = ACTIVITIES[kind];
  if (entry === undefined) throw new Error(`missing activity: ${kind}`);
  const payload = await runLibraryReport(entry.activity, entry.timeZone);
  return { payload, markup: renderToStaticMarkup(createElement(ReportDashboard, { payload })) };
}

/**
 * The rendered markup with tags stripped and entities resolved, for assertions about text a reader
 * would actually see. React escapes '&' to '&amp;', so comparing raw markup against a label like
 * 'Science & Technology' would fail for the wrong reason. The escaping tests below deliberately use
 * the raw markup instead of this.
 */
function plain(markup: string): string {
  return markup
    .replace(/<!-- -->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

describe('the report dashboard renders the promised sections', () => {
  it('labels the report as a live read of the visitor’s own library', async () => {
    const { payload, markup } = await render('productivity-procrastinator');

    expect(payload.demo.provenance).toBe('live');
    expect(markup).toContain('Live account · your own library');
  });

  it('shows the score, the band, and every score component label', async () => {
    const { payload, markup } = await render('productivity-procrastinator');

    expect(markup).toContain(String(payload.score));
    expect(markup).toContain('/100');
    for (const component of payload.scoreComponents) {
      expect(markup, `component ${component.id}`).toContain(component.label);
    }
  });

  it('shows the archetype the backend selected', async () => {
    const { payload, markup } = await render('productivity-procrastinator');

    // The label carries the archetype for readers; the raw id is payload-level data, not page copy.
    expect(markup).toContain(payload.archetype.label);
  });

  it('lists the evidence ids a reader can check the roast against', async () => {
    const { payload, markup } = await render('productivity-procrastinator');

    // The evidence panel prints each record id in brackets; the citation chips render them too, so
    // every id in the payload has to be present as text somewhere.
    for (const record of payload.evidence) {
      expect(markup, `evidence ${record.id}`).toContain(record.id);
    }
  });

  it('renders the roast lines and the red flags', async () => {
    const { payload, markup } = await render('productivity-procrastinator');
    const text = plain(markup);

    expect(payload.roast.roastLines.length).toBeGreaterThan(0);
    for (const line of payload.roast.roastLines) {
      expect(text, `roast line ${line.text.slice(0, 40)}`).toContain(line.text);
    }
    expect(payload.redFlags.length).toBeGreaterThan(0);
    for (const flag of payload.redFlags) {
      expect(text, `flag ${flag.id}`).toContain(flag.title);
    }
  });

  it('states what the report cannot say, in plain words', async () => {
    const { markup } = await render('productivity-procrastinator');
    const text = plain(markup);

    expect(text).toContain('What this report cannot say');
    expect(text).toContain('does not expose viewing history');
    expect(text).toContain('subset');
  });

  it('lists the sources with their statuses and item counts', async () => {
    const { payload, markup } = await render('productivity-procrastinator');

    expect(markup).toContain('Sources');
    for (const source of payload.sources) {
      expect(markup, `source ${source.source}`).toContain(source.source);
    }
  });

  it('surfaces the generation notes, including the no-key reason', async () => {
    const { payload, markup } = await render('productivity-procrastinator');

    expect(payload.notes.length).toBeGreaterThan(0);
    expect(payload.notes.join(' ')).toContain('No Gemini API key');
    expect(markup).toContain('No Gemini API key');
  });

  it('still discloses the engine in the payload when the template produced it', async () => {
    const { payload } = await render('productivity-procrastinator');

    // The visible masthead is now reader-facing copy; the provenance stays in the payload.
    expect(payload.roast.source).toBe('template');
  });
});

describe('the thin and empty states are explained rather than guessed at', () => {
  it('explains a thin library and withholds the archetype', async () => {
    const { payload, markup } = await render('sparse');

    expect(payload.archetype.id).toBe('insufficient-data');
    expect(payload.redFlags).toEqual([]);
    expect(markup).toContain('too few items');
    expect(markup).toContain('withheld');
  });

  it('explains an empty library without accusing anyone', async () => {
    const { payload, markup } = await render('empty-library');

    expect(payload.counts.total).toBe(0);
    expect(markup).toContain('came back empty');
    expect(markup).toContain('nothing to accuse you of');
  });

  it('still renders a complete report for the empty library', async () => {
    const { payload, markup } = await render('empty-library');
    const text = plain(markup);

    expect(payload.evidence.length).toBeGreaterThan(0);
    expect(payload.roast.roastLines.length).toBeGreaterThan(0);
    for (const line of payload.roast.roastLines) {
      expect(text).toContain(line.text);
    }
  });
});

describe('untrusted text is escaped at the rendering boundary', () => {
  async function renderHostile(): Promise<string> {
    const base = (await render('productivity-procrastinator')).payload;
    const first = base.evidence[0];
    const firstCategory = base.categories[0];
    const firstFlag = base.redFlags[0];

    const hostile: ReportPayload = {
      ...base,
      // Every field a hostile string could realistically travel through: model prose, a red-flag
      // detail built from a user category name, an evidence label, and a category name.
      roast: { ...base.roast, headline: { ...base.roast.headline, text: HOSTILE } },
      evidence:
        first === undefined
          ? base.evidence
          : [{ ...first, label: HOSTILE_TAG }, ...base.evidence.slice(1)],
      categories:
        firstCategory === undefined
          ? base.categories
          : [{ ...firstCategory, name: HOSTILE }, ...base.categories.slice(1)],
      redFlags:
        firstFlag === undefined
          ? base.redFlags
          : [{ ...firstFlag, detail: HOSTILE_TAG }, ...base.redFlags.slice(1)],
    };

    return renderToStaticMarkup(createElement(ReportDashboard, { payload: hostile }));
  }

  it('escapes script tags instead of emitting them', async () => {
    const markup = await renderHostile();

    expect(markup).toContain('&lt;script&gt;');
    expect(markup).not.toContain('<script>');
  });

  it('escapes tag-breaking strings from evidence and red-flag details', async () => {
    const markup = await renderHostile();

    expect(markup).toContain('&lt;img');
    expect(markup).not.toContain('<img');
  });
});
