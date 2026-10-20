/**
 * Generation is where the anti-hallucination guarantee actually lives, so these tests are mostly
 * adversarial: they hand the orchestrator answers that cite evidence that was never supplied, state
 * invented numbers, break the content contract, or arrive broken twice in a row, and check what
 * survives. Nothing the model says may reach the report unvalidated.
 */

import { describe, expect, it, vi } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import { MAX_MODEL_ATTEMPTS, generateRoast } from '../../src/lib/ai/generate';
import { allowedNumbers, assertNoBannedPhrases } from '../../src/lib/ai/prompt';
import { templateSections } from '../../src/lib/ai/template';
import { fakeClient, proseJson, validProseFor } from '../fixtures/ai';
import { FIXTURES_BY_NAME } from '../fixtures/synthetic';
import type { AnalysisResult } from '../../src/lib/analysis/index';

const analysis: AnalysisResult = analyze({
  activity: FIXTURES_BY_NAME.productivityProcrastinator.activity,
  timeZone: FIXTURES_BY_NAME.productivityProcrastinator.timeZone,
});
const valid = validProseFor(analysis);
const realEvidenceId = analysis.evidence[0]?.id as string;

const allText = (report: {
  headline: { text: string };
  archetypeLine: { text: string };
  roastLines: { text: string }[];
  habitNotes: { text: string }[];
}): string[] => [
  report.headline.text,
  report.archetypeLine.text,
  ...report.roastLines.map((line) => line.text),
  ...report.habitNotes.map((line) => line.text),
];

describe('a valid model answer is used', () => {
  it('reports the model as the source and keeps every line', async () => {
    const client = fakeClient([proseJson(valid)]);
    const report = await generateRoast(analysis, { client });

    expect(report.source).toBe('gemini');
    expect(report.model).toBe(client.model);
    expect(report.droppedLines).toBe(0);
    expect(report.notes).toEqual([]);
    expect(client.calls.length).toBe(1);
    expect(report.headline.text).toBe(valid.headline.text);
    expect(report.roastLines.map((line) => line.text)).toEqual(valid.roastLines.map((line) => line.text));
  });

  it('asks the model for JSON and sends it the derived schema', async () => {
    const client = fakeClient([proseJson(valid)]);
    await generateRoast(analysis, { client });
    expect(client.schemas[0]).toHaveProperty('properties');
    expect(client.schemas[0]).not.toHaveProperty('$schema');
  });

  it('sends a prompt built from the analysis', async () => {
    const client = fakeClient([proseJson(valid)]);
    await generateRoast(analysis, { client });
    expect(client.calls[0]).toContain(`[${realEvidenceId}]`);
    expect(client.calls[0]).toContain(analysis.archetype.label);
  });
});

describe('the backend keeps ownership of the archetype and score', () => {
  it('copies them from the analysis rather than the answer', async () => {
    const client = fakeClient([proseJson(valid)]);
    const report = await generateRoast(analysis, { client });
    expect(report.archetype).toEqual(analysis.archetype);
    expect(report.score).toBe(analysis.score.score);
  });

  it('refuses an answer that tries to set them itself', async () => {
    const smuggled = JSON.stringify({ ...valid, archetype: { id: 'x', label: 'The Cool Person', score: 1 }, score: 100 });
    const client = fakeClient([smuggled, smuggled]);
    const report = await generateRoast(analysis, { client });

    expect(report.source).toBe('template');
    expect(report.archetype).toEqual(analysis.archetype);
    expect(report.score).toBe(analysis.score.score);
    expect(client.calls.length).toBe(MAX_MODEL_ATTEMPTS);
  });
});

