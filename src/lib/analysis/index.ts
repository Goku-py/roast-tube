/**
 * Public entry point for the analysis layer.
 *
 * `analyze` is pure and total: any input, including `null`, garbage, partial snapshots and empty
 * accounts, produces a complete `AnalysisResult` rather than an exception. Whatever could not be
 * read is reported in `warnings` instead of being guessed at.
 *
 * This module must never import from `lib/ai`. A static test enforces that, along with the absence
 * of I/O, clocks and randomness anywhere in the folder.
 */

import {
  MIN_ITEMS_FOR_ARCHETYPE,
  MIN_ITEMS_FOR_CONFIDENCE,
  MIN_ITEMS_FOR_HIGH_CONFIDENCE,
} from './config';
import { buildRedFlags } from './contradictions';
import { buildEvidence } from './evidence';
import { buildSignalSet } from './metrics';
import { sanitizeActivity } from './sanitize';
import { computeBrainRotScore, selectArchetype } from './scoring';
import type { AnalysisInput, AnalysisResult, AnalysisWarning } from './types';
import { resolveTimeZone } from './util';

function lowConfidenceWarning(total: number): AnalysisWarning {
  return {
    code: 'sparse-data',
    message:
      `Only ${total} items were available, under the ${MIN_ITEMS_FOR_CONFIDENCE} needed for a ` +
      'report that means much. No type is guessed for you, and nothing is flagged on this little ' +
      'evidence.',
    affected: total,
  };
}

/**
 * The liked-videos playlist can return fewer items than the account actually holds — this is a
 * known YouTube Data API behaviour, not something the app can correct. Surfaced so the UI can say
 * "based on what the API exposed" rather than implying a complete account history.
 */
function likesCompletenessWarning(likedVideos: number): AnalysisWarning {
  return {
    code: 'likes-may-be-incomplete',
    message:
      'The liked-videos list YouTube hands back can be a subset of what the account really holds. ' +
      'These counts describe what that collection showed us, not necessarily the whole account.',
    affected: likedVideos,
  };
}

function confidenceFor(total: number): 'high' | 'medium' | 'low' {
  if (total < MIN_ITEMS_FOR_CONFIDENCE) return 'low';
  if (total < MIN_ITEMS_FOR_HIGH_CONFIDENCE) return 'medium';
  return 'high';
}

export function analyze(input: unknown): AnalysisResult {
  const candidate: Partial<AnalysisInput> =
    typeof input === 'object' && input !== null ? (input as Partial<AnalysisInput>) : {};

  const sanitized = sanitizeActivity(candidate.activity);
  const timeZone = resolveTimeZone(candidate.timeZone);

  // Signals are computed in the resolved timezone: UTC when the requested one was unusable.
  const signalSet = buildSignalSet(sanitized, timeZone.timeZone);
  const score = computeBrainRotScore(signalSet);
  const { archetype, runnersUp } = selectArchetype(signalSet);
  const evidence = buildEvidence(signalSet);
  const availableEvidenceIds = new Set(evidence.map((entry) => entry.id));
  // The sparse-data warning promises that nothing is claimed on thin evidence, so the flags are
  // withheld at MIN_ITEMS_FOR_CONFIDENCE, the same threshold that message uses. Archetype
  // selection keeps its own floor (MIN_ITEMS_FOR_ARCHETYPE); both are 10 today but nothing
  // enforces equality, so the flags are gated on the confidence threshold explicitly.
  const redFlags =
    signalSet.counts.total < MIN_ITEMS_FOR_CONFIDENCE
      ? []
      : buildRedFlags(signalSet, availableEvidenceIds);

  const warnings: AnalysisWarning[] = [...sanitized.warnings];
  if (!timeZone.valid) {
    warnings.push({
      code: 'invalid-time-zone',
      message:
        'We could not tell which timezone you are in, so the local-hour counts were done in UTC.',
      affected: 0,
    });
  }
  if (signalSet.counts.likedVideos > 0) {
    warnings.push(likesCompletenessWarning(signalSet.counts.likedVideos));
  }
  if (signalSet.counts.total < MIN_ITEMS_FOR_CONFIDENCE) {
    warnings.push(lowConfidenceWarning(signalSet.counts.total));
  }
  warnings.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));

  return {
    signalSet,
    evidence,
    score,
    archetype,
    archetypeRunnersUp: runnersUp,
    redFlags,
    sources: sanitized.sources,
    warnings,
    confidence: confidenceFor(signalSet.counts.total),
  };
}

export { ARCHETYPES } from './types';
export type {
  AnalysisInput,
  AnalysisResult,
  AnalysisWarning,
  AnalysisWarningCode,
  ArchetypeId,
  ArchetypeMatch,
  BrainRotScore,
  CategorySignal,
  DataSourceReport,
  Evidence,
  EvidenceKind,
  HourSignal,
  KeywordBucketId,
  KeywordBucketSignal,
  RedFlag,
  ScoreComponent,
  ScoreComponentId,
  SignalSet,
} from './types';
export {
  ARCHETYPE_ORDER,
  componentInputs,
  computeBrainRotScore,
  selectArchetype,
} from './scoring';
export { evidenceIds } from './evidence';
export {
  CONSUMPTION_LANGUAGE,
  KEYWORD_BUCKETS,
  LATE_NIGHT_END_HOUR,
  LATE_NIGHT_START_HOUR,
  MIN_ITEMS_FOR_ARCHETYPE,
  OBSCURE_VIEW_THRESHOLD,
  OLD_CONTENT_DAYS,
  RED_FLAG_THRESHOLDS,
  SCORE_CAPS,
  SCORE_COMPONENT_IDS,
  SCORE_WEIGHTS,
  SHORT_FORM_MAX_SECONDS,
} from './config';
