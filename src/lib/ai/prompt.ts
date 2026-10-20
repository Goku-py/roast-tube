/**
 * Prompt construction, and the content contract that both the prompt and the model's answer obey.
 *
 * The prompt is built from `AnalysisResult` alone: computed counts, the selected archetype, the
 * brain-rot score, the backend's red flags, the warnings, and the `Evidence` records. Raw YouTube
 * records (video ids, video titles, playlist items) are never threaded through here, so `ai/` has
 * nothing to leak into a prompt even by accident.
 *
 * The lists below are also the output validator: whatever the prompt forbids, `findModelViolations`
 * and `findUnsupportedNumbers` reject after generation.
 */

import { CONSUMPTION_LANGUAGE } from '../analysis/config';
import type { AnalysisResult, DataSourceReport, Evidence, RedFlag } from '../analysis/index';

/**
 * Reuses the analysis layer's lexicon instead of keeping a second copy. The words that would assert
 * consumption are the same words in either layer, and two lists is how one of them silently rots.
 *
 * This is the *shared* contract: it is applied to the prompt and to the deterministic template, both
 * of which quote backend copy, so it may only contain terms that are wrong in any voice. The viewing
 * verbs that are only wrong in a model's voice live in MODEL_ONLY_VIEWING_TERMS below.
 */
export const BANNED_PHRASES: readonly string[] = [...CONSUMPTION_LANGUAGE];

/**
 * Words that assert consumption when a narrator uses them, and are listed separately because the
 * backend's own copy legitimately contains some of them: `flag:obscurity` says a liked video is one
 * "almost nobody has seen", which is a fact about other viewers and is frozen Phase 1 config. A model
 * line has no such excuse — "you have clearly seen every one of these twice" asserts consumption
 * without containing any word from the shared list — so these are checked against model output only.
 */
export const MODEL_ONLY_VIEWING_TERMS: readonly string[] = ['seen', 'saw', 'viewed', 'watch'];

/** Framing that reads as a diagnosis. This is a comedy report, not a screening. */
export const CLINICAL_TERMS: readonly string[] = [
  'disorder',
  'diagnos',
  'clinical',
  'symptom',
  'syndrome',
  'therapy',
  'therapist',
  'prescrib',
  'depress',
  'anxiety',
  'anxious',
  'mental health',
  'psycholog',
  'psychiatr',
  'ocd',
  'adhd',
  'trauma',
];

/**
 * A backstop, not a classifier. It catches the obvious ways a roast turns into a remark about who
 * someone is. Matched at a word start, so "average" is not read as a comment on age.
 */
export const PROTECTED_ATTRIBUTE_TERMS: readonly string[] = [
  'race',
  'ethnic',
  'religion',
  'religious',
  'gender',
  'sexuality',
  'sexual',
  'nationality',
  'immigrant',
  'disabled',
  'disability',
  'wheelchair',
  'overweight',
  'obese',
  'ugly',
  'unattractive',
  'appearance',
  'body',
];

const ALL_BANNED_TERMS: readonly string[] = [
  ...BANNED_PHRASES,
  ...CLINICAL_TERMS,
  ...PROTECTED_ATTRIBUTE_TERMS,
];

/** Runs of punctuation become a space, so "watch-history" reads as the phrase the list names. */
function flatten(text: string): string {
  return text.replace(/[^A-Za-z0-9]+/g, ' ');
}

function matchesTerm(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Leading word boundary only, so "diagnos" catches "diagnosis" and "depress" catches "depression".
  return new RegExp(`\\b${escaped}`, 'i').test(text);
}

export function findBannedPhrases(text: string): string[] {
  // shortcut: non-ASCII homoglyphs and leetspeak are not chased; a model has no reason to reach for
  // them, and chasing them costs more false positives than it buys.
  const flat = flatten(text);
  return ALL_BANNED_TERMS.filter((term) => matchesTerm(flat, term));
}

/** Throws on a violation. Used by the tests over both the prompt and validator-approved output. */
export function assertNoBannedPhrases(text: string, label = 'text'): void {
  const found = findBannedPhrases(text);
  if (found.length > 0) {
    throw new Error(`${label} contains banned language: ${found.join(', ')}`);
  }
}

/**
 * Everything a *model* line may not contain: the shared contract, plus the viewing verbs that are
 * only objectionable in a narrator's voice. This is what `compose` applies to generated prose.
 */
export function findModelViolations(text: string): string[] {
  const flat = flatten(text);
  return [...ALL_BANNED_TERMS, ...MODEL_ONLY_VIEWING_TERMS].filter((term) => matchesTerm(flat, term));
}

/**
 * The score is reported out of this. The prompt states it, so a model echoing "out of 100" is quoting
 * the backend rather than asserting a fact about the person, and must not be dropped for it.
 */
export const SCORE_SCALE = 100;

