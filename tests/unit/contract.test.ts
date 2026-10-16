/**
 * Contract tests — the rules the product cannot break.
 *
 * 1. Determinism: same input, same output, byte for byte.
 * 2. Traceability: every red flag cites evidence that is actually present in the result.
 * 3. No consumption claims: liked/subscribed/saved is intent, never viewing.
 * 4. Provenance: fixtures are synthetic and say so.
 */

import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import { CONSUMPTION_LANGUAGE } from '../../src/lib/analysis/config';
import type { AnalysisResult, RawActivity } from '../../src/lib/analysis/types';
import { FIXTURES } from '../fixtures/synthetic';
import { ADVERSARIAL_CASES } from '../fixtures/adversarial';

const results = FIXTURES.map((fixture) => ({
  label: fixture.name,
  result: analyze({ activity: fixture.activity, timeZone: fixture.timeZone }),
}));

const adversarialResults = ADVERSARIAL_CASES.map((testCase) => ({
  label: testCase.name,
  result: analyze(testCase.input),
}));

const everyResult = [
  ...results,
  ...adversarialResults.filter((entry) => !results.some((known) => known.label === entry.label)),
];

/** Every user-facing string in a result. */
function userFacingStrings(result: AnalysisResult): string[] {
  return [
    ...result.evidence.map((record) => `${record.label} ${record.value}`),
    ...result.redFlags.flatMap((flag) => [flag.title, flag.detail]),
    ...result.warnings.map((warning) => warning.message),
    ...result.score.components.map((component) => component.id),
    result.archetype.label,
    ...result.archetypeRunnersUp.map((match) => match.label),
  ];
}

describe('determinism', () => {
  it('returns an identical result for an identical input', () => {
    for (const fixture of FIXTURES) {
      const input = { activity: fixture.activity, timeZone: fixture.timeZone };
      expect(JSON.stringify(analyze(input)), fixture.name).toBe(JSON.stringify(analyze(input)));
    }
  });

  it('does not depend on the order of the data it was given', () => {
    for (const fixture of FIXTURES) {
      const shuffled: RawActivity = {
        ...fixture.activity,
        likedVideos: [...fixture.activity.likedVideos].reverse(),
        subscriptions: [...fixture.activity.subscriptions].reverse(),
      };
      const forward = analyze({ activity: fixture.activity, timeZone: fixture.timeZone });
      const backward = analyze({ activity: shuffled, timeZone: fixture.timeZone });

      expect(backward.score.score, fixture.name).toBe(forward.score.score);
      expect(backward.archetype.id, fixture.name).toBe(forward.archetype.id);
      expect(backward.signalSet.concentration.topChannel?.channelId, fixture.name).toBe(
        forward.signalSet.concentration.topChannel?.channelId,
      );
    }
  });

  it('stamps the result with the fetch time the input carried, and never the current clock', () => {
    for (const fixture of FIXTURES) {
      expect(analyze({ activity: fixture.activity, timeZone: fixture.timeZone }).signalSet.generatedAt).toBe(
        fixture.activity.fetchedAt,
      );
    }
  });
});