describe('validation drops what the evidence cannot support', () => {
  it('drops a line citing an evidence id that was never supplied', async () => {
    const answer = proseJson({
      ...valid,
      roastLines: [
        { text: 'A line that is properly cited.', evidenceIds: [realEvidenceId] },
        { text: 'You also kept a lot of cooking videos.', evidenceIds: ['category:cooking'] },
      ],
    });
    const client = fakeClient([answer]);
    const report = await generateRoast(analysis, { client });

    expect(report.source).toBe('gemini');
    expect(report.droppedLines).toBe(1);
    expect(report.roastLines.map((line) => line.text)).toEqual(['A line that is properly cited.']);
    expect(report.notes.join(' ')).toContain('dropped');
  });

  it('drops a line that mixes a real id with an invented one', async () => {
    const answer = proseJson({
      ...valid,
      roastLines: [{ text: 'Half true, half invented.', evidenceIds: [realEvidenceId, 'keyword:astrology'] }],
    });
    const report = await generateRoast(analysis, { client: fakeClient([answer]) });

    expect(report.droppedLines).toBe(1);
    expect(report.roastLines).toEqual(templateSections(analysis).roastLines);
  });

  it('replaces a section the drops emptied with template copy', async () => {
    const answer = proseJson({
      ...valid,
      headline: { text: 'Everything here is fabricated.', evidenceIds: ['evidence:no-such-record'] },
      roastLines: [{ text: 'Also fabricated.', evidenceIds: ['category:astrology'] }],
    });
    const report = await generateRoast(analysis, { client: fakeClient([answer]) });
    const template = templateSections(analysis);

    expect(report.droppedLines).toBe(2);
    expect(report.headline).toEqual(template.headline);
    expect(report.roastLines).toEqual(template.roastLines);
    expect(report.roastLines.length).toBeGreaterThan(0);
  });

  it('never returns a report with a missing or uncited section', async () => {
    const answer = proseJson({
      headline: { text: 'Bad id.', evidenceIds: ['nope'] },
      archetypeLine: { text: 'Bad id.', evidenceIds: ['nope'] },
      roastLines: [{ text: 'Bad id.', evidenceIds: ['nope'] }],
      habitNotes: [{ text: 'Bad id.', evidenceIds: ['nope'] }],
    });
    const report = await generateRoast(analysis, { client: fakeClient([answer]) });

    expect(report.roastLines.length).toBeGreaterThan(0);
    const ids = new Set(analysis.evidence.map((record) => record.id));
    for (const line of [report.headline, report.archetypeLine, ...report.roastLines, ...report.habitNotes]) {
      expect(line.evidenceIds.length).toBeGreaterThan(0);
      for (const id of line.evidenceIds) expect(ids.has(id)).toBe(true);
    }
  });

  it('drops a line that breaks the content contract', async () => {
    const answer = proseJson({
      ...valid,
      roastLines: [{ text: 'You watched the whole tutorial series twice.', evidenceIds: [realEvidenceId] }],
    });
    const report = await generateRoast(analysis, { client: fakeClient([answer]) });

    expect(report.droppedLines).toBe(1);
    expect(report.roastLines).toEqual(templateSections(analysis).roastLines);
  });

  it('drops a line making a clinical claim', async () => {
    const answer = proseJson({
      ...valid,
      headline: { text: 'This is a diagnosis, not a hobby.', evidenceIds: [realEvidenceId] },
    });
    const report = await generateRoast(analysis, { client: fakeClient([answer]) });

    expect(report.droppedLines).toBe(1);
    expect(report.headline).toEqual(templateSections(analysis).headline);
  });

  it('drops a line stating a number the evidence does not contain', async () => {
    const answer = proseJson({
      ...valid,
      roastLines: [{ text: 'Your 999 saved tutorials say plenty.', evidenceIds: [realEvidenceId] }],
    });
    const report = await generateRoast(analysis, { client: fakeClient([answer]) });

    expect(report.droppedLines).toBe(1);
  });

  it('keeps numbers the evidence really does contain', async () => {
    const real = [...allowedNumbers(analysis)].find((value) => /^\d{3,}$/.test(value));
    expect(real, 'this fixture should expose a three-digit number').toBeDefined();
    const answer = proseJson({
      ...valid,
      roastLines: [{ text: `You collected ${real} of them.`, evidenceIds: [realEvidenceId] }],
    });
    const report = await generateRoast(analysis, { client: fakeClient([answer]) });

    expect(report.droppedLines).toBe(0);
  });

  it('produces no banned language in any surviving line', async () => {
    const client = fakeClient([proseJson(valid)]);
    const report = await generateRoast(analysis, { client });
    for (const text of allText(report)) {
      expect(() => assertNoBannedPhrases(text, 'report line')).not.toThrow();
    }
  });
});

