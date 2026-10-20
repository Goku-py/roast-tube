/**
 * Generation: prompt, call, validate, one bounded repair, then fall back.
 *
 * The order matters and is the whole anti-hallucination guarantee. The model's answer is only ever
 * a proposal: every line is dropped unless it cites evidence that was actually supplied, states no
 * number absent from that evidence, and clears the content contract. Any section left empty by those
 * drops is filled from the deterministic template rather than shipped short.
 *
 * `archetype` and `score` on the returned report are copied from the `AnalysisResult`. The model has
 * no field in which to express an opinion about either.
 */

import type { AnalysisResult } from '../analysis/index';
import { createGeminiClient } from './gemini';
import type { GeminiClient } from './gemini';
import {
  allowedNumbers,
  buildRepairPrompt,
  buildRoastPrompt,
  findModelViolations,
  findUnsupportedNumbers,
} from './prompt';
import { parseRoastProse, roastResponseJsonSchema } from './roast-schema';
import type { CitedLine, RoastProse, RoastReport } from './roast-schema';
import { renderTemplateRoast, templateSections } from './template';

/** One initial attempt plus one repair. A third try would be a bug, not a policy. */
export const MAX_MODEL_ATTEMPTS = 2;

export interface GenerateRoastOptions {
  /** Inject a client (tests). `null` forces the template path without touching configuration. */
  client?: GeminiClient | null;
  /** Environment to read configuration from. Defaults to process.env. */
  env?: Record<string, string | undefined>;
}

export async function generateRoast(
  analysis: AnalysisResult,
  options: GenerateRoastOptions = {},
): Promise<RoastReport> {
  let client: GeminiClient | null;
  try {
    client = options.client === undefined ? createGeminiClient(options.env === undefined ? {} : { env: options.env }) : options.client;
  } catch (error) {
    // assertServerRuntime throws where browser globals exist, and the SDK constructor can throw on an
    // unusable key. This function's contract is to always resolve to a report, so a client that cannot
    // be built is a reason to use the template rather than to reject the caller. The note the caller
    // sees is fixed copy; no raw error text reaches logs or the browser.
    return renderTemplateRoast(analysis, [
      'A Gemini client could not be built, so this report was written deterministically from the evidence.',
    ]);
  }

  if (client === null) {
    return renderTemplateRoast(analysis, [
      'No Gemini API key was configured, so this report was written deterministically from the evidence.',
    ]);
  }

  let prompt = buildRoastPrompt(analysis);
  let lastError = '';

  for (let attempt = 1; attempt <= MAX_MODEL_ATTEMPTS; attempt += 1) {
    let raw: string;
    try {
      raw = await client.generateText(prompt, roastResponseJsonSchema());
    } catch (error) {
      return renderTemplateRoast(analysis, [
        'The model call failed, so this report was written deterministically from the evidence.',
      ]);
    }

    const parsed = parseRoastProse(raw);
    if (parsed.ok) return compose(analysis, client.model, parsed.value);

    lastError = parsed.error;
    prompt = buildRepairPrompt(analysis, raw, lastError);
  }

  // The raw provider text never leaves the server; the note sent to the caller is fixed copy.
  return renderTemplateRoast(analysis, [
    'The model answer was rejected twice, so this report was written deterministically from the evidence.',
  ]);
}

/**
 * Characters and constructs that are never legitimate roast copy: markup, links, control characters
 * and bidi overrides. The prompt forbids them, but a channel title or category name the user chose is
 * interpolated into that prompt as plain text, so a model can be talked into emitting them. Rejecting
 * them here is what makes the prompt's own "no markdown" rule true rather than aspirational.
 */
const UNSAFE_TEXT = /<[^>]*>|https?:\/\/|www\.|[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

/**
 * The score is computed by the analysis layer. Any number a model ties to the words "score" or "out
 * of" must be that computed score, or the line is dropped: the evidence allow-list already contains
 * the score itself, so without this a wrong score could sneak through on digits that appear
 * elsewhere in the evidence.
 */
function scoreContextMismatch(text: string, score: number): boolean {
  const pattern = /\b(?:score|out of)\D{0,24}?(\d[\d,]*)/gi;
  for (const match of text.matchAll(pattern)) {
    if ((match[1] ?? '').replace(/,/g, '') !== String(score)) return true;
  }
  return false;
}

function compose(analysis: AnalysisResult, model: string, prose: RoastProse): RoastReport {
  const allowedIds = new Set(analysis.evidence.map((record) => record.id));
  const allowed = allowedNumbers(analysis);
  let dropped = 0;

  const check = (line: CitedLine): CitedLine | null => {
    const text = line.text.trim();
    if (text.length === 0) return null;

    // An unknown id means the line is talking about something that was never measured. The line goes,
    // not just the id.
    const cited = [...new Set(line.evidenceIds.map((id) => id.trim()))];
    if (cited.length === 0 || cited.some((id) => !allowedIds.has(id))) return null;

    if (findModelViolations(text).length > 0) return null;
    if (findUnsupportedNumbers(text, allowed).length > 0) return null;
    if (scoreContextMismatch(text, analysis.score.score)) return null;
    if (UNSAFE_TEXT.test(text)) return null;

    return { text, evidenceIds: cited };
  };

  const checkAll = (lines: readonly CitedLine[]): CitedLine[] => {
    const kept: CitedLine[] = [];
    for (const line of lines) {
      const checked = check(line);
      if (checked === null) dropped += 1;
      else kept.push(checked);
    }
    return kept;
  };

  const checkOne = (line: CitedLine): CitedLine | null => {
    const checked = check(line);
    if (checked === null) dropped += 1;
    return checked;
  };

  const template = templateSections(analysis);
  const headline = checkOne(prose.headline) ?? template.headline;
  const archetypeLine = checkOne(prose.archetypeLine) ?? template.archetypeLine;

  // A section emptied by validation is refilled from the template, so the report is never short.
  const modelRoastLines = checkAll(prose.roastLines);
  const roastLines = modelRoastLines.length > 0 ? modelRoastLines : template.roastLines;
  const modelHabitNotes = checkAll(prose.habitNotes);
  const habitNotes = modelHabitNotes.length > 0 ? modelHabitNotes : template.habitNotes;

  const notes: string[] = [];
  if (dropped > 0) {
    notes.push(
      `${dropped} generated line(s) were dropped for citing evidence that was not supplied or for breaking the content contract.`,
    );
  }

  return {
    headline,
    archetypeLine,
    roastLines,
    habitNotes,
    archetype: analysis.archetype,
    score: analysis.score.score,
    source: 'gemini',
    model,
    droppedLines: dropped,
    notes,
  };
}


