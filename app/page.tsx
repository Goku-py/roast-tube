import Link from 'next/link';
import { DemoAction } from '@/components/demo-action';
import { DEFAULT_DEMO_KEY, DEMO_FIXTURES } from '@/lib/report/demo';

/**
 * The landing page: the cover and running order of a satirical culture magazine whose regular
 * subject is your YouTube account.
 *
 * A server component: it hands the client only the demo *labels*, never a fixture, and the report
 * itself is only ever built behind the API route or the report page.
 *
 * The scroll story is five deliberately different movements — a cover, a ruled shelf index, a
 * verdict scale, a press-matter band and the decision screen — so no two sections share a
 * composition. Sample values are labelled illustrative wherever they appear.
 */

const STEPS = [
  {
    index: '01',
    title: 'Your collections, counted',
    body: 'Liked videos, saved playlists, subscriptions and the video metadata behind them. Counts and shares, computed by our own code.',
  },
  {
    index: '02',
    title: 'Signals, not guesses',
    body: 'Category mix, title vocabulary, the hours you like things, short-form share, subscription velocity, how far back the shelf goes.',
  },
  {
    index: '03',
    title: 'A score and a label',
    body: 'Weighted components produce a brain-rot score from 0 to 100 and pick one archetype. Deterministic: the same library always produces the same verdict.',
  },
  {
    index: '04',
    title: 'Then somebody writes it up',
    body: 'A language model drafts the prose from the evidence list — or a deterministic writer does it, when no model is configured. Every line cites its evidence id.',
  },
];

const PROMISES = [
  'Every factual line and red flag cites an evidence id that was computed from your library. Citations that do not exist are rejected and the line is dropped.',
  'YouTube does not expose viewing history or time spent. RoastTube never claims what you watched, finished, or how long anything took — only what you collected.',
  'No clinical framing, no jokes about who you are. The target is always the shelf.',
  'The score and the archetype are computed on the server. The writing engine cannot change them, and the app runs fine with no API key at all.',
];

/** The six signals the analysis layer actually computes — the real categories, not marketing. */
const SIGNALS = [
  { label: 'Category mix', note: 'What you like against what you follow, per YouTube category.' },
  { label: 'Title vocabulary', note: 'The words that recur in the titles you saved.' },
  { label: 'The hours', note: 'When your likes land — including the late-night pattern.' },
  { label: 'Short-form share', note: 'How much of the shelf runs under four minutes.' },
  { label: 'Subscription velocity', note: 'Channels joined per month, and whether it is accelerating.' },
  { label: 'Recency', note: 'How far back the shelf goes before it stops.' },
];

/**
 * The specimen. Deliberately not a real report and not the fixture the demo opens with: it is
 * invented, labelled as invented, and never dressed up as a measurement of the visitor.
 */
const SPECIMEN = {
  band: 'Severe',
  score: 68,
  archetype: 'The Hype Cycle Hostage',
  line: 'The playlist says “Learn Guitar”. The likes say “Guitar Shop Reviews”. The gap is the story.',
};

/** The running order of a real report — the same sections the report page prints. */
const CONTENTS = [
  '01 · Verdict and score',
  '02 · The roast, cited line by line',
  '03 · Evidence, sources and limits',
];

/** One exhibit row for the evidence spread — labelled illustrative, so it cannot read as real. */
const EXHIBIT = {
  id: '[sample:category]',
  label: 'Gaming',
  detail: '9 of 24 liked videos · 38% of the shelf',
};

