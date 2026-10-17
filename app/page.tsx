import { cookies } from 'next/headers';
import Link from 'next/link';
import { DemoAction } from '@/components/demo-action';
import { readAuthConfig } from '@/lib/auth/config';
import { SESSION_COOKIE_NAME, isSessionExpired, openSession } from '@/lib/auth/session';
import { DEFAULT_DEMO_KEY, DEMO_FIXTURES } from '@/lib/report/demo';

/**
 * The landing page.
 *
 * A product page rather than a broadsheet: white cards on a light canvas, one accent, and the
 * sample-library picker as the primary action. The claims are the product, so every one of them
 * still says what RoastTube does and does not know — the sample numbers are labelled invented, the
 * unbuilt door is labelled unbuilt, and nothing pretends to have read a real account.
 */

const NAV = [
  { href: '#shelf', label: 'The shelf' },
  { href: '#verdict', label: 'The verdict' },
  { href: '#decision', label: 'The decision' },
] as const;

const TRUST = [
  {
    title: 'Every line cites its working',
    body: 'Each factual claim and red flag carries an evidence id computed from your own library. A citation that does not exist is rejected rather than printed.',
  },
  {
    title: 'It never claims what it cannot see',
    body: 'YouTube does not expose viewing history or time spent. RoastTube only ever talks about what you collected — never what you watched or finished.',
  },
  {
    title: 'The score is not the writer’s opinion',
    body: 'The score and the archetype are computed on the server before anything is written, and the writing engine cannot change them. The app runs with no API key at all.',
  },
] as const;

const SIGNALS = [
  { name: 'Category mix', note: 'How lopsided the shelf is across topics.' },
  { name: 'Title vocabulary', note: 'The words your saved titles actually repeat.' },
  { name: 'The hours', note: 'Durations of the videos you kept, totalled and ranked.' },
  { name: 'Short-form share', note: 'How much of the library is under a minute.' },
  { name: 'Subscription velocity', note: 'Channels picked up in bursts rather than gradually.' },
  { name: 'Recency', note: 'How much of the shelf arrived in the last year.' },
] as const;

const STEPS = [
  { n: '01', title: 'Your collections, counted', body: 'Likes, saved videos, playlists and subscriptions are read once and counted.' },
  { n: '02', title: 'Signals, not guesses', body: 'Six signals are computed from those counts. Nothing is inferred from a vibe.' },
  { n: '03', title: 'A score and a label', body: 'The signals are reduced to a score from 0 to 100 and one archetype.' },
  { n: '04', title: 'Then somebody writes it up', body: 'The writing cites the computed evidence. It cannot invent a number or move the score.' },
] as const;

const CONTENTS = [
  { n: '01', title: 'Verdict and score', body: 'The number, the band it falls in, and the archetype you were assigned.' },
  { n: '02', title: 'The roast, cited line by line', body: 'Prose with an evidence id attached to every assertion it makes.' },
  { n: '03', title: 'Evidence, sources and limits', body: 'The raw evidence, where each item came from, and what the report cannot say.' },
] as const;

const FAQ = [
  {
    q: 'Is this reading my real YouTube account?',
    a: 'No. This build connects to nothing. Every library you can pick is invented in advance, carries a synthetic label, and the report says so on its face. Nothing in this page talks to Google.',
  },
  {
    q: 'Then what is the score actually made of?',
    a: 'Counts of what you collected: liked videos, saved videos, playlists and subscriptions. That is the whole input. YouTube publishes no viewing history or watch time, so no part of the score pretends to know those.',
  },
  {
    q: 'Why does the roast cite things?',
    a: 'Because a roast that invents a number is just a liar with a thesaurus. Every factual line points at evidence that was computed from the library first. If the evidence is not there, the line is not written.',
  },
  {
    q: 'What happens when the real door opens?',
    a: 'The Connect door below stays shut until the Google Cloud project behind it clears review. It is marked "not installed" rather than dressed up as a button that does something, because it does nothing yet.',
  },
] as const;

const PROMISES = [
  'No clinical framing. The target is always the shelf, never the person.',
  'Citations that do not exist are rejected before anything renders.',
  'Synthetic libraries are labelled as synthetic everywhere they appear.',
] as const;

const SPECIMEN = {
  band: 'Severe',
  score: 68,
  archetype: 'The Hype Cycle Hostage',
  line: 'The playlist says "Learn Guitar". The likes say "Guitar Shop Reviews". The gap is the story.',
};

const EXHIBIT = {
  id: '[sample:category]',
  label: 'Gaming',
  detail: '9 of 24 liked videos · 38% of the shelf',
};

