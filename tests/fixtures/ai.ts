/**
 * Shared helpers for the `ai/` tests.
 *
 * `validProseFor` builds an answer that is structurally valid AND cites only ids the analysis really
 * contains, so a test that expects a line to survive can use it directly. Individual tests then
 * corrupt exactly one field to prove the validator catches that one thing.
 */

import type { AnalysisResult } from '../../src/lib/analysis/index';
import type { GeminiClient } from '../../src/lib/ai/gemini';
import type { RoastProse } from '../../src/lib/ai/roast-schema';

export function validProseFor(analysis: AnalysisResult): RoastProse {
  const ids = analysis.evidence.map((record) => record.id);
  const cite = ids.length > 0 ? [ids[0] as string] : ['counts'];
  return {
    headline: { text: 'Filed under a label, and the label has receipts.', evidenceIds: cite },
    archetypeLine: { text: 'The label comes from the shape of the collection.', evidenceIds: cite },
    roastLines: [{ text: 'The shelf says more about the person than the person does.', evidenceIds: cite }],
    habitNotes: [],
  };
}

export const proseJson = (prose: RoastProse): string => JSON.stringify(prose);

export interface FakeClient extends GeminiClient {
  readonly calls: string[];
  readonly schemas: Record<string, unknown>[];
}

/**
 * A client that returns the queued answers in order. Queue `Error` (or a function returning one) to
 * make that call fail. Calling it more times than it has answers throws, so a test that expects
 * "exactly one repair" fails loudly if the code asks a third time.
 */
export function fakeClient(
  responses: (string | Error | (() => string | Error))[],
): FakeClient {
  const calls: string[] = [];
  const schemas: Record<string, unknown>[] = [];
  return {
    model: 'fake-gemini-model',
    calls,
    schemas,
    async generateText(prompt: string, responseJsonSchema: Record<string, unknown>): Promise<string> {
      calls.push(prompt);
      schemas.push(responseJsonSchema);
      const queued = responses[calls.length - 1];
      if (queued === undefined) {
        throw new Error(`the fake client was called ${calls.length} times but was given ${responses.length} answers`);
      }
      const answer = typeof queued === 'function' ? queued() : queued;
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}