export default function HomePage(): React.ReactElement {
  const demos = DEMO_FIXTURES.map((fixture) => ({
    key: fixture.key,
    label: fixture.label,
    blurb: fixture.blurb,
  }));

  return (
    <div className="min-h-screen">
      {/* Masthead. Static, not sticky: this is a publication, not a toolbar. */}
      <header className="border-b-2 border-ink">
        <div className="mx-auto flex max-w-[80rem] flex-wrap items-end justify-between gap-x-8 gap-y-3 px-5 pb-3 pt-5 sm:px-8">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <Link href="/" className="font-cover text-3xl uppercase leading-none tracking-tight sm:text-[2.6rem]">
              Roast<span className="text-vermilion">Tube</span>
            </Link>
            <span className="eyebrow">Issue № 001 · synthetic edition</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-7 gap-y-2">
            <span className="eyebrow text-brass">Synthetic data only</span>
            <nav className="flex gap-5">
              <a href="#shelf" className="eyebrow transition-colors hover:text-vermilion">
                The shelf
              </a>
              <a href="#verdict" className="eyebrow transition-colors hover:text-vermilion">
                The verdict
              </a>
              <a href="#decision" className="eyebrow transition-colors hover:text-vermilion">
                The decision
              </a>
            </nav>
            <a href="#decision" className="btn btn-ghost px-4 py-2 text-meta">
              Get roasted
            </a>
          </div>
        </div>
      </header>

      <main id="main">
        <div className="mx-auto max-w-[80rem] px-5 sm:px-8">
          {/* 01 · The cover. Headline left, specimen collage right. */}
          <section className="grid items-start gap-x-14 gap-y-12 border-b border-rule pb-14 pt-9 lg:grid-cols-[1.42fr_1fr] lg:pb-20 lg:pt-14">
            <div className="story-rise">
              <p className="eyebrow">An unsolicited review of your viewing personality</p>

              <h1 className="mt-5 font-cover text-hero uppercase">
                <span className="block">Your YouTube</span>
                <span className="block">taste is under</span>
                <span className="block">investigation.</span>
                <span className="mt-5 block font-display text-headline normal-case italic tracking-normal text-vermilion">
                  And it is all on file.
                </span>
              </h1>

              <p className="mt-7 max-w-xl text-lede text-ink-2">
                RoastTube counts what you liked, saved and subscribed to — never what you watched —
                and hands down a verdict you can check line by line.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a href="#decision" className="btn btn-primary">
                  Roast my YouTube
                </a>
                <Link href={`/report/${DEFAULT_DEMO_KEY}`} className="btn btn-ghost">
                  Open a sample report
                </Link>
              </div>

              <p className="mt-6 max-w-xl border-t border-rule pt-4 text-meta text-muted">
                This build connects to nothing. Every library here is invented, so the machinery can
                be judged before anyone is asked to hand over a Google account.
              </p>
            </div>

            {/* The specimen, set as a collage: a halftone sheet behind, a paper fragment above, the
                publication's stamp pressed over the corner. */}
            <aside className="relative story-drift lg:mt-3">
              <div
                className="halftone tilt-r absolute -right-4 -top-5 h-32 w-52 sm:h-40 sm:w-64"
                aria-hidden="true"
              />

              {/* The stamp is anchored to the specimen, not the column, so it stays pressed on the
                  fragment's corner however tall the column grows. */}
              <div className="relative">
                <div className="fragment tilt-l relative px-5 py-5 sm:px-7 sm:py-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <p className="eyebrow">Specimen</p>
                    <p className="eyebrow text-vermilion-ink">Not your data</p>
                  </div>

                  <p className="mt-7 font-display text-title">{SPECIMEN.archetype}</p>

                  <p className="prose-roast mt-4">{SPECIMEN.line}</p>

                  <div className="mt-7 flex items-end justify-between gap-4 border-t border-rule pt-4">
                    <div>
                      <p className="eyebrow">Brain-rot</p>
                      <p className="score-in mt-1 font-cover text-5xl leading-none text-ink sm:text-6xl">
                        {SPECIMEN.score}
                      </p>
                    </div>
                    <p className="eyebrow text-vermilion-ink">{SPECIMEN.band}</p>
                  </div>

                  <p className="mt-6 text-meta text-muted">
                    Sample numbers, not yours. One gets filed for real at the decision.
                  </p>
                </div>
                <p className="stamp absolute -bottom-6 -left-3 sm:-left-6">Exhibit A</p>
              </div>

              {/* A second paper layer: what a real report contains, so the cover column keeps a
                  composition instead of trailing off into empty paper on wide screens. */}
              <div className="fragment tilt-r mt-16 hidden px-5 py-4 lg:block">
                <p className="eyebrow">Inside every report</p>
                <ul className="mt-3">
                  {CONTENTS.map((item) => (
                    <li
                      key={item}
                      className="border-t border-rule py-2 text-meta text-ink-2 first:border-t-0"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          </section>

          {/* 02 · The shelf: what the machine actually counts. Statement left, ruled index right. */}
          <section id="shelf" className="scroll-mt-4 grid gap-x-14 gap-y-8 border-b border-rule py-14 sm:py-16 lg:grid-cols-[1fr_1.25fr]">
            <div className="story-rise">
              <p className="eyebrow">Section 02 · the shelf</p>
              <h2 className="mt-4 max-w-md font-cover text-headline uppercase">
                The shelf is the testimony.
              </h2>
              <p className="pull mt-6 max-w-md text-ink-2">
                Not a diary, not a chat log — the paper trail of everything you chose to keep.
              </p>
              <p className="mt-6 max-w-md text-meta text-muted">
                Six signals are computed from that paper trail. None of them is a guess about you,
                and none of them can see anything you merely watched.
              </p>
            </div>

            <ul className="story-rise">
              {SIGNALS.map((signal, index) => (
                <li
                  key={signal.label}
                  className="grid grid-cols-[2.5rem_1fr] items-baseline gap-x-4 border-t border-rule py-4 first:border-t-0 lg:grid-cols-[3rem_11rem_1fr]"
                >
                  <span className="num pt-0.5 text-sm text-vermilion-ink">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="font-cover text-title uppercase leading-none">{signal.label}</span>
                  <span className="col-span-2 mt-1.5 max-w-prose text-meta text-ink-2 lg:col-span-1 lg:mt-0">
                    {signal.note}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* 03 · The verdict: the scale the score is read against. */}
          <section id="verdict" className="scroll-mt-4 grid items-center gap-x-14 gap-y-8 border-b border-rule py-14 sm:py-16 lg:grid-cols-[1.25fr_1fr]">
            {/* The verdict reads as type first and scale second: an oversized figure the stamp is
                pressed against, then the ruled band scale it sits in. */}
            <div className="story-rise order-2 lg:order-1">
              <div className="flex flex-wrap items-end gap-x-9 gap-y-4">
                <p className="score-in font-cover text-cover leading-[0.8] tabular-nums">
                  {SPECIMEN.score}
                </p>
                <p className="stamp mb-3 sm:mb-6">{SPECIMEN.band}</p>
              </div>

              <div className="mt-9 grid grid-cols-3 gap-x-4">
                <p className="eyebrow border-t-2 border-ink pt-2">0–33 · Mild</p>
                <p className="eyebrow border-t-2 border-ink pt-2">34–66 · Notable</p>
                <p className="eyebrow border-t-2 border-vermilion pt-2 text-vermilion-ink">
                  67–100 · Severe
                </p>
              </div>
              <div className="relative mt-3 h-2.5 w-full bg-paper-2">
                <div className="meter-fill h-full bg-vermilion" style={{ width: '68%' }} />
              </div>
              <p className="mt-4 max-w-lg text-meta text-muted">
                Illustrative: the specimen above lands at 68, in the severe band. A real report fills
                the same scale with your numbers.
              </p>
            </div>

            <div className="story-rise order-1 lg:order-2">
              <p className="eyebrow">Section 03 · the verdict</p>
              <h2 className="mt-4 font-cover text-headline uppercase">A verdict, not a vibe.</h2>
              <p className="mt-6 max-w-md text-meta leading-relaxed text-ink-2">
                Weighted components produce a brain-rot score from 0 to 100, and the signals pick one
                archetype. It is deterministic — the same library always produces the same verdict —
                and computed on the server, where the writing engine can argue with it but never
                change it.
              </p>
            </div>
          </section>

          {/* Press matter: the four passes, as a quiet ruled band rather than another feature block. */}
          <section className="border-b border-rule py-10 sm:py-12">
            <p className="eyebrow">Methodology · four passes</p>
            <ol className="mt-6 grid gap-x-14 lg:grid-cols-2">
              {STEPS.map((step) => (
                <li
                  key={step.index}
                  className="grid grid-cols-[2.75rem_1fr] gap-x-4 border-t border-rule py-4 sm:grid-cols-[4rem_1fr]"
                >
                  <span className="num pt-1 text-sm text-vermilion-ink">{step.index}</span>
                  <div>
                    <h3 className="font-cover text-title uppercase">{step.title}</h3>
                    <p className="mt-1.5 max-w-prose text-meta text-ink-2">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {/* 04 · The evidence: how a claim earns its place. */}
          <section id="evidence" className="scroll-mt-4 border-b border-rule py-14 sm:py-16">
            <div className="grid gap-x-14 gap-y-10 lg:grid-cols-[1fr_1.12fr] lg:items-start">
              <div className="story-rise">
                <p className="eyebrow">Section 04 · the evidence</p>
                <h2 className="mt-4 max-w-2xl font-cover text-headline uppercase">
                  Grounded, or withdrawn.
                </h2>
                <p className="mt-6 max-w-2xl text-meta leading-relaxed text-ink-2">
                  Every line of the roast has to point at a computed record. If the writing invents a
                  number that no record supports, the line is dropped before the report is shown — the
                  joke is never worth more than the citation.
                </p>
                <p className="mt-5 max-w-2xl text-meta leading-relaxed text-muted">
                  The appendix prints the whole inventory: each record, what computed it, and which
                  lines quote it.
                </p>
              </div>

              {/* The exhibit is a cutout resting on a backing sheet, so the spread carries weight on
                  wide screens instead of trailing off into empty paper. */}
              <div className="story-rise relative">
                <div
                  className="halftone tilt-r absolute -right-3 -top-6 h-28 w-44 sm:-right-5 sm:h-36 sm:w-56"
                  aria-hidden="true"
                />
                <div className="fragment tilt-r relative px-5 py-6 sm:px-7 sm:py-7">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <p className="eyebrow">Illustrative exhibit</p>
                    <p className="eyebrow text-muted">One of many</p>
                  </div>
                  <p className="mt-6 flex flex-wrap items-baseline gap-x-4">
                    <span className="num shrink-0 text-[0.6875rem] text-vermilion-ink">
                      {EXHIBIT.id}
                    </span>
                    <span className="font-cover text-title uppercase leading-none">
                      {EXHIBIT.label}
                    </span>
                  </p>
                  <p className="num mt-3 text-meta text-ink-2">{EXHIBIT.detail}</p>
                  <p className="mt-6 border-t border-rule pt-4 text-meta text-muted">
                    In a real report this row is one of many, each computed from the shelf and quoted
                    by whatever prose claims it.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* 05 · The decision: the choice screen. Two doors, one stamp. */}
          <section id="decision" className="scroll-mt-4 border-b-2 border-ink py-14 sm:py-16">
            <div className="story-rise flex flex-wrap items-baseline justify-between gap-x-10 gap-y-3">
              <h2 className="font-cover text-headline uppercase">Make your move.</h2>
              <p className="eyebrow">The decision · one of two doors</p>
            </div>

            <div className="mt-9 grid gap-x-14 gap-y-8 lg:grid-cols-2">
              {/* Door 01 — honest about its absence: a marked, non-interactive state, never a dead
                  button pretending to open OAuth. */}
              <div className="border-t-2 border-ink pt-5">
                <p className="eyebrow">Door 01</p>
                <p className="mt-3 font-cover text-title uppercase leading-none text-muted">
                  Connect YouTube
                  <span className="ml-3 align-middle text-2xl" aria-hidden="true">
                    →
                  </span>
                </p>
                <p className="stamp stamp-sm stamp-muted mt-5">Not installed</p>
                <p className="mt-5 max-w-prose text-meta leading-relaxed text-ink-2">
                  This door opens when the Google Cloud project behind it clears review. Nothing in
                  this build talks to Google yet, and no button here pretends otherwise. When it
                  ships, it reads only what you collected — likes, saves, subscriptions — with your
                  approval.
                </p>
              </div>

              {/* Door 02 — the working route, straight into the line-up below. */}
              <div className="border-t-2 border-vermilion pt-5">
                <p className="eyebrow">Door 02</p>
                <a
                  href="#demo"
                  className="mt-3 inline-flex items-baseline gap-3 font-cover text-title uppercase leading-none transition-colors hover:text-vermilion"
                >
                  Try a synthetic demo
                  <span aria-hidden="true">↓</span>
                </a>
                <p className="mt-5 max-w-prose text-meta leading-relaxed text-ink-2">
                  No Google account, no waiting. Pick a fabricated library and the same machinery
                  that would read a real shelf files its verdict below.
                </p>
              </div>
            </div>

            <div id="demo" className="mt-12 scroll-mt-4">
              <DemoAction demos={demos} defaultKey={DEFAULT_DEMO_KEY} />
            </div>
          </section>
        </div>
      </main>

      <footer className="border-t-2 border-ink">
        <div className="mx-auto max-w-[80rem] px-5 py-9 sm:px-8">
          <div className="grid gap-x-14 gap-y-4 lg:grid-cols-2">
            {PROMISES.map((promise) => (
              <p key={promise} className="max-w-2xl border-l border-rule pl-4 text-meta text-ink-2">
                {promise}
              </p>
            ))}
          </div>
          <p className="eyebrow mt-10">RoastTube · printed for the web · no issue, no refunds</p>
          <p className="mt-4 max-w-3xl text-meta text-muted">
            No YouTube account is connected, and no data leaves this machine except the evidence
            summary sent to the writing model when a key is configured.
          </p>
        </div>
      </footer>
    </div>
  );
}
