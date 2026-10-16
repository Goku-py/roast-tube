/**
 * The output shape, and the adapter that parses the model's raw text into it.
 *
 * The point of these tests is that the schema is the only gate: the JSON Schema advertised to Gemini
 * and the schema that parses the answer are derived from the same object, so anything these tests
 * reject is rejected on both paths.
 */

import { describe, expect, it } from 'vitest';
import {
  MAX_CITATIONS_PER_LINE,
  MAX_LINE_LENGTH,
  citedLineSchema,
  parseRoastProse,
  roastProseSchema,
  roastResponseJsonSchema,
} from '../../src/lib/ai/roast-schema';
import { proseJson, validProseFor } from '../fixtures/ai';
import { FIXTURES_BY_NAME } from '../fixtures/synthetic';
import { analyze } from '../../src/lib/analysis/index';

const analysis = analyze({
  activity: FIXTURES_BY_NAME.rankedMenace.activity,
  timeZone: 'UTC',
});
const valid = validProseFor(analysis);

describe('the roast schema accepts a well-formed answer', () => {
  it('parses the valid fixture prose', () => {
    const parsed = roastProseSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
  });

  it('parses it through the text adapter too', () => {
    const parsed = parseRoastProse(proseJson(valid));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value).toEqual(valid);
  });

  it('allows an empty habitNotes list', () => {
    expect(roastProseSchema.safeParse({ ...valid, habitNotes: [] }).success).toBe(true);
  });
});

describe('the roast schema rejects malformed answers', () => {
  const reject = (candidate: unknown, why: string): void => {
    expect(roastProseSchema.safeParse(candidate).success, why).toBe(false);
  };

  it('rejects a missing section', () => {
    const withoutHeadline = {
      archetypeLine: valid.archetypeLine,
      roastLines: valid.roastLines,
      habitNotes: valid.habitNotes,
    };
    reject(withoutHeadline, 'headline is required');
  });

  it('rejects an unknown extra key', () => {
    reject({ ...valid, extra: 'hello' }, 'strict objects reject extra keys');
  });

  it('rejects a line with no text', () => {
    reject({ ...valid, headline: { text: '', evidenceIds: ['counts'] } }, 'empty text');
  });

  it('rejects text past the length cap', () => {
    reject(
      { ...valid, headline: { text: 'x'.repeat(MAX_LINE_LENGTH + 1), evidenceIds: ['counts'] } },
      'oversized line',
    );
  });

  it('rejects an empty evidenceIds array', () => {
    reject({ ...valid, headline: { text: 'uncited', evidenceIds: [] } }, 'a claim must cite something');
  });

  it('rejects a blank evidence id', () => {
    reject({ ...valid, headline: { text: 'uncited', evidenceIds: [''] } }, 'a blank id is not an id');
  });

  it('rejects more citations than a line may carry', () => {
    const tooMany = Array.from({ length: MAX_CITATIONS_PER_LINE + 1 }, (_, index) => `id-${index}`);
    reject({ ...valid, headline: { text: 'over-cited', evidenceIds: tooMany } }, 'citation cap');
  });

  it('rejects a roastLines array with no lines', () => {
    reject({ ...valid, roastLines: [] }, 'at least one roast line');
  });

  it('rejects a missing evidenceIds on a roast line', () => {
    reject({ ...valid, roastLines: [{ text: 'no citation here' }] }, 'citation required');
  });

  it('rejects a non-string text', () => {
    reject({ ...valid, headline: { text: 42, evidenceIds: ['counts'] } }, 'text must be a string');
  });

  // The model has no field in which to have an opinion about either of these.
  it('rejects a smuggled archetype field', () => {
    reject({ ...valid, archetype: { id: 'comedy-genius', label: 'The Comedy Genius', score: 1 } }, 'backend decides');
  });

  it('rejects a smuggled score field', () => {
    reject({ ...valid, score: 100 }, 'backend decides');
  });

  it('rejects a line object that is not a line object', () => {
    reject({ ...valid, roastLines: ['just a string'] }, 'lines are objects');
  });

  it('rejects null and primitives', () => {
    for (const candidate of [null, undefined, 7, 'a string', true, [valid]]) {
      expect(roastProseSchema.safeParse(candidate).success, String(candidate)).toBe(false);
    }
  });
});

describe('the text adapter reports why it failed', () => {
  it('describes a response that is not JSON', () => {
    const parsed = parseRoastProse('definitely not json');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain('not valid JSON');
  });

  it('describes a response that is JSON but the wrong shape', () => {
    const parsed = parseRoastProse('{"headline":"too short"}');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error).toContain('did not match the roast schema');
      expect(parsed.error).toContain('headline');
    }
  });

  it('names the unrecognised key when the model adds one', () => {
    const parsed = parseRoastProse(proseJson({ ...valid, mood: 'chaotic' } as never));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(/Unrecognized key|unrecognized key/i);
  });

  it('caps how many issues it lists', () => {
    const parsed = parseRoastProse('{"a":1,"b":2,"c":3,"d":4,"e":5,"f":6,"g":7,"h":8}');
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error.split(';').length).toBeLessThanOrEqual(5);
  });

  it('rejects an empty response body', () => {
    expect(parseRoastProse('').ok).toBe(false);
  });
});

describe('the schema advertised to Gemini', () => {
  it('is derived from the same object the answer is parsed with', () => {
    const schema = roastResponseJsonSchema();
    const properties = schema['properties'] as Record<string, unknown>;
    expect(Object.keys(properties).sort()).toEqual(['archetypeLine', 'habitNotes', 'headline', 'roastLines']);
    expect(schema['required']).toEqual(['headline', 'archetypeLine', 'roastLines', 'habitNotes']);
  });

  it('forbids extra properties, which is what makes a smuggled score impossible', () => {
    const schema = roastResponseJsonSchema();
    const properties = schema['properties'] as Record<string, Record<string, unknown>>;
    expect(schema['additionalProperties']).toBe(false);
    expect(properties['headline']?.['additionalProperties']).toBe(false);
  });

  it('carries the length and count limits through to the advertised schema', () => {
    const properties = roastResponseJsonSchema()['properties'] as Record<string, Record<string, unknown>>;
    const headline = properties['headline'] as unknown as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(headline.properties['text']?.['maxLength']).toBe(MAX_LINE_LENGTH);
    expect(headline.properties['text']?.['minLength']).toBe(1);
    expect(headline.properties['evidenceIds']?.['minItems']).toBe(1);
    expect(headline.properties['evidenceIds']?.['maxItems']).toBe(MAX_CITATIONS_PER_LINE);
  });

  it('applies the same limits when it parses the answer', () => {
    expect(citedLineSchema.safeParse({ text: 'ok', evidenceIds: ['counts'] }).success).toBe(true);
    expect(citedLineSchema.safeParse({ text: 'ok' }).success).toBe(false);
  });

  it('drops the $schema pointer', () => {
    expect(roastResponseJsonSchema()).not.toHaveProperty('$schema');
  });

  it('is stable across calls', () => {
    expect(JSON.stringify(roastResponseJsonSchema())).toBe(JSON.stringify(roastResponseJsonSchema()));
  });
});