describe('retries are bounded', () => {
  it('repairs once when the first answer is unusable, and succeeds', async () => {
    const client = fakeClient(['not json at all', proseJson(valid)]);
    const report = await generateRoast(analysis, { client });

    expect(client.calls.length).toBe(2);
    expect(report.source).toBe('gemini');
    expect(report.droppedLines).toBe(0);
  });

  it('tells the model why the first answer was rejected', async () => {
    const client = fakeClient(['not json at all', proseJson(valid)]);
    await generateRoast(analysis, { client });
    expect(client.calls[0]).not.toContain('was rejected');
    expect(client.calls[1]).toContain('was rejected');
    expect(client.calls[1]).toContain('not valid JSON');
    expect(client.calls[1]).toContain('not json at all');
  });

  it('falls back to the template after two unusable answers', async () => {
    const client = fakeClient(['nope', 'still nope']);
    const report = await generateRoast(analysis, { client });

    expect(report.source).toBe('template');
    expect(report.model).toBeNull();
    expect(client.calls.length).toBe(MAX_MODEL_ATTEMPTS);
    expect(MAX_MODEL_ATTEMPTS).toBe(2);
    expect(report.notes.join(' ')).toContain('rejected twice');
  });

  it('does not retry a repair failure into a third attempt', async () => {
    const client = fakeClient(['nope', 'nope']);
    await generateRoast(analysis, { client });
    expect(client.calls.length).toBeLessThanOrEqual(MAX_MODEL_ATTEMPTS);
  });

  it('bounds the reason quoted back to the caller', async () => {
    const client = fakeClient([`{${'x'.repeat(500)}`, 'nope']);
    const report = await generateRoast(analysis, { client });
    const note = report.notes[0] ?? '';
    expect(note.length).toBeLessThan(400);
  });
});

describe('API failures fall back without retrying', () => {
  it('uses the template when the model call throws', async () => {
    const client = fakeClient([new Error('503 Service Unavailable')]);
    const report = await generateRoast(analysis, { client });

    expect(report.source).toBe('template');
    expect(client.calls.length).toBe(1);
    expect(report.notes.join(' ')).toContain('model call failed');
  });

  it('does not put a credential-shaped string from the provider into the report', async () => {
    // A provider error can echo the key that was sent, and `notes` is surfaced to the caller.
    const client = fakeClient([new Error('request rejected for key AIzaSyExampleCredentialValue123 rejected')]);
    const report = await generateRoast(analysis, { client });
    const note = report.notes.join(' ');

    expect(note).toContain('model call failed');
    expect(note).not.toContain('AIzaSyExampleCredentialValue123');
    expect(note).toBe('The model call failed, so this report was written deterministically from the evidence.');
  });

  it('falls back when the model returns an empty body', async () => {
    const client = fakeClient(['', '']);
    const report = await generateRoast(analysis, { client });
    expect(report.source).toBe('template');
    expect(client.calls.length).toBe(MAX_MODEL_ATTEMPTS);
  });
});

