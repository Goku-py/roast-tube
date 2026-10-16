/**
 * The model's output shape, and the adapter that turns its raw text into a checked object.
 *
 * The Zod schema is the single source of truth: the JSON Schema sent to Gemini is derived from it,
 * and the answer is parsed with the same schema afterwards, so a response cannot pass one gate and
 * fail the other.
 *
 * Two deliberate choices:
 *  - Object schemas are strict. A model that returns an `archetype` or `score` field is rejected
 *    outright rather than trusted to agree with the backend, which decides both.
 *  - No transforms or refinements live here (no `.trim()`, no `.refine()`). They would make the
 *    derived JSON Schema unrepresentable, and cleaning up strings is the validator's job.
 */

import { z } from 'zod';
import type { ArchetypeMatch } from '../analysis/index';

/** Long enough for the wordiest red-flag detail, short enough to stop a monologue. */
export const MAX_LINE_LENGTH = 400;
export const MAX_ROAST_LINES = 6;
export const MAX_HABIT_NOTES = 4;
export const MAX_CITATIONS_PER_LINE = 6;

/**
 * `text` is untrusted display text. Length is bounded here, but callers must escape it on render and
 * must not treat it as markup — a channel name the user chose can reach it through the model.
 */
export const citedLineSchema = z.strictObject({
  text: z.string().min(1).max(MAX_LINE_LENGTH),
  /** Non-empty by construction: an uncited factual line is not a roast, it is a guess. */
  evidenceIds: z.array(z.string().min(1).max(120)).min(1).max(MAX_CITATIONS_PER_LINE),
});

export const roastProseSchema = z.strictObject({
  headline: citedLineSchema,
  archetypeLine: citedLineSchema,
  roastLines: z.array(citedLineSchema).min(1).max(MAX_ROAST_LINES),
  habitNotes: z.array(citedLineSchema).max(MAX_HABIT_NOTES),
});

export type CitedLine = z.infer<typeof citedLineSchema>;
export type RoastProse = z.infer<typeof roastProseSchema>;

/**
 * What the app renders. The prose comes from either path, but `archetype` and `score` are copied
 * from `AnalysisResult` and are never read from the model.
 */
export type RoastReport = RoastProse & {
  archetype: ArchetypeMatch;
  score: number;
  source: 'gemini' | 'template';
  /** null when the template path produced the prose. */
  model: string | null;
  /** How many lines the validator removed for citing evidence that was not supplied. */
  droppedLines: number;
  /** Why the template was used, or anything else the caller should surface. */
  notes: string[];
};

export type RoastParseResult = { ok: true; value: RoastProse } | { ok: false; error: string };

/**
 * JSON Schema for Gemini's `responseJsonSchema`, derived from the schema that parses the answer.
 */
export function roastResponseJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(roastProseSchema) as Record<string, unknown>;
  // Zod emits a `$schema` pointer. The field takes JSON Schema keywords, but the pointer is not
  // something that can be verified against the live API from here, so it is stripped rather than
  // gambled on.
  delete schema['$schema'];
  return schema;
}

export function parseRoastProse(raw: string): RoastParseResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    return { ok: false, error: `the response was not valid JSON (${describe(error)})` };
  }
  const parsed = roastProseSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, error: `the response did not match the roast schema (${formatIssues(parsed.error)})` };
  }
  return { ok: true, value: parsed.data };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.length > 0 ? issue.path.join('.') : '(root)'}: ${issue.message}`)
    .join('; ');
}
