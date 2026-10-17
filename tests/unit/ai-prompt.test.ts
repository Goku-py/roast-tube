/**
 * The prompt is the model's entire world: if a fact is not in it, the model cannot know it, and if a
 * raw YouTube record is in it, the model can leak it. These tests pin both halves.
 */

import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/lib/analysis/index';
import {
  BANNED_PHRASES,
  MAX_REPAIR_ECHO,
  allowedNumbers,
  assertNoBannedPhrases,
  buildRepairPrompt,
  buildRoastPrompt,
  findBannedPhrases,
  findModelViolations,
  findUnsupportedNumbers,
} from '../../src/lib/ai/prompt';
import { FIXTURES, FIXTURES_BY_NAME } from '../fixtures/synthetic';
import { ADVERSARIAL_CASES } from '../fixtures/adversarial';
import { renderTemplateRoast } from '../../src/lib/ai/template';

const richAnalysis = analyze({
  activity: FIXTURES_BY_NAME.productivityProcrastinator.activity,
  timeZone: FIXTURES_BY_NAME.productivityProcrastinator.timeZone,
});
const richPrompt = buildRoastPrompt(richAnalysis);

const ALL_ANALYSES = [
  ...FIXTURES.map((fixture) => analyze({ activity: fixture.activity, timeZone: fixture.timeZone })),
  ...ADVERSARIAL_CASES.map((testCase) => analyze(testCase.input)),
];

describe('the prompt carries the backend analysis', () => {
  it('lists every evidence record with its id', () => {
    for (const record of richAnalysis.evidence) {
      expect(richPrompt, `evidence ${record.id}`).toContain(`[${record.id}]`);
    }
  });

  it('states the backend score and archetype as already decided', () => {
    expect(richPrompt).toContain(`Brain-rot score (backend, out of 100): ${richAnalysis.score.score}`);
    expect(richPrompt).toContain(richAnalysis.archetype.label);
    expect(richPrompt).toContain(richAnalysis.archetype.id);
    expect(richPrompt).toContain('computed by the backend');
  });

  it('passes on the backend red flags without inviting new ones', () => {
    expect(richAnalysis.redFlags.length).toBeGreaterThan(0);
    expect(richPrompt).toContain(richAnalysis.redFlags[0]?.title ?? '');
    expect(richPrompt).toContain('you may not add to or contradict them');
  });

  it('names the collections it was given rather than any viewing history', () => {
    expect(richPrompt).toContain('Liked videos: 24');
    expect(richPrompt).toContain('Subscribed channels: 18');
    expect(richPrompt).toContain('Saved playlists: 3');
  });

  it('carries the caveats so the model does not overstate the data', () => {
    for (const warning of richAnalysis.warnings) {
      expect(richPrompt).toContain(warning.code);
    }
  });

  it('states the JSON output contract', () => {
    expect(richPrompt).toContain('"headline"');
    expect(richPrompt).toContain('"archetypeLine"');
    expect(richPrompt).toContain('"roastLines"');
    expect(richPrompt).toContain('"habitNotes"');
    expect(richPrompt).toContain('at least one id');
  });
});

describe('the prompt leaks no raw YouTube records', () => {
  it('contains no liked-video title from the fixture', () => {
    for (const like of FIXTURES_BY_NAME.productivityProcrastinator.activity.likedVideos) {
      expect(richPrompt, `video title ${like.title}`).not.toContain(like.title);
    }
  });

  it('contains no liked-video id', () => {
    for (const like of FIXTURES_BY_NAME.productivityProcrastinator.activity.likedVideos) {
      expect(richPrompt, `video id ${like.videoId}`).not.toContain(like.videoId);
    }
  });

  it('contains no playlist name or id', () => {
    // This used to iterate `playlist.itemTitles`, which every fixture left empty — so the loop body never
    // ran and the test asserted nothing. `RawPlaylist` no longer carries item titles at all, so the
    // remaining raw playlist values are its own name and id.
    for (const playlist of FIXTURES_BY_NAME.productivityProcrastinator.activity.playlists) {
      for (const value of [playlist.title, playlist.playlistId]) {
        expect(richPrompt, `playlist ${value}`).not.toContain(value);
      }
    }
  });

  it('still carries the evidence-derived channel name, which is the one raw-ish value evidence exposes', () => {
    const topChannel = richAnalysis.signalSet.concentration.topChannel;
    expect(topChannel?.channelTitle).toBeDefined();
    expect(richPrompt).toContain(topChannel?.channelTitle ?? 'no-channel');
  });
});

