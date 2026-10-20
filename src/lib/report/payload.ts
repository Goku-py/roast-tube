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

import { z } from 'zod';
import type { AnalysisResult, ScoreComponentId } from '../analysis/index';
import { stripQuotedExample } from '../ai/prompt';
import { citedLineSchema, roastProseSchema } from '../ai/roast-schema';
import type { CitedLine, RoastReport } from '../ai/roast-schema';

/** Readable names for the score breakdown. Typed by the id union so a new component cannot be missed. */
export const SCORE_COMPONENT_LABELS: Record<ScoreComponentId, string> = {
  shortFormShare: 'Shorts on your shelf',
  lateNight: 'Likes after midnight',
  categoryConcentration: 'Tunnel vision',
  memeShare: 'Meme-heavy titles',
  subscriptionVelocity: 'Subscription sprees',
  collectionVolume: 'Shelf size',
  obscurity: 'Hidden-gem taste',
  recencyLag: 'Back-catalogue taste',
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

/*
 * The strict inverse of `buildReportPayload`. The share route parses an incoming payload with it so
 * a client cannot publish a fabricated or widened shape; the runtime output above is unchanged and
 * every field here mirrors it one-for-one (verified by a round-trip test on every fixture).
 */

/** The component ids are exactly the keys of the label record, so a new component cannot be missed. */
const scoreComponentIdSchema = z.enum(
  Object.keys(SCORE_COMPONENT_LABELS) as [ScoreComponentId, ...ScoreComponentId[]],
);

const archetypeMatchSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
  // The analysis layer clamps fit to [0, 1], so that range is the faithful shape, not a guess.
  score: z.number().min(0).max(1),
});

export const ReportPayloadSchema = z.strictObject({
  demo: z.strictObject({
    fixture: z.string().min(1),
    label: z.string().min(1),
    blurb: z.string().min(1),
    provenance: z.enum(['synthetic', 'live']),
    note: z.string().min(1),
  }),
  generatedAt: z.string().min(1),
  timeZone: z.string().min(1),
  confidence: z.enum(['low', 'medium', 'high']),
  /** Backend-computed and clamped to 0..100 by the scoring layer; the same range the card shows. */
  score: z.number().int().min(0).max(100),
  scoreComponents: z.array(
    z.strictObject({
      id: scoreComponentIdSchema,
      label: z.string().min(1),
      weight: z.number(),
      raw: z.number(),
      normalized: z.number(),
      contribution: z.number(),
    }),
  ),
  archetype: archetypeMatchSchema,
  archetypeRunnersUp: z.array(archetypeMatchSchema),
  // The prose branch reuses the model-output schema verbatim: same validation on the way in and out.
  roast: z.strictObject({
    ...roastProseSchema.shape,
    source: z.enum(['gemini', 'template']),
    model: z.string().nullable(),
    droppedLines: z.number().int().min(0),
  }),
  redFlags: z.array(
    z.strictObject({
      id: z.string().min(1),
      title: z.string().min(1),
      detail: z.string().min(1),
      evidenceIds: z.array(z.string().min(1)),
    }),
  ),
  evidence: z.array(
    z.strictObject({
      id: z.string().min(1),
      kind: z.string().min(1),
      label: z.string().min(1),
      value: z.string().min(1),
    }),
  ),
  counts: z.strictObject({
    likedVideos: z.number(),
    subscriptions: z.number(),
    playlists: z.number(),
    playlistItems: z.number(),
    distinctLikedChannels: z.number(),
    distinctCategories: z.number(),
    total: z.number(),
  }),
  categories: z.array(
    z.strictObject({
      name: z.string().min(1),
      likedCount: z.number(),
      subscribedCount: z.number(),
    }),
  ),
  keywords: z.array(
    z.strictObject({
      label: z.string().min(1),
      likedMatchCount: z.number(),
      subscribedMatchCount: z.number(),
    }),
  ),
  sources: z.array(
    z.strictObject({
      source: z.string().min(1),
      status: z.string().min(1),
      itemCount: z.number(),
    }),
  ),
  warnings: z.array(
    z.strictObject({
      code: z.string().min(1),
      message: z.string().min(1),
      affected: z.number(),
    }),
  ),
  notes: z.array(z.string()),
});

/** The card projection the share page and the OG PNG render: only what the card shows. */
export const ShareCardSchema = z.strictObject({
  score: z.number().int().min(0).max(100),
  headline: z.string().min(1),
  archetype: z.strictObject({ id: z.string().min(1), label: z.string().min(1) }),
});
export type ShareCardData = z.infer<typeof ShareCardSchema>;
