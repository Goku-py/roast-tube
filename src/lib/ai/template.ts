/**
 * The deterministic report: complete, honest, and produced with no model call at all.
 *
 * It is the offline path, the fallback when Gemini is unavailable or its answer fails validation,
 * and the yardstick the tests compare the model against. Every line is either an evidence label
 * verbatim or backend-authored red-flag copy, so it cannot contain a fabricated fact by design.
 */

import type { AnalysisResult } from '../analysis/index';
import { evidenceIds } from '../analysis/index';
import { stripQuotedExample } from './prompt';
import { MAX_HABIT_NOTES, MAX_LINE_LENGTH, MAX_ROAST_LINES } from './roast-schema';
import type { CitedLine, RoastProse, RoastReport } from './roast-schema';

/**
 * The counts record is emitted for every snapshot, so the headline always has something to cite.
 * Taken from the analysis layer's own builder rather than spelled out here, so the two cannot drift.
 */
export const COUNTS_EVIDENCE_ID: string = evidenceIds.counts();

export function templateSections(analysis: AnalysisResult): RoastProse {
  const counts = analysis.evidence.find((record) => record.id === COUNTS_EVIDENCE_ID);
  const countsCitation = counts === undefined ? [] : [counts.id];
  const facts = analysis.evidence.filter((record) => record.id !== COUNTS_EVIDENCE_ID);
  const thin = analysis.confidence === 'low' || analysis.archetype.id === 'insufficient-data';

  const headline: CitedLine = thin
    ? {
        text: `The algorithm has no opinion yet. This report is based on ${analysis.signalSet.counts.total} collected items, which is not much to go on.`,
        evidenceIds: citationOr(countsCitation, analysis),
      }
    : {
        text: `The algorithm has you filed as ${analysis.archetype.label}, with a brain-rot score of ${analysis.score.score} out of 100.`,
        evidenceIds: citationOr(countsCitation, analysis),
      };

  const archetypeLine: CitedLine = thin
    ? {
        text: 'Come back once the liked videos, saved playlists and subscribed channels add up to something worth reading.',
        evidenceIds: citationOr(countsCitation, analysis),
      }
    : {
        // The first measured fact, in the fixed order the evidence layer emits. Deterministic, and
        // deliberately the plainest possible reading rather than a clever one.
        text: `What sits behind that label: ${firstFactText(facts)}.`,
        evidenceIds: facts[0] === undefined ? citationOr(countsCitation, analysis) : [facts[0].id],
      };

  const roastLines: CitedLine[] =
    facts.length === 0
      ? [
          {
            text: 'Nothing in this snapshot gave us anything specific to point at, so there is not much to say about the collection yet.',
            evidenceIds: citationOr(countsCitation, analysis),
          },
        ]
      : facts
          .slice(0, MAX_ROAST_LINES)
          .map((record) => ({ text: `${record.label}`, evidenceIds: [record.id] }));

  const habitNotes: CitedLine[] = analysis.redFlags
    .slice(0, MAX_HABIT_NOTES)
    // `flag:meme-diet` embeds a raw liked-video title as a quoted example; the prompt path strips it,
    // and the default no-key path must not ship it either.
    .map((flag) => ({
      text: `${flag.title}: ${stripQuotedExample(flag.detail)}`,
      evidenceIds: [...flag.evidenceIds],
    }));

  // Model lines are length-checked by the Zod schema. Template lines quote evidence labels and
  // red-flag details verbatim, and those embed input-controlled names (a category or channel name), so
  // they are clamped here to the same ceiling the report shape promises.
  const clampLine = (line: CitedLine): CitedLine => ({
    text: line.text.length > MAX_LINE_LENGTH ? `${line.text.slice(0, MAX_LINE_LENGTH - 3)}...` : line.text,
    evidenceIds: line.evidenceIds,
  });

  return {
    headline: clampLine(headline),
    archetypeLine: clampLine(archetypeLine),
    roastLines: roastLines.map(clampLine),
    habitNotes: habitNotes.map(clampLine),
  };
}

export function renderTemplateRoast(analysis: AnalysisResult, notes: string[] = []): RoastReport {
  return {
    ...templateSections(analysis),
    archetype: analysis.archetype,
    score: analysis.score.score,
    source: 'template',
    model: null,
    droppedLines: 0,
    notes,
  };
}

/**
 * A line must cite something that exists. If even the counts record is missing — which would mean
 * the evidence layer emitted nothing — the line carries no citation rather than a broken one.
 */
function citationOr(citation: readonly string[], analysis: AnalysisResult): string[] {
  if (citation.length > 0) return [...citation];
  return analysis.evidence.length > 0 && analysis.evidence[0] !== undefined
    ? [analysis.evidence[0].id]
    : [];
}

function firstFactText(facts: readonly { label: string }[]): string {
  const first = facts[0];
  if (first === undefined) return 'only the collection totals were measurable in this snapshot';
  // Evidence labels end in a full stop; the sentence wrapper does not want two.
  return first.label.replace(/\.$/, '').toLowerCase();
}