describe('the content contract applies to the prompt itself', () => {
  it('uses the analysis layer lexicon rather than a second copy', () => {
    expect(BANNED_PHRASES).toContain('watch history');
    expect(BANNED_PHRASES.length).toBeGreaterThan(10);
  });

  it('contains no banned phrase for any fixture or adversarial input', () => {
    for (const [index, analysis] of ALL_ANALYSES.entries()) {
      expect(() => assertNoBannedPhrases(buildRoastPrompt(analysis), `prompt ${index}`)).not.toThrow();
    }
  });

  it('never uses the word for viewing history it is forbidding', () => {
    expect(findBannedPhrases(richPrompt)).toEqual([]);
  });

  it('catches a phrase that asserts watching', () => {
    expect(findBannedPhrases('you watched this three times')).toEqual(
      expect.arrayContaining(['watched']),
    );
  });

  it('catches clinical framing and remarks about who someone is', () => {
    expect(findBannedPhrases('this is basically a diagnosis')).toContain('diagnos');
    expect(findBannedPhrases('a joke about their religion')).toContain('religion');
  });

  it('does not mistake ordinary words for protected ones', () => {
    expect(findBannedPhrases('an average library with nobody watching')).toEqual(['watching']);
    expect(findBannedPhrases('the rest of the shelf is unremarkable')).toEqual([]);
  });
});

describe('number checking', () => {
  const allowed = allowedNumbers(richAnalysis);

  it('allows numbers that are already in the evidence', () => {
    expect(findUnsupportedNumbers('You liked 24 videos.', allowed)).toEqual([]);
    expect(findUnsupportedNumbers(`The score is ${richAnalysis.score.score}.`, allowed)).toEqual([]);
  });

  it('rejects an invented three-digit number', () => {
    expect(findUnsupportedNumbers('Your 999 saved videos tell a story.', allowed)).toEqual(['999']);
  });

  it('rejects an invented number with thousands separators', () => {
    expect(findUnsupportedNumbers('You kept 12,345 tutorials.', allowed)).toEqual(['12,345']);
  });

  it('ignores short numbers, which are ordinary speech', () => {
    expect(findUnsupportedNumbers('likes landing at 2 AM, top 5 material', allowed)).toEqual([]);
  });

  it('matches a grouped number against the same ungrouped value in the evidence', () => {
    const big = [...allowed].find((value) => /^\d{4,}$/.test(value));
    expect(big, 'this fixture should expose a number of four or more digits').toBeDefined();
    const grouped = Number(big).toLocaleString('en-US');
    expect(grouped).toContain(',');
    expect(findUnsupportedNumbers(`all ${grouped} of them`, allowed)).toEqual([]);
  });
});

describe('the repair prompt', () => {
  it('states the reason and repeats the evidence', () => {
    const repair = buildRepairPrompt(richAnalysis, '{"headline":"broken"}', 'the response did not match the roast schema');
    expect(repair).toContain('did not match the roast schema');
    expect(repair).toContain('[counts]');
    expect(repair).toContain(richAnalysis.archetype.label);
  });

  it('echoes the rejected answer so the model can correct itself', () => {
    const repair = buildRepairPrompt(richAnalysis, 'MY PREVIOUS ATTEMPT', 'rejected');
    expect(repair).toContain('MY PREVIOUS ATTEMPT');
  });

  it('bounds how much of a huge answer it echoes back', () => {
    const tail = '<<<TAIL-MARKER>>>';
    const repair = buildRepairPrompt(richAnalysis, `<<<HEAD-MARKER>>>${'x'.repeat(10_000)}${tail}`, 'rejected');
    expect(repair).toContain('<<<HEAD-MARKER>>>');
    expect(repair).not.toContain(tail);
    expect(MAX_REPAIR_ECHO).toBeLessThan(5_000);
  });

  it('still forbids every banned phrase', () => {
    const repair = buildRepairPrompt(richAnalysis, 'previous', 'reason');
    expect(() => assertNoBannedPhrases(repair, 'repair prompt')).not.toThrow();
  });
});

/**
 * The meme-diet red flag quotes a liked video's title as an example. No shipped fixture trips that
 * flag, so the leak this block guards against was invisible to every other assertion in this file.
 */
