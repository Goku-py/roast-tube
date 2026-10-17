/**
 * The one shape the browser is allowed to see.
 *
 * Every field is an explicit projection: `AnalysisResult` is never spread into the payload, because
 * it carries things that must not leave the server (`signalSet.keywords[].sampleTitles` holds raw
 * liked-video titles). Nothing here is a raw provider record — evidence labels are the analysis
 * layer's own display copy, and `flag:meme-diet`'s quoted video title is stripped on the way out
 * with the same helper the prompt path uses.
 *
 * The model's prose and the backend's numbers are kept in separate branches of this type on purpose:
 * `roast` is untrusted text the renderer must escape, `score`/`archetype` are backend facts.
 */

import type { AnalysisResult, ScoreComponentId } from '../analysis/index';
import { stripQuotedExample } from '../ai/prompt';
import type { CitedLine, RoastReport } from '../ai/roast-schema';

/** Readable names for the score breakdown. Typed by the id union so a new component cannot be missed. */
export const SCORE_COMPONENT_LABELS: Record<ScoreComponentId, string> = {
  shortFormShare: 'Short-form share',
  lateNight: 'Late-night likes',
  categoryConcentration: 'Category concentration',
  memeShare: 'Meme vocabulary',
  subscriptionVelocity: 'Subscription velocity',
  collectionVolume: 'Collection size',
  obscurity: 'Obscure likes',
  recencyLag: 'Back-catalogue likes',
};

export interface DemoLabel {
  /** The fixture key this report was built from. */
  fixture: string;
  label: string;
  blurb: string;
  /** `synthetic` for a fixture, `live` for the visitor's own library. The UI wording follows it. */
  provenance: 'synthetic' | 'live';
  note: string;
}

export interface ReportPayload {
  demo: DemoLabel;
  generatedAt: string;
  timeZone: string;
  confidence: 'low' | 'medium' | 'high';
  /** Backend-computed. Never read from the model. */
  score: number;
  scoreComponents: { id: ScoreComponentId; label: string; weight: number; raw: number; normalized: number; contribution: number }[];
  archetype: { id: string; label: string; score: number };
  archetypeRunnersUp: { id: string; label: string; score: number }[];
  /** Untrusted display text. Escape on render; never treat as markup. */
  roast: {
    headline: CitedLine;
    archetypeLine: CitedLine;
    roastLines: CitedLine[];
    habitNotes: CitedLine[];
    source: 'gemini' | 'template';
    model: string | null;
    droppedLines: number;
  };
  redFlags: { id: string; title: string; detail: string; evidenceIds: string[] }[];
  evidence: { id: string; kind: string; label: string; value: string }[];
  counts: {
    likedVideos: number;
    subscriptions: number;
    playlists: number;
    playlistItems: number;
    distinctLikedChannels: number;
    distinctCategories: number;
    total: number;
  };
  categories: { name: string; likedCount: number; subscribedCount: number }[];
  keywords: { label: string; likedMatchCount: number; subscribedMatchCount: number }[];
  sources: { source: string; status: string; itemCount: number }[];
  warnings: { code: string; message: string; affected: number }[];
  /** Why the template wrote this report, or what the validator removed. */
  notes: string[];
}

export function buildReportPayload(analysis: AnalysisResult, roast: RoastReport, demo: DemoLabel): ReportPayload {
  return {
    demo,
    generatedAt: analysis.signalSet.generatedAt,
    timeZone: analysis.signalSet.timeZone,
    confidence: analysis.confidence,
    score: analysis.score.score,
    scoreComponents: analysis.score.components.map((component) => ({
      id: component.id,
      label: SCORE_COMPONENT_LABELS[component.id],
      weight: component.weight,
      raw: component.raw,
      normalized: component.normalized,
      contribution: component.contribution,
    })),
    archetype: { id: analysis.archetype.id, label: analysis.archetype.label, score: analysis.archetype.score },
    archetypeRunnersUp: analysis.archetypeRunnersUp.map((match) => ({
      id: match.id,
      label: match.label,
      score: match.score,
    })),
    roast: {
      headline: roast.headline,
      archetypeLine: roast.archetypeLine,
      roastLines: roast.roastLines,
      habitNotes: roast.habitNotes,
      source: roast.source,
      model: roast.model,
      droppedLines: roast.droppedLines,
    },
    redFlags: analysis.redFlags.map((flag) => ({
      id: flag.id,
      title: flag.title,
      // The one backend string that embeds a raw record. Stripped here as well as in the prompt.
      detail: stripQuotedExample(flag.detail),
      evidenceIds: [...flag.evidenceIds],
    })),
    evidence: analysis.evidence.map((record) => ({
      id: record.id,
      kind: record.kind,
      label: record.label,
      value: String(record.value),
    })),
    counts: { ...analysis.signalSet.counts },
    categories: analysis.signalSet.categories.map((category) => ({
      name: category.categoryName,
      likedCount: category.likedCount,
      subscribedCount: category.subscribedCount,
    })),
    // Deliberately no sampleTitles: those are raw video titles.
    keywords: analysis.signalSet.keywords.map((bucket) => ({
      label: bucket.label,
      likedMatchCount: bucket.likedMatchCount,
      subscribedMatchCount: bucket.subscribedMatchCount,
    })),
    sources: analysis.sources.map((report) => ({
      source: report.source,
      status: report.status,
      itemCount: report.itemCount,
    })),
    warnings: analysis.warnings.map((warning) => ({
      code: warning.code,
      message: warning.message,
      affected: warning.affected,
    })),
    notes: [...roast.notes],
  };
}