/**
 * Numbers the report is allowed to state: the digits already present in the evidence, plus the score,
 * the score's scale, the archetype label, the data sources and the backend's red flags.
 *
 * Only runs of three or more digits are checked by the bare-count rule. Smaller numbers ("2 AM",
 * "top 5") are ordinary speech and rejecting them would throw away good lines for nothing.
 */
export function allowedNumbers(analysis: AnalysisResult): Set<string> {
  const allowed = new Set<string>();
  const collect = (text: string): void => {
    for (const match of text.matchAll(/\d[\d,]*/g)) allowed.add(match[0].replace(/,/g, ''));
  };
  for (const record of analysis.evidence) {
    collect(String(record.value));
    collect(record.label);
    collect(record.id);
  }
  collect(String(analysis.score.score));
  collect(String(SCORE_SCALE));
  collect(analysis.archetype.label);
  // The prompt prints each source's item count, so a line repeating one of them is quoting us.
  for (const source of analysis.sources) collect(String(source.itemCount));
  for (const flag of analysis.redFlags) {
    collect(flag.title);
    collect(flag.detail);
  }
  return allowed;
}

export function findUnsupportedNumbers(text: string, allowed: ReadonlySet<string>): string[] {
  const found = new Set<string>();
  // Reports the matched text as written: a test asserts an invented "12,345" is reported with its
  // separator, so the comma-stripped form is only used for the allow-list lookup.
  const check = (raw: string): void => {
    if (raw.length === 0) return;
    if (!allowed.has(raw.replace(/,/g, ''))) found.add(raw);
  };

  // Bare counts of three or more digits. One- and two-digit invented metrics ("2 AM", "top 5") pass
  // here: they are ordinary speech, and rejecting them throws away good lines. Score-context numbers
  // are bound to the backend-computed score in generate.ts (I1, handled elsewhere), not re-derived here.
  for (const match of text.matchAll(/\d[\d,]{2,}/g)) check(match[0]);

  // A percentage or a stated score is a claim of measurement whatever its width, so "97%" and
  // "score of 12" are checked even though those numbers are only two digits.
  for (const match of text.matchAll(/(\d[\d,]*)\s*%/g)) check(match[1] ?? '');
  for (const match of text.matchAll(/\b(?:score|out of)\D{0,24}?(\d[\d,]*)/gi)) check(match[1] ?? '');

  // shortcut: spelled-out numerals ("over a thousand") and decimals are not checked. Upgrade if a
  // live model turns out to invent measurements in words rather than digits.
  return [...found];
}

const RULES = [
  'You write short, dry, specific comedy about one person and their YouTube library.',
  'Write for a smart friend who does not work in tech: short sentences, second person, plain casual English. Dry jokes, never mean ones, and never a joke about who the person is.',
  'Everything you write is about what they chose to collect: videos they liked, playlists they saved, and channels they subscribed to.',
  'Never describe viewing behaviour, attention, or time spent with a video, and never claim or imply that a video was played all the way through.',
  'Never mention a number, category, channel, or topic that is not in the evidence list. Do not do arithmetic on the evidence either.',
  'Every line must cite at least one evidence id, copied exactly from the list. Never invent an id.',
  'The archetype and the brain-rot score are computed by the backend and given to you. Describe the archetype you are given; never propose a different one, never invent one, and never state a different score.',
  'No medical framing and no speculation about health. Jokes are about the library, never about who the person is.',
  'No technical or corporate words. Say what a thing means in words a person would use — not "normalized", "weighted", "contribution", "vector", "bucket", "divergence" or "signal set".',
  'Keep every line under 400 characters. No emoji, no hashtags, no markdown.',
].join('\n');

const OUTPUT_CONTRACT = [
  'Return one JSON object with exactly these keys and no others:',
  '{',
  '  "headline": { "text": string, "evidenceIds": string[] },',
  '  "archetypeLine": { "text": string, "evidenceIds": string[] },',
  '  "roastLines": [ { "text": string, "evidenceIds": string[] } ],',
  '  "habitNotes": [ { "text": string, "evidenceIds": string[] } ]',
  '}',
  '"roastLines" must hold 1 to 6 items. "habitNotes" may hold up to 4. Every "evidenceIds" array must',
  'hold at least one id taken verbatim from the evidence list.',
].join('\n');

