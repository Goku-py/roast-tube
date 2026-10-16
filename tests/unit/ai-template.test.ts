/**
 * The template is the report that is always available: no key, no network, no model. It has to be
 * complete, deterministic, and unable to state a fact that the evidence does not contain — which it
 * achieves by quoting evidence labels and backend red flags verbatim rather than paraphrasing them.
 */

import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import { MAX_LINE_LENGTH } from '../../src/lib/ai/roast-schema';
import { COUNTS_EVIDENCE_ID, renderTemplateRoast, templateSections } from '../../src/lib/ai/template';
import { assertNoBannedPhrases } from '../../src/lib/ai/prompt';
import { MAX_ROAST_LINES } from '../../src/lib/ai/roast-schema';
import { FIXTURES, FIXTURES_BY_NAME } from '../fixtures/synthetic';
import { ADVERSARIAL_CASES } from '../fixtures/adversarial';
import type { AnalysisResult } from '../../src/lib/analysis/index';

const ALL_ANALYSES: AnalysisResult[] = [
  ...FIXTURES.map((fixture) => analyze({ activity: fixture.activity, timeZone: fixture.timeZone })),
  ...ADVERSARIAL_CASES.map((testCase) => analyze(testCase.input)),
];

const rich = analyze({
  activity: FIXTURES_BY_NAME.productivityProcrastinator.activity,
  timeZone: FIXTURES_BY_NAME.productivityProcrastinator.timeZone,
});
const thin = analyze({ activity: FIXTURES_BY_NAME.sparse.activity, timeZone: FIXTURES_BY_NAME.sparse.timeZone });
const empty = analyze({});

const allLines = (report: { headline: { text: string }; archetypeLine: { text: string }; roastLines: { text: string }[]; habitNotes: { text: string }[] }): string[] => [
  report.headline.text,
  report.archetypeLine.text,
  ...report.roastLines.map((line) => line.text),
  ...report.habitNotes.map((line) => line.text),
];

describe('the template report is complete', () => {
  it('renders every section for every fixture and adversarial input', () => {
    for (const [index, analysis] of ALL_ANALYSES.entries()) {
      const report = renderTemplateRoast(analysis);
      expect(report.headline.text.length, `headline ${index}`).toBeGreaterThan(0);
      expect(report.archetypeLine.text.length, `archetypeLine ${index}`).toBeGreaterThan(0);
      expect(report.roastLines.length, `roastLines ${index}`).toBeGreaterThan(0);
      expect(report.roastLines.length, `roastLines cap ${index}`).toBeLessThanOrEqual(MAX_ROAST_LINES);
      expect(report.habitNotes.length, `habitNotes cap ${index}`).toBeLessThanOrEqual(4);
    }
  });

  it('still produces a full report from a completely empty input', () => {
    const report = renderTemplateRoast(empty);
    expect(report.headline.text).toContain('no opinion yet');
    expect(report.roastLines.length).toBeGreaterThan(0);
    expect(report.habitNotes).toEqual([]);
    expect(report.archetype.id).toBe('insufficient-data');
  });

  it('copies the archetype and score from the analysis rather than deriving its own', () => {
    for (const analysis of ALL_ANALYSES) {
      const report = renderTemplateRoast(analysis);
      expect(report.archetype).toEqual(analysis.archetype);
      expect(report.score).toBe(analysis.score.score);
    }
  });

  it('marks itself as the template path', () => {
    const report = renderTemplateRoast(rich);
    expect(report.source).toBe('template');
    expect(report.model).toBeNull();
    expect(report.droppedLines).toBe(0);
  });

  it('passes caller notes through', () => {
    expect(renderTemplateRoast(rich, ['because there was no key']).notes).toEqual(['because there was no key']);
  });
});

describe('the template report is traceable', () => {
  it('cites only ids that exist in the evidence', () => {
    for (const [index, analysis] of ALL_ANALYSES.entries()) {
      const ids = new Set(analysis.evidence.map((record) => record.id));
      const report = renderTemplateRoast(analysis);
      const cited = [
        ...report.headline.evidenceIds,
        ...report.archetypeLine.evidenceIds,
        ...report.roastLines.flatMap((line) => line.evidenceIds),
        ...report.habitNotes.flatMap((line) => line.evidenceIds),
      ];
      expect(cited.length, `citations ${index}`).toBeGreaterThan(0);
      for (const id of cited) expect(ids.has(id), `citation ${id} at ${index}`).toBe(true);
    }
  });

  it('cites something on every line', () => {
    for (const analysis of ALL_ANALYSES) {
      const report = renderTemplateRoast(analysis);
      for (const line of [report.headline, report.archetypeLine, ...report.roastLines, ...report.habitNotes]) {
        expect(line.evidenceIds.length, `line "${line.text.slice(0, 40)}"`).toBeGreaterThan(0);
      }
    }
  });

  it('cites the counts record when there is nothing else to cite', () => {
    expect(empty.evidence.map((record) => record.id)).toEqual([COUNTS_EVIDENCE_ID]);
    const report = renderTemplateRoast(empty);
    expect(report.archetypeLine.evidenceIds).toEqual([COUNTS_EVIDENCE_ID]);
  });

  it('keeps every line inside the length the schema allows', () => {
    for (const analysis of ALL_ANALYSES) {
      for (const text of allLines(renderTemplateRoast(analysis))) {
        expect(text.length, text.slice(0, 60)).toBeLessThanOrEqual(MAX_LINE_LENGTH);
      }
    }
  });
});