describe('raw YouTube records never reach the prompt', () => {
  const MEME_TITLE = 'dank memes compilation number seven';

  const memeHeavy = analyze({
    activity: {
      channel: null,
      likedVideos: [
        ...Array.from({ length: 5 }, (_, index) => ({
          videoId: `meme-${index}`,
          title: index === 0 ? MEME_TITLE : `${MEME_TITLE} part ${index}`,
          channelId: 'c-meme',
          channelTitle: 'Clip Account',
          categoryId: '24',
          videoPublishedAt: '2025-01-01T00:00:00.000Z',
          likedAt: '2025-01-02T00:00:00.000Z',
          durationSeconds: 600,
          viewCount: 20_000,
          likeCount: 10,
        })),
        ...Array.from({ length: 5 }, (_, index) => ({
          videoId: `plain-${index}`,
          title: `a lecture recording number ${index}`,
          channelId: 'c-plain',
          channelTitle: 'Lecture Archive',
          categoryId: '27',
          videoPublishedAt: '2025-01-01T00:00:00.000Z',
          likedAt: '2025-01-02T00:00:00.000Z',
          durationSeconds: 600,
          viewCount: 20_000,
          likeCount: 10,
        })),
      ],
      subscriptions: [],
      playlists: [],
      categoryNames: { '24': 'Entertainment', '27': 'Education' },
      fetchedAt: '2025-08-01T00:00:00.000Z',
      sources: [],
    },
    timeZone: 'UTC',
  });

  it('does trip the meme flag, so the guard below is not vacuous', () => {
    const flag = memeHeavy.redFlags.find((entry) => entry.id === 'flag:meme-diet');
    // If the flag ever stops firing here, this test fails rather than the leak test passing for free.
    expect(flag).toBeDefined();
    expect(flag?.detail).toContain(MEME_TITLE);
  });

  it('strips the quoted video title out of the prompt', () => {
    expect(buildRoastPrompt(memeHeavy)).not.toContain(MEME_TITLE);
    expect(buildRoastPrompt(memeHeavy)).not.toContain('meme-0');
  });

  it('strips it out of the repair prompt too', () => {
    expect(buildRepairPrompt(memeHeavy, 'previous answer', 'reason')).not.toContain(MEME_TITLE);
  });

  it('still passes the flag itself on, minus the example', () => {
    const prompt = buildRoastPrompt(memeHeavy);
    expect(prompt).toContain('The timeline is mostly memes');
    expect(prompt).toContain('carry titles that read like memes');
    expect(prompt).not.toContain('Example:');
  });

  it('keeps it out of the deterministic report as well', () => {
    // The template path used to quote the flag detail verbatim, so the no-key deployment — the
    // default one — shipped a raw liked-video title in the report while the prompt path did not.
    const report = renderTemplateRoast(memeHeavy);
    const lines = [
      report.headline.text,
      report.archetypeLine.text,
      ...report.roastLines.map((line) => line.text),
      ...report.habitNotes.map((line) => line.text),
    ];
    expect(lines.some((line) => line.includes('The timeline is mostly memes'))).toBe(true);
    for (const line of lines) expect(line).not.toContain(MEME_TITLE);
  });
});

describe('the content contract covers the verbs a viewing claim actually uses', () => {
  it('catches the viewing verbs the analysis lexicon omits', () => {
    // These live in MODEL_ONLY_VIEWING_TERMS, not the shared list: the backend's own `flag:obscurity`
    // copy says a video is one "almost nobody has seen", which is about other viewers.
    expect(findModelViolations('You have clearly seen every one of these twice.')).toContain('seen');
    expect(findModelViolations('The shelf saw a lot of action.')).toContain('saw');
    expect(findModelViolations('Nothing you viewed ever left the list.')).toContain('viewed');
  });

  it('leaves the shared list clean of verbs the backend copy legitimately uses', () => {
    const obscureFlag = FIXTURES_BY_NAME.productivityProcrastinator;
    expect(findBannedPhrases('videos almost nobody has seen')).toEqual([]);
    expect(findBannedPhrases(buildRoastPrompt(analyze({ activity: obscureFlag.activity, timeZone: obscureFlag.timeZone })))).toEqual([]);
  });
  it('reads a hyphenated phrase as the phrase the list names', () => {
    expect(findBannedPhrases('Your watch-history says otherwise.')).toContain('watch history');
  });

  it('still lets ordinary prose through', () => {
    expect(findBannedPhrases('The shelf is full and the shelf is honest.')).toEqual([]);
  });
});

describe('numbers the model states', () => {
  const allowed = allowedNumbers(richAnalysis);

  it('accepts the score scale the prompt itself prints', () => {
    expect(allowed.has('100')).toBe(true);
    expect(findUnsupportedNumbers(`a brain-rot score of ${richAnalysis.score.score} out of 100`, allowed)).toEqual([]);
  });

  it('accepts a source item count the prompt itself prints', () => {
    const source = richAnalysis.sources[0];
    if (source === undefined) throw new Error('fixture has no sources to check');
    expect(findUnsupportedNumbers(`the export held ${source.itemCount} items`, allowed)).toEqual([]);
  });

  it('rejects a fabricated percentage even when the digits are only two long', () => {
    expect(findUnsupportedNumbers('97% of your liked videos are tutorials', allowed)).toEqual(['97']);
  });

  it('accepts a percentage the evidence really does state', () => {
    const stated = richAnalysis.evidence
      .flatMap((record) => [...`${record.label}`.matchAll(/(\d[\d,]*)\s*%/g)])
      .map((match) => match[1] ?? '')
      .find((digits) => digits.length > 0);
    if (stated === undefined) throw new Error('fixture states no percentage to check');
    expect(findUnsupportedNumbers(`${stated}% of the collection`, allowed)).toEqual([]);
  });

  it('rejects a score that contradicts the one the backend computed', () => {
    const wrong = Array.from({ length: 90 }, (_, index) => index + 10).find(
      (candidate) => !allowed.has(String(candidate)),
    );
    expect(wrong).toBeDefined();
    expect(findUnsupportedNumbers(`a brain-rot score of ${wrong} out of 100`, allowed)).toContain(
      String(wrong),
    );
  });
});