const SCALE = [
  { range: '0–33', band: 'Mild' },
  { range: '34–66', band: 'Notable' },
  { range: '67–100', band: 'Severe' },
] as const;

/** What the callback sends back when a sign-in attempt does not land. */
const AUTH_NOTICES: Record<string, string> = {
  'reconnect-required':
    'Your Google connection expired or was revoked. Connect again to carry on.',
  denied: 'You closed the Google permission screen, so nothing was connected.',
  'temporarily-unavailable':
    'Google could not be reached, so nothing was connected. Try again in a moment.',
};

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function HomePage({ searchParams }: PageProps): Promise<React.ReactElement> {
  const demos = DEMO_FIXTURES.map((fixture) => ({
    key: fixture.key,
    label: fixture.label,
    blurb: fixture.blurb,
  }));

  // The one place the page asks what this deployment can actually do, so the door below can never
  // advertise a connection that is not wired.
  const authConfig = readAuthConfig();
  const sessionCookie = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const session =
    authConfig !== null && sessionCookie !== undefined
      ? openSession(sessionCookie, authConfig.secret)
      : null;
  // A held refresh token outlives the hour-long access token, so the grant is still good even once
  // the access token has expired.
  const connected = session !== null && (session.refreshToken !== null || !isSessionExpired(session));

  const { auth } = await searchParams;
  const authNotice = typeof auth === 'string' ? (AUTH_NOTICES[auth] ?? null) : null;

  return (
    <div className="min-h-screen">
      {/* 01 — The nav. Sticky, so the way into the picker is always on screen. */}
      <header className="sticky top-0 z-50 border-b border-rule bg-white shadow-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2">
            <span aria-hidden="true" className="text-xl">
              🔥
            </span>
            <span className="text-2xl font-bold tracking-tight text-ink">
              Roast<span className="text-vermilion">Tube</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-8 md:flex" aria-label="Sections">
            {NAV.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="text-sm font-medium text-muted transition-colors hover:text-ink"
              >
                {item.label}
              </a>
            ))}
            <a href="#demo" className="btn btn-primary px-5 py-2 text-sm">
              Get roasted
            </a>
          </nav>

          {/* Below md the sections collapse into a native disclosure: no client component, and it
              is keyboard-operable without a line of JavaScript. */}
          <details className="relative md:hidden">
            <summary className="list-none rounded-lg border border-rule px-3 py-2 text-sm font-semibold text-ink">
              Menu
            </summary>
            <nav
              aria-label="Sections"
              className="absolute right-0 top-12 z-50 w-56 rounded-2xl border border-rule bg-white p-3 shadow-lg"
            >
              {NAV.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="block rounded-lg px-3 py-2 text-base font-medium text-muted transition-colors hover:bg-paper-2 hover:text-ink"
                >
                  {item.label}
                </a>
              ))}
              <a
                href="#demo"
                className="mt-1 block rounded-lg bg-ember px-3 py-2 text-base font-semibold text-white"
              >
                Get roasted
              </a>
            </nav>
          </details>
        </div>
      </header>

      {/* A sign-in that did not land says so, rather than bouncing the visitor back silently. */}
      {authNotice !== null && (
        <div role="status" className="border-b border-rule bg-tint">
          <p className="mx-auto max-w-7xl px-5 py-3 text-sm font-medium text-ink sm:px-6 lg:px-8">
            {authNotice}
          </p>
        </div>
      )}

      <main id="main">
        {/* 02 — The hero. The one place with a full colour band. */}
        <section className="gradient-bg text-white">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 py-20 sm:px-6 lg:grid-cols-2 lg:px-8 lg:py-24">
            <div>
              <h1 className="text-hero font-bold leading-tight">
                Your YouTube taste is under investigation. And it is all on file.
              </h1>

              <p className="mt-6 flex flex-wrap items-center gap-3">
                <span className="rounded-full bg-yellow-400 px-4 py-1.5 text-sm font-semibold text-gray-900">
                  Synthetic data only
                </span>
                <span className="text-base text-tint-2">
                  Sample libraries, labelled as sample libraries.
                </span>
              </p>

              <p className="mt-6 max-w-xl text-xl leading-relaxed text-tint-2">
                RoastTube counts what you liked, saved and subscribed to, turns it into one score and
                one archetype, and then writes it up as a case file — every line citing the evidence
                it came from.
              </p>

              <div className="mt-10 flex flex-col gap-4 sm:flex-row">
                <a
                  href="#demo"
                  className="heat-glow inline-flex items-center justify-center rounded-xl bg-white px-10 py-4 text-lg font-semibold text-ember transition-colors hover:bg-gray-100"
                >
                  Roast my YouTube
                </a>
                <Link
                  href={`/report/${DEFAULT_DEMO_KEY}`}
                  className="inline-flex items-center justify-center rounded-xl border-2 border-white px-8 py-4 text-lg font-semibold text-white transition-colors hover:bg-white hover:text-ember"
                >
                  Open a sample report
                </Link>
              </div>

              <p className="mt-6 max-w-xl text-sm text-tint-2">
                This build connects to nothing. Every library here is invented, and the report says so
                on its face.
              </p>
            </div>

            {/* The specimen: a real report's shape, filled with numbers nobody owns. */}
            <div className="fragment-white p-8 sm:p-10">
              <p className="eyebrow">Not your data</p>
              <div className="mt-4 flex items-start justify-between gap-6">
                <div>
                  <p className="text-6xl font-bold leading-none text-ink num">{SPECIMEN.score}</p>
                  <p className="mt-2 text-sm text-muted">out of 100</p>
                </div>
                <span className="stamp">{SPECIMEN.band}</span>
              </div>

              <p className="mt-6 text-xl font-semibold text-ink">{SPECIMEN.archetype}</p>
              <p className="mt-3 prose-roast">{SPECIMEN.line}</p>

              <p className="mt-6 border-t border-rule pt-5 text-sm text-muted">
                Sample numbers, not yours. Nothing on this card was read from an account.
              </p>
            </div>
          </div>
        </section>

        {/* 03 — What the product promises, in three sentences. */}
        <section className="border-b border-rule bg-white">
          <div className="mx-auto grid max-w-7xl gap-8 px-5 py-14 sm:px-6 md:grid-cols-3 lg:px-8">
            {TRUST.map((item) => (
              <div key={item.title}>
                <p className="font-bold text-ink">{item.title}</p>
                <p className="mt-2 text-base leading-relaxed text-muted">{item.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 04 — The shelf: the six signals the score is built from. */}
        <section id="shelf" className="scroll-mt-20 bg-paper-2 py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
            <div className="mb-14 text-center">
              <p className="eyebrow">What gets read</p>
              <h2 className="mt-3 text-headline font-bold text-ink">
                The shelf is the testimony.
              </h2>
              <p className="mx-auto mt-4 max-w-3xl text-xl text-muted">
                Six signals, all of them computed from counts of what you collected. Nothing here is
                inferred from a mood.
              </p>
            </div>

            <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {SIGNALS.map((signal, index) => (
                <li key={signal.name} className="card-hover rounded-2xl bg-white p-8 shadow-lg">
                  <span className="feature-icon num">{String(index + 1).padStart(2, '0')}</span>
                  <h3 className="mt-5 text-xl font-semibold text-ink">{signal.name}</h3>
                  <p className="mt-2 text-base leading-relaxed text-muted">{signal.note}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 05 — The verdict: one score, one band, and the four passes that produced it. */}
        <section id="verdict" className="scroll-mt-20 bg-white py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
            <div className="grid items-start gap-12 lg:grid-cols-2">
              <div>
                <p className="eyebrow">The verdict</p>
                <h2 className="mt-3 text-headline font-bold text-ink">
                  One number, and it is not a compliment.
                </h2>
                <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted">
                  The signals reduce to a single score, the score picks a band, and the band picks an
                  archetype. All of that happens before a sentence is written.
                </p>

                <dl className="mt-8">
                  {SCALE.map((band) => (
                    <div
                      key={band.band}
                      className="flex items-center justify-between gap-6 border-t border-rule py-4"
                    >
                      <dt className="text-lg font-semibold text-ink">{band.band}</dt>
                      <dd className="text-sm text-muted">{band.range}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="rounded-2xl bg-paper-2 p-8 sm:p-10">
                <div className="flex items-baseline gap-3">
                  <p className="text-cover font-bold leading-none text-ink num">{SPECIMEN.score}</p>
                  <span className="stamp">{SPECIMEN.band}</span>
                </div>

                <div className="mt-8 h-3 w-full overflow-hidden rounded-full bg-white">
                  <div className="meter-fill h-3 rounded-full bg-gradient-to-r from-ember to-red-700" style={{ width: `${SPECIMEN.score}%` }} />
                </div>
                <p className="mt-3 text-sm text-muted">
                  The sample sits at {SPECIMEN.score}, which lands in {SPECIMEN.band}.
                </p>

                <div className="mt-8 border-t border-rule pt-6">
                  <p className="eyebrow">Then somebody writes it up</p>
                  <p className="mt-3 text-base leading-relaxed text-muted">
                    The writing engine receives the score, the band and the evidence. It cannot change
                    any of them.
                  </p>
                </div>
              </div>
            </div>

            <ol className="mt-16 grid gap-x-12 gap-y-8 border-t border-rule pt-10 sm:grid-cols-2">
              {STEPS.map((step) => (
                <li key={step.n} className="flex gap-5">
                  <span className="text-sm font-bold text-vermilion-ink num">{step.n}</span>
                  <div>
                    <h3 className="text-lg font-semibold text-ink">{step.title}</h3>
                    <p className="mt-2 text-base leading-relaxed text-muted">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 06 — Evidence, and the shape of the report it produces. */}
        <section id="evidence" className="scroll-mt-20 bg-paper-2 py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
            <div className="grid items-start gap-12 lg:grid-cols-2">
              <div>
                <p className="eyebrow">Grounded, or withdrawn</p>
                <h2 className="mt-3 text-headline font-bold text-ink">
                  A citation that does not exist never renders.
                </h2>
                <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted">
                  The report is assembled from evidence records that were computed from your library
                  first. If a statement cannot point at one, it does not survive to the page.
                </p>

                <div className="mt-8 rounded-2xl bg-white p-6 shadow-lg">
                  <p className="eyebrow">Illustrative evidence record</p>
                  <div className="mt-4 flex flex-wrap items-baseline gap-3">
                    <span className="cite">{EXHIBIT.id}</span>
                    <span className="text-lg font-semibold text-ink">{EXHIBIT.label}</span>
                  </div>
                  <p className="mt-2 text-base text-muted">{EXHIBIT.detail}</p>
                  <p className="mt-4 text-sm text-muted">
                    Shown so the format is familiar. Not a measurement of anyone.
                  </p>
                </div>
              </div>

              <div>
                <div className="space-y-4">
                  {CONTENTS.map((entry) => (
                    <div key={entry.n} className="rounded-2xl bg-white p-6 shadow-lg">
                      <p className="text-sm font-bold text-vermilion-ink num">{entry.n}</p>
                      <h3 className="mt-2 text-xl font-semibold text-ink">{entry.title}</h3>
                      <p className="mt-2 text-base leading-relaxed text-muted">{entry.body}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 07 — The two doors. One is real, one is honestly marked unbuilt. */}
        <section id="decision" className="scroll-mt-20 bg-white py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
            <div className="mb-14 text-center">
              <p className="eyebrow">Make your move</p>
              <h2 className="mt-3 text-headline font-bold text-ink">Two doors.</h2>
              <p className="mx-auto mt-4 max-w-3xl text-xl text-muted">
                One needs an account you may not have. The other needs nothing at all.
              </p>
            </div>

            <div className="mx-auto grid max-w-5xl gap-8 md:grid-cols-2">
              {connected ? (
                <article className="rounded-2xl border-2 border-vermilion bg-white p-8 shadow-lg">
                  <span className="stamp">Connected</span>
                  <h3 className="mt-5 text-2xl font-bold text-ink">YouTube is connected</h3>
                  <p className="mt-3 text-base leading-relaxed text-muted">
                    Read-only access to what you liked, saved and subscribed to. YouTube exposes no
                    viewing history and no time spent, so neither is claimed.
                  </p>
                  <a href="/api/auth/signout" className="btn btn-ghost mt-6">
                    Disconnect
                  </a>
                </article>
              ) : authConfig !== null ? (
                <article className="rounded-2xl border-2 border-vermilion bg-white p-8 shadow-lg">
                  <span className="stamp">Available now</span>
                  <h3 className="mt-5 text-2xl font-bold text-ink">Connect YouTube</h3>
                  <p className="mt-3 text-base leading-relaxed text-muted">
                    Read-only access to the shelf and nothing else. The library is read on this
                    server, scored here, and no viewing history is ever claimed.
                  </p>
                  <a href="/api/auth/google" className="btn btn-primary mt-6">
                    Connect with Google
                  </a>
                </article>
              ) : (
                <article className="rounded-2xl border border-rule bg-paper-2 p-8">
                  <span className="stamp stamp-muted">Not installed</span>
                  <h3 className="mt-5 text-2xl font-bold text-ink">Connect YouTube</h3>
                  <p className="mt-3 text-base leading-relaxed text-muted">
                    This deployment carries no Google credentials, so sign-in is switched off rather
                    than offered and then failing.
                  </p>
                  <p className="mt-6 text-sm text-muted">
                    When configured, it asks for read-only access and nothing else.
                  </p>
                </article>
              )}

              <article className="rounded-2xl border-2 border-vermilion bg-white p-8 shadow-lg">
                <span className="stamp">Available now</span>
                <h3 className="mt-5 text-2xl font-bold text-ink">Try a synthetic demo</h3>
                <p className="mt-3 text-base leading-relaxed text-muted">
                  Pick one of the invented libraries and get the real report pipeline: the same
                  counting, the same score, the same writing. Only the data is make-believe.
                </p>
                <a href="#demo" className="btn btn-primary mt-6">
                  Pick a library
                </a>
              </article>
            </div>
          </div>
        </section>

        {/* 08 — The action itself. */}
        <section id="demo" className="scroll-mt-20 bg-paper-2 py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
            <div className="mb-12 text-center">
              <p className="eyebrow">The demo</p>
              <h2 className="mt-3 text-headline font-bold text-ink">
                Run it on a library nobody owns.
              </h2>
            </div>

            <div className="mx-auto max-w-4xl rounded-2xl bg-white p-8 shadow-lg sm:p-10">
              <DemoAction demos={demos} defaultKey={DEFAULT_DEMO_KEY} />
            </div>
          </div>
        </section>

        {/* 09 — The questions a sceptical visitor actually has. */}
        <section id="faq" className="scroll-mt-20 bg-white py-20">
          <div className="mx-auto max-w-3xl px-5 sm:px-6 lg:px-8">
            <div className="mb-12 text-center">
              <p className="eyebrow">Fair questions</p>
              <h2 className="mt-3 text-headline font-bold text-ink">Before you click anything</h2>
            </div>

            <div className="space-y-4">
              {FAQ.map((item) => (
                <details
                  key={item.q}
                  className="group rounded-2xl border border-rule bg-gradient-to-r from-tint to-red-50 p-6"
                >
                  <summary className="flex items-center justify-between gap-4 text-lg font-semibold text-ink">
                    {item.q}
                    <span
                      aria-hidden="true"
                      className="shrink-0 text-vermilion-ink transition-transform group-open:rotate-180"
                    >
                      ▾
                    </span>
                  </summary>
                  <p className="mt-4 text-base leading-relaxed text-ink-2">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 10 — The closing call. */}
        <section className="gradient-bg text-white">
          <div className="mx-auto max-w-4xl px-5 py-20 text-center sm:px-6 lg:px-8">
            <h2 className="text-headline font-bold">Find out what the shelf says.</h2>
            <p className="mt-6 text-xl text-tint-2">
              No account, no key, no download. Pick an invented library and read the case file it
              produces.
            </p>
            <a
              href="#demo"
              className="heat-glow mt-10 inline-flex items-center justify-center rounded-xl bg-white px-12 py-5 text-xl font-semibold text-ember transition-colors hover:bg-gray-100"
            >
              Roast a sample library
            </a>
          </div>
        </section>
      </main>

      <footer className="bg-gray-900 py-16 text-white">
        <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
          <div className="grid gap-10 md:grid-cols-4">
            <div>
              <span className="flex items-center gap-2 text-2xl font-bold">
                <span aria-hidden="true">🔥</span>
                Roast<span className="text-vermilion">Tube</span>
              </span>
              <p className="mt-4 max-w-xs text-sm leading-relaxed text-gray-400">
                A deterministic read of what you collected, written up as a case file. No account is
                connected to this build.
              </p>
            </div>

            <div>
              <h2 className="font-semibold">The product</h2>
              <ul className="mt-4 space-y-2 text-sm text-gray-400">
                {NAV.map((item) => (
                  <li key={item.href}>
                    <a href={item.href} className="transition-colors hover:text-white">
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="font-semibold">The reports</h2>
              <ul className="mt-4 space-y-2 text-sm text-gray-400">
                {DEMO_FIXTURES.slice(0, 4).map((fixture) => (
                  <li key={fixture.key}>
                    <Link
                      href={`/report/${fixture.key}`}
                      className="transition-colors hover:text-white"
                    >
                      {fixture.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="font-semibold">Still to come</h2>
              <ul className="mt-4 space-y-2 text-sm text-gray-400">
                <li>
                  Live analysis
                  <span className="ml-2 rounded-full bg-ember px-2 py-0.5 text-xs font-semibold text-white">
                    Soon
                  </span>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-12 border-t border-gray-800 pt-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <ul className="max-w-3xl space-y-2 text-sm text-gray-400">
                {PROMISES.map((promise) => (
                  <li key={promise}>{promise}</li>
                ))}
              </ul>
              <p className="shrink-0 text-sm text-gray-400">
                RoastTube · synthetic edition
              </p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