describe('the template report obeys the content contract', () => {
  it('contains no banned phrase for any fixture', () => {
    for (const [index, analysis] of ALL_ANALYSES.entries()) {
      for (const text of allLines(renderTemplateRoast(analysis))) {
        expect(() => assertNoBannedPhrases(text, `template line ${index}`)).not.toThrow();
      }
    }
  });
});

describe('the template report is deterministic', () => {
  it('is byte-identical across repeated runs', () => {
    for (const analysis of ALL_ANALYSES) {
      expect(JSON.stringify(renderTemplateRoast(analysis))).toBe(JSON.stringify(renderTemplateRoast(analysis)));
    }
  });

  it('does not vary with the order the tests happen to run in', () => {
    const first = JSON.stringify(renderTemplateRoast(rich));
    renderTemplateRoast(thin);
    renderTemplateRoast(empty);
    expect(JSON.stringify(renderTemplateRoast(rich))).toBe(first);
  });

  it('produces the same sections whether called directly or through the report', () => {
    expect(templateSections(rich)).toEqual({
      headline: renderTemplateRoast(rich).headline,
      archetypeLine: renderTemplateRoast(rich).archetypeLine,
      roastLines: renderTemplateRoast(rich).roastLines,
      habitNotes: renderTemplateRoast(rich).habitNotes,
    });
  });
});

describe('the thin report is honest about thin data', () => {
  it('says so in the headline for the sparse fixture', () => {
    const report = renderTemplateRoast(thin);
    expect(report.headline.text).toContain('no opinion yet');
    expect(report.headline.text).toContain(`${thin.signalSet.counts.total}`);
    expect(report.habitNotes).toEqual([]);
  });

  it('says so for any low-confidence analysis', () => {
    const lowConfidence = ALL_ANALYSES.filter((analysis) => analysis.confidence === 'low');
    expect(lowConfidence.length).toBeGreaterThan(0);
    for (const analysis of lowConfidence) {
      expect(renderTemplateRoast(analysis).headline.text).toContain('no opinion yet');
    }
  });

  it('does not claim an archetype it was not given', () => {
    const report = renderTemplateRoast(rich);
    expect(report.headline.text).toContain(rich.archetype.label);
    expect(report.headline.text).toContain(`${rich.score.score} out of 100`);
  });

  it('turns backend red flags into habit notes with their own citations', () => {
    const report = renderTemplateRoast(rich);
    expect(report.habitNotes.length).toBeGreaterThan(0);
    const firstFlag = rich.redFlags[0];
    expect(firstFlag).toBeDefined();
    expect(report.habitNotes[0]?.text).toContain(firstFlag?.title ?? 'missing');
    expect(report.habitNotes[0]?.evidenceIds).toEqual([...(firstFlag?.evidenceIds ?? [])]);
  });

  it('quotes evidence labels verbatim rather than paraphrasing them', () => {
    const facts = rich.evidence.filter((record) => record.id !== COUNTS_EVIDENCE_ID);
    const report = renderTemplateRoast(rich);
    expect(report.roastLines[0]?.text).toBe(facts[0]?.label);
  });

  it('clamps a line built from an over-long category name', () => {
    // Category and channel names come from the account, and template lines quote them verbatim, so an
    // absurd name must not produce a line longer than the model path is allowed to produce.
    const longName = 'E'.repeat(600);
    const result = analyze({
      activity: {
        channel: null,
        likedVideos: Array.from({ length: 10 }, (_, index) => ({
          videoId: `long-${index}`,
          title: `a recording numbered ${index}`,
          channelId: 'c-long',
          channelTitle: 'Long Channel',
          categoryId: '42',
          videoPublishedAt: '2025-01-01T00:00:00.000Z',
          likedAt: '2025-01-02T00:00:00.000Z',
          durationSeconds: 600,
          viewCount: 20_000,
          likeCount: 10,
        })),
        subscriptions: [],
        playlists: [],
        categoryNames: { '42': longName },
        fetchedAt: '2025-08-01T00:00:00.000Z',
        sources: [],
      },
      timeZone: 'UTC',
    });
    const report = renderTemplateRoast(result);
    const lines = [
      report.headline.text,
      report.archetypeLine.text,
      ...report.roastLines.map((line) => line.text),
      ...report.habitNotes.map((line) => line.text),
    ];

    // The label really is over the ceiling before clamping, so the assertion below cannot pass
    // vacuously on a short name.
    const longLabel = result.evidence.find((record) => record.label.includes(longName));
    expect(longLabel).toBeDefined();
    expect((longLabel?.label.length ?? 0)).toBeGreaterThan(MAX_LINE_LENGTH);

    const clamped = lines.filter((line) => line.length === MAX_LINE_LENGTH && line.endsWith('...'));
    expect(clamped.length).toBeGreaterThan(0);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(MAX_LINE_LENGTH);
  });
});