describe('no credentials means no calls at all', () => {
  it('renders the template when the client is explicitly null', async () => {
    const report = await generateRoast(analysis, { client: null });
    expect(report.source).toBe('template');
    expect(report.model).toBeNull();
    expect(report.notes.join(' ')).toContain('No Gemini API key');
  });

  it('renders the template when the environment carries no key', async () => {
    const report = await generateRoast(analysis, { env: {} });
    expect(report.source).toBe('template');
    expect(report.notes.join(' ')).toContain('No Gemini API key');
  });

  it('renders a complete report without credentials', async () => {
    const report = await generateRoast(analysis, { env: {} });
    expect(report.headline.text.length).toBeGreaterThan(0);
    expect(report.roastLines.length).toBeGreaterThan(0);
    expect(report.archetype).toEqual(analysis.archetype);
    expect(report.score).toBe(analysis.score.score);
  });
  it('rejects a fabricated percentage even when the digits are only two long', async () => {
    const prose = validProseFor(analysis);
    const client = fakeClient([
      proseJson({
        ...prose,
        roastLines: [
          {
            text: '97% of your liked videos are tutorials.',
            evidenceIds: prose.roastLines[0]?.evidenceIds ?? ['counts'],
          },
          ...prose.roastLines,
        ],
      }),
      proseJson(prose),
    ]);
    const report = await generateRoast(analysis, { client });

    expect(allText(report)).not.toContain('97% of your liked videos are tutorials.');
    expect(report.droppedLines).toBeGreaterThan(0);
  });

  it('never rejects the caller, even when the client cannot be built', async () => {
    // assertServerRuntime throws wherever browser globals exist. The caller must still get a report.
    vi.stubGlobal('window', {});
    try {
      const report = await generateRoast(analysis, { env: { GEMINI_API_KEY: 'test-key-not-real' } });

      expect(report.source).toBe('template');
      expect(report.model).toBeNull();
      expect(report.notes.join(' ')).toContain('could not be built');
      expect(allText(report).every((line) => line.length > 0)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('the fallback is deterministic', () => {
  it('returns byte-identical reports across repeated runs', async () => {
    const first = await generateRoast(analysis, { client: null });
    const second = await generateRoast(analysis, { client: null });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('returns the same template after an API error as with no client at all', async () => {
    const viaError = await generateRoast(analysis, { client: fakeClient([new Error('boom')]) });
    const viaNull = await generateRoast(analysis, { client: null });

    expect(JSON.stringify(viaError.headline)).toBe(JSON.stringify(viaNull.headline));
    expect(JSON.stringify(viaError.roastLines)).toBe(JSON.stringify(viaNull.roastLines));
    expect(JSON.stringify(viaError.habitNotes)).toBe(JSON.stringify(viaNull.habitNotes));
    expect(viaError.notes).not.toEqual(viaNull.notes);
  });
});

describe('markup, links and invisible characters never reach a report', () => {  // A channel title or category name the user chose is interpolated into the prompt as plain text, so
  // a model can be talked into emitting markup or a link. Length and citation checks would not catch
  // any of these: they are short, and they can cite a real evidence id.
  const hostile = [
    '<img src=x onerror=alert(1)>',
    'Visit https://evil.example to reclaim your shelf.',
    'A shelf label, then a surprise: \u202Egnp.exe',
    'A control character in the middle: \u0007.',
  ];

  const withLines = (texts: string[]): typeof valid => ({
    ...valid,
    roastLines: texts.map((text) => ({ text, evidenceIds: [realEvidenceId] })),
  });

  it('drops every hostile line and falls back rather than shipping one', async () => {
    const report = await generateRoast(analysis, {
      client: fakeClient([proseJson(withLines(hostile))]),
    });

    expect(report.droppedLines).toBe(hostile.length);
    for (const text of hostile) {
      expect(allText(report)).not.toContain(text);
    }
    // The section was emptied, so the deterministic template refills it rather than shipping short.
    expect(report.roastLines).toEqual(templateSections(analysis).roastLines);
  });

  it('keeps a clean line from the same answer, so the guard is not simply dropping everything', async () => {
    const report = await generateRoast(analysis, {
      client: fakeClient([
        proseJson(withLines([...hostile, 'A perfectly ordinary observation about the shelf.'])),
      ]),
    });

    expect(report.droppedLines).toBe(hostile.length);
    expect(report.roastLines.map((line) => line.text)).toEqual([
      'A perfectly ordinary observation about the shelf.',
    ]);
  });

  it('drops hostile text in the headline too, where there is no section to refill from', async () => {
    const prose = {
      ...valid,
      headline: { text: 'Read <b>this</b> now', evidenceIds: [realEvidenceId] },
    };
    const report = await generateRoast(analysis, { client: fakeClient([proseJson(prose)]) });

    expect(report.droppedLines).toBe(1);
    expect(report.headline).toEqual(templateSections(analysis).headline);
  });
});

describe('a credential echoed by the provider never reaches a note', () => {
  it('redacts a Google-shaped key at any length, and any long opaque token', async () => {
    // The long-token case is the backstop; the short `AIza` case is why the key pattern is not
    // length-bounded, since a provider message can split or truncate the key it echoes.
    const report = await generateRoast(analysis, {
      client: fakeClient([
        new Error('request failed: key AIzaFAKE123 rejected, trace 0123456789abcdefghijklmnopqrstuv'),
      ]),
    });

    const note = report.notes.join(' ');
    expect(report.source).toBe('template');
    expect(note).toBe('The model call failed, so this report was written deterministically from the evidence.');
    expect(note).not.toContain('AIzaFAKE123');
    expect(note).not.toContain('0123456789abcdefghijklmnopqrstuv');
  });
});