describe('traceability', () => {
  it('gives every red flag at least one evidence id that exists in the result', () => {
    let flagsChecked = 0;

    for (const { label, result } of everyResult) {
      const available = new Set(result.evidence.map((record) => record.id));

      for (const flag of result.redFlags) {
        flagsChecked += 1;
        expect(flag.evidenceIds.length, `${label}:${flag.id}`).toBeGreaterThan(0);
        for (const id of flag.evidenceIds) {
          expect(available.has(id), `${label}:${flag.id} cites ${id}`).toBe(true);
        }
      }
    }

    // Guards against the loop silently passing because no flag was ever produced.
    expect(flagsChecked).toBeGreaterThan(8);
  });

  it('never lets a red flag survive without evidence', () => {
    // The sparse fixture is below every threshold; nothing may be claimed on it.
    const sparse = results.find((entry) => entry.label === 'sparse');
    expect(sparse?.result.redFlags).toEqual([]);
  });

  it('quotes only video titles that came from the input', () => {
    for (const fixture of FIXTURES) {
      const titles = new Set(fixture.activity.likedVideos.map((video) => video.title));
      const { result } = results.find((entry) => entry.label === fixture.name)!;

      for (const bucket of result.signalSet.keywords) {
        for (const sample of bucket.sampleTitles) {
          expect(titles.has(sample), `${fixture.name}:${bucket.id} quotes "${sample}"`).toBe(true);
        }
      }
    }
  });

  it('emits evidence ids that are unique and non-empty', () => {
    for (const { label, result } of everyResult) {
      const ids = result.evidence.map((record) => record.id);
      expect(new Set(ids).size, label).toBe(ids.length);
      expect(ids.every((id) => id.length > 0), label).toBe(true);
    }
  });

  it('describes itself as what the API exposed, not as the whole account', () => {
    const withLikes = results.filter((entry) => entry.result.signalSet.counts.likedVideos > 0);
    expect(withLikes.length).toBeGreaterThan(0);

    for (const { label, result } of withLikes) {
      expect(result.warnings.map((warning) => warning.code), label).toContain('likes-may-be-incomplete');
    }
  });
});

describe('no consumption claims', () => {
  it('uses none of the banned vocabulary in any user-facing string', () => {
    for (const { label, result } of everyResult) {
      for (const text of userFacingStrings(result)) {
        const lower = text.toLowerCase();
        for (const banned of CONSUMPTION_LANGUAGE) {
          expect(lower.includes(banned), `${label}: "${text}" contains "${banned}"`).toBe(false);
        }
      }
    }
  });

  it('keeps the banned list populated, so the check above cannot pass vacuously', () => {
    expect(CONSUMPTION_LANGUAGE.length).toBeGreaterThan(10);
  });
});

describe('warnings', () => {
  it('are sorted and deduplicated by code', () => {
    for (const { label, result } of everyResult) {
      const codes = result.warnings.map((warning) => warning.code);
      expect(codes, label).toEqual([...codes].sort());
      expect(new Set(codes).size, label).toBe(codes.length);
    }
  });

  it('carry a non-empty message', () => {
    for (const { label, result } of everyResult) {
      for (const warning of result.warnings) {
        expect(warning.message.length, `${label}:${warning.code}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('confidence thresholds', () => {
  function subscriptionsOnly(count: number): unknown {
    return {
      activity: {
        channel: null,
        likedVideos: [],
        subscriptions: Array.from({ length: count }, (_, index) => ({
          channelId: `s${index}`,
          channelTitle: `Channel ${index}`,
          categoryId: '20',
          subscribedAt: new Date(Date.UTC(2025, 0, 1) + index * 86_400_000).toISOString(),
        })),
        playlists: [],
        categoryNames: { '20': 'Gaming' },
        fetchedAt: '2025-08-01T00:00:00.000Z',
        sources: [{ source: 'subscriptions', status: 'ok', itemCount: count }],
      },
      timeZone: 'UTC',
    };
  }

  it('is low below ten items, medium below forty, high at forty', () => {
    expect(analyze(subscriptionsOnly(9)).confidence).toBe('low');
    expect(analyze(subscriptionsOnly(10)).confidence).toBe('medium');
    expect(analyze(subscriptionsOnly(39)).confidence).toBe('medium');
    expect(analyze(subscriptionsOnly(40)).confidence).toBe('high');
  });
});

describe('fixture provenance', () => {
  it('declares every synthetic fixture as synthetic', () => {
    expect(FIXTURES.length).toBeGreaterThan(0);
    for (const fixture of FIXTURES) {
      expect(fixture.provenance, fixture.name).toBe('synthetic');
      expect(fixture.notes.length, fixture.name).toBeGreaterThan(0);
    }
  });

  it('has unique fixture names', () => {
    const names = FIXTURES.map((fixture) => fixture.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