function renderCounts(analysis: AnalysisResult): string {
  const { counts } = analysis.signalSet;
  const lines = [
    `Liked videos: ${counts.likedVideos}`,
    `Subscribed channels: ${counts.subscriptions}`,
    `Saved playlists: ${counts.playlists} (${counts.playlistItems} items across them)`,
    `Distinct channels behind the liked videos: ${counts.distinctLikedChannels}`,
    `Distinct categories: ${counts.distinctCategories}`,
    `Timezone the hour histogram was computed in: ${analysis.signalSet.timeZone}`,
    `Brain-rot score (backend, out of ${SCORE_SCALE}): ${analysis.score.score}`,
    `Selected archetype (backend): ${analysis.archetype.label} (${analysis.archetype.id})`,
    `Data confidence: ${analysis.confidence}`,
  ];
  if (analysis.archetypeRunnersUp.length > 0) {
    lines.push(
      `Runner-up archetypes: ${analysis.archetypeRunnersUp.map((match) => match.label).join(', ')}`,
    );
  }
  return lines.map((line) => `- ${line}`).join('\n');
}

function sanitizeLabel(label: string): string {
  // Controls and newlines are the only characters in an evidence label that could break out of the
  // `- [id] (kind) label value=...` line structure the model reads. Strip them at the prompt boundary;
  // downstream `compose` already drops lines carrying `<…>`, URLs, control and bidi characters.
  return label.replace(/[\x00-\x1f\x7f-\x9f]/g, '');
}

function renderEvidence(evidence: readonly Evidence[]): string {
  return evidence
    .map((record) => `- [${record.id}] (${record.kind}) ${sanitizeLabel(record.label)} value=${String(record.value)}`)
    .join('\n');
}

/**
 * Red-flag copy is backend prose, but one flag quotes a liked video's title as an `Example: "..."`.
 * A video title is exactly the raw YouTube record this module must never hand over, so quoted
 * examples are stripped before the detail is rendered. Everything else in a detail is an aggregate
 * the evidence already carries.
 */
function renderFlags(flags: readonly RedFlag[]): string {
  return flags.map((flag) => `- ${flag.title}: ${stripQuotedExample(flag.detail)}`).join('\n');
}

/**
 * `flag:meme-diet` quotes a liked video's title as an example. That title is a raw YouTube record, so
 * it must not be shown to the model or shipped in a report — this strips it in both paths.
 */
export function stripQuotedExample(detail: string): string {
  // `flag:meme-diet` quotes a liked video's title: ` Example: "dank memes compilation number seven".`.
  // The whole example is raw YouTube data and is removed, not redacted. A title that itself contains a
  // quote pushes the detail past the opening and closing quote, so the `"..."` bound can no longer be
  // trusted to find where the example ends — drop the whole example segment rather than leave a
  // fractured quote behind.
  if ((detail.match(/"/g) ?? []).length > 2) {
    return detail.replace(/\s*Example:.*/g, '').trim();
  }
  return detail.replace(/\s*Example:\s*"[^"]*"\.?/g, '').trim();
}

function renderWarnings(analysis: AnalysisResult): string {
  return analysis.warnings.map((warning) => `- ${warning.code}: ${warning.message}`).join('\n');
}

function renderSources(sources: readonly DataSourceReport[]): string {
  return sources.map((source) => `- ${source.source}: ${source.status} (${source.itemCount} items)`).join('\n');
}

function renderAnalysis(analysis: AnalysisResult): string[] {
  const blocks = [
    'WHAT WAS COLLECTED (backend-computed; authoritative):',
    renderCounts(analysis),
    '',
    'EVIDENCE (cite these ids exactly as written):',
    renderEvidence(analysis.evidence),
  ];
  if (analysis.redFlags.length > 0) {
    blocks.push(
      '',
      'HABITS THE BACKEND ALREADY FLAGGED (you may riff on these; you may not add to or contradict them):',
      renderFlags(analysis.redFlags),
    );
  }
  if (analysis.sources.length > 0) {
    blocks.push('', 'WHERE THE DATA CAME FROM:', renderSources(analysis.sources));
  }
  if (analysis.warnings.length > 0) {
    blocks.push(
      '',
      'CAVEATS YOU MUST NOT OVERSTATE PAST (some data was missing or limited):',
      renderWarnings(analysis),
    );
  }
  return blocks;
}

export function buildRoastPrompt(analysis: AnalysisResult): string {
  return [RULES, '', ...renderAnalysis(analysis), '', 'OUTPUT:', OUTPUT_CONTRACT].join('\n');
}

/** How much of the rejected answer is echoed back. Enough to be correctable, not enough to be huge. */
export const MAX_REPAIR_ECHO = 1800;

export function buildRepairPrompt(analysis: AnalysisResult, previous: string, error: string): string {
  const echoed = previous.length > MAX_REPAIR_ECHO ? previous.slice(0, MAX_REPAIR_ECHO) : previous;
  return [
    RULES,
    '',
    'Your previous answer was rejected by the validator.',
    `Reason: ${error}`,
    'Previous answer, for reference only. Do not repeat whatever broke the rules above:',
    echoed,
    '',
    ...renderAnalysis(analysis),
    '',
    'OUTPUT:',
    OUTPUT_CONTRACT,
  ].join('\n');
}
