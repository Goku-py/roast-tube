import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { AuthNotice } from '@/components/auth-notice';
import { BrandFlame } from '@/components/brand-flame';
import { HeroPreview } from '@/components/hero-preview';
import { NewsletterSection } from '@/components/newsletter-section';
import { readAuthConfig } from '@/lib/auth/config';
import { SESSION_COOKIE_NAME, isSessionExpired, openSession } from '@/lib/auth/session';

/**
 * The landing page — fun, soft, and direct.
 *
 * Off-white canvas, charcoal text, vermilion accent, cards with borders and soft shadows,
 * everything in Inter. A sticky visible navbar replaces any drawer; the hero is a single
 * column with copy over preview tiles; one primary CTA leads to the scan page (/scan), so
 * this page is the front porch — inviting, not in-your-face.
 *
 * The product is light-theme only.
 *
 * The product is live-only: no sample library, no invented numbers, no claims about viewing
 * history or time spent.
 */

export const metadata: Metadata = {
  // Canonical belongs to the page, not the root layout: the layout's canonical would leak onto
  // /report/live and 404 pages. The landing page is the only "home".
  alternates: { canonical: '/' },
};

const NAV = [
  { href: '#shelf', label: 'The shelf' },
  { href: '#verdict', label: 'The verdict' },
  { href: '#decision', label: 'How it works' },
  { href: '#updates', label: 'Updates' },
] as const;

const TRUST = [
  {
    title: 'Every line cites its working',
    body: 'Each claim carries an evidence id computed from your own library. No citation, no claim.',
  },
  {
    title: 'It never claims what it cannot see',
    body: 'YouTube does not expose viewing history or time spent. RoastTube only talks about what you collected.',
  },
  {
    title: 'The score is computed, not charmed',
    body: 'The score and archetype are computed server-side before anything is written. The writing engine cannot move them.',
  },
] as const;

const SIGNALS = [
  { name: 'Category mix', note: 'How lopsided your shelf is across topics.' },
  { name: 'Title vocabulary', note: 'The words your saved titles actually repeat.' },
  { name: 'The hours', note: 'Durations of the videos you kept, totalled and ranked.' },
  { name: 'Short-form share', note: 'How much of your library is under a minute.' },
  { name: 'Subscription velocity', note: 'Channels picked up in bursts rather than gradually.' },
  { name: 'Recency', note: 'How much of your shelf arrived in the last year.' },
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
    a: 'Yes, once you connect it. The scan reads the likes, saved playlists and subscriptions your own account returns over read-only access. Nothing is read before you connect.',
  },
  {
    q: 'Then what is the score actually made of?',
    a: 'Counts of what you collected: liked videos, saved videos, playlists and subscriptions. YouTube publishes no viewing history or watch time, so no part of the score pretends to know those.',
  },
  {
    q: 'Why does the roast cite things?',
    a: 'Because a roast that invents a number is just a storyteller. Every factual line points at evidence computed from the library first. If the evidence is not there, the line is not written.',
  },
  {
    q: 'I do not have an allowed Google account. What can I do here?',
    a: 'Then there is nothing to scan yet. A live report reads an account the maintainer has added as a test user, so the scan asks you to connect first. There is no sample library to stand in for it.',
  },
] as const;

const PROMISES = [
  'No clinical framing. The target is always the shelf, never the person.',
  'Citations that do not exist are rejected before anything renders.',
  'Nothing is read from your account until you connect it yourself.',
] as const;

const SCALE = [
  { range: '0–33', band: 'Mild' },
  { range: '34–66', band: 'Notable' },
  { range: '67–100', band: 'Severe' },
] as const;

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function HomePage({ searchParams }: PageProps): Promise<React.ReactElement> {
  const authConfig = readAuthConfig();
  const configured = authConfig !== null;
  const sessionCookie = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const session =
    authConfig !== null && sessionCookie !== undefined
      ? openSession(sessionCookie, authConfig.secret)
      : null;
  const connected = session !== null && (session.refreshToken !== null || !isSessionExpired(session));

  const { auth } = await searchParams;

  return (
    <div className="min-h-screen">
      {/* 00 — The nav: logo in the left corner; section links and a plain sign-in sit on the right. */}
      <header className="sticky top-0 z-50 border-b border-rule bg-paper">
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <BrandFlame className="h-7 w-7 shrink-0" />
            <span className="text-2xl font-bold tracking-tight text-ink">
              Roast<span className="text-vermilion">Tube</span>
            </span>
          </Link>
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 sm:gap-x-6">
            <nav aria-label="Page sections" className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:gap-x-6">
              {NAV.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="text-sm font-semibold text-muted transition-colors hover:text-ink"
                >
                  {item.label}
                </a>
              ))}
            </nav>
            <a href="/scan" className="text-sm font-semibold text-muted transition-colors hover:text-ink">
              Sign in
            </a>
          </div>
        </div>
      </header>

      {/* A sign-in that did not land says so, rather than bouncing the visitor back silently. */}
      <AuthNotice auth={auth} />

      <main id="main">
        {/* 01 — The hero: single column, copy over preview tiles, one primary CTA. */}
        <section className="relative overflow-hidden border-b border-rule bg-paper">
          <div className="relative mx-auto max-w-7xl px-5 py-20 sm:px-6 lg:px-8 lg:py-28">
            <h1 className="text-hero text-ink">Your YouTube taste has opinions. Let’s hear them.</h1>

            <p className="mt-6 max-w-xl text-xl leading-relaxed text-muted">
              RoastTube counts what you liked, saved and subscribed to, turns it into one score and
              one archetype, and writes it up as a roast — every line citing the evidence it came
              from.
            </p>

            <div className="mt-10">
              <a href="/scan" className="btn btn-primary px-10 py-4 text-lg">
                Roast my YouTube
              </a>
            </div>

            <p className="mt-6 max-w-xl text-sm text-muted">
              A report needs a Google account this deployment has been allowed to read, so the scan
              asks you to connect first. Nothing is read until you do.
            </p>

            {/* The shape of the thing, drawn from the report's own furniture. */}
            <div className="mt-12">
              <HeroPreview />
            </div>
          </div>
        </section>

        {/* 02 — What the product promises. */}
        <section className="border-b border-rule bg-paper">
          <div className="mx-auto max-w-7xl px-5 py-14 sm:px-6 lg:px-8">
            <div className="grid gap-8 md:grid-cols-3">
              {TRUST.map((item) => (
                <div key={item.title} className="card p-8">
                  <p className="font-semibold text-ink">{item.title}</p>
                  <p className="mt-2 text-base leading-relaxed text-muted">{item.body}</p>
                </div>
              ))}
            </div>

            <div className="card mx-auto mt-12 max-w-3xl p-8 sm:p-10">
              <p className="eyebrow">Before you start</p>
              <h2 className="mt-4 text-2xl text-ink">
                A live report needs your own account.
              </h2>

              <ul className="mt-6 space-y-5">
                <li className="flex gap-4">
                  <span aria-hidden="true" className="text-sm font-semibold text-vermilion-ink num">
                    01
                  </span>
                  <p className="text-base leading-relaxed text-ink-2">
                    You sign in with Google and grant read-only access to your YouTube library.
                  </p>
                </li>
                <li className="flex gap-4">
                  <span aria-hidden="true" className="text-sm font-semibold text-vermilion-ink num">
                    02
                  </span>
                  <p className="text-base leading-relaxed text-ink-2">
                    The scan reads your likes, saved playlists and subscriptions on this server, and
                    counts them.
                  </p>
                </li>
                <li className="flex gap-4">
                  <span aria-hidden="true" className="text-sm font-semibold text-vermilion-ink num">
                    03
                  </span>
                  <p className="text-base leading-relaxed text-ink-2">
                    The report is computed from those counts and written up with a citation on every
                    factual line.
                  </p>
                </li>
              </ul>

              <p className="mt-8 border-t border-rule pt-5 text-sm text-muted">
                There is no sample library to click, and no viewing history or time spent is ever
                claimed — YouTube exposes neither.
              </p>
            </div>
          </div>
        </section>

        {/* 03 — The shelf: the six signals the score is built from. */}
        <section id="shelf" className="scroll-mt-20 bg-paper-2 py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
            <div className="mb-14 text-center">
              <p className="eyebrow">What gets read</p>
              <h2 className="mt-3 text-headline text-ink">
                The shelf is the testimony.
              </h2>
              <p className="mx-auto mt-4 max-w-3xl text-xl text-muted">
                Six signals, all computed from counts of what you collected. Nothing here is
                inferred from a mood.
              </p>
            </div>

            <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {SIGNALS.map((signal, index) => (
                <li key={signal.name} className="card p-8">
                  <span className="stamp num">{String(index + 1).padStart(2, '0')}</span>
                  <h3 className="mt-5 text-xl text-ink">{signal.name}</h3>
                  <p className="mt-2 text-base leading-relaxed text-muted">{signal.note}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 04 — The verdict: one score, one band. */}
        <section id="verdict" className="scroll-mt-20 bg-paper py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
            <div className="grid items-start gap-12 lg:grid-cols-2">
              <div>
                <p className="eyebrow">The verdict</p>
                <h2 className="mt-3 text-headline text-ink">
                  One number. No flattery, promise.
                </h2>
                <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted">
                  The signals reduce to a single score, the score picks a band, and the band picks
                  an archetype. All of that happens before a sentence is written.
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

              <div className="card p-8 sm:p-10">
                <p className="eyebrow">Nothing is decided twice</p>
                <p className="mt-3 text-base leading-relaxed text-muted">
                  The score and archetype are computed from your counts before a sentence is
                  written. The writing engine receives them and cannot move them.
                </p>

                <div className="mt-8 border-t border-rule pt-6">
                  <p className="eyebrow">Then somebody writes it up</p>
                  <p className="mt-3 text-base leading-relaxed text-muted">
                    It cites the evidence it was given. Without an API key configured, a
                    deterministic template writes the report from the same numbers instead.
                  </p>
                </div>
              </div>
            </div>

            <ol className="mt-16 grid gap-x-12 gap-y-8 border-t border-rule pt-10 sm:grid-cols-2">
              {STEPS.map((step) => (
                <li key={step.n} className="flex gap-5">
                  <span className="text-sm font-semibold text-vermilion-ink num">{step.n}</span>
                  <div>
                    <h3 className="text-lg text-ink">{step.title}</h3>
                    <p className="mt-2 text-base leading-relaxed text-muted">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 05 — Evidence and the shape of the report. */}
        <section id="evidence" className="scroll-mt-20 bg-paper-2 py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
            <div className="grid items-start gap-12 lg:grid-cols-2">
              <div>
                <p className="eyebrow">Grounded, or withdrawn</p>
                <h2 className="mt-3 text-headline text-ink">
                  A citation that does not exist never renders.
                </h2>
                <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted">
                  The report is assembled from evidence records computed from your library first.
                  If a statement cannot point at one, it does not survive to the page.
                </p>
                <p className="mt-6 max-w-xl text-base leading-relaxed text-muted">
                  A library too thin to carry a verdict gets the honest version: the archetype is
                  withheld rather than guessed at, and no red flag is claimed. The counts are still
                  exact.
                </p>
              </div>

              <div>
                <div className="space-y-4">
                  {CONTENTS.map((entry) => (
                    <div key={entry.n} className="card p-6">
                      <p className="text-sm font-semibold text-vermilion-ink num">{entry.n}</p>
                      <h3 className="mt-2 text-xl text-ink">{entry.title}</h3>
                      <p className="mt-2 text-base leading-relaxed text-muted">{entry.body}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 06 — The one way in: sign-in states. */}
        <section id="decision" className="scroll-mt-20 bg-paper py-20">
          <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
            <div className="mb-14 text-center">
              <p className="eyebrow">Signing in</p>
              <h2 className="mt-3 text-headline text-ink">One way in.</h2>
              <p className="mx-auto mt-4 max-w-3xl text-xl text-muted">
                A live report reads your own account, and that means signing in. There is no sample
                library standing in for it.
              </p>
            </div>

            <div className="mx-auto max-w-2xl">
              {connected ? (
                <article className="card bg-tint p-8">
                  <span className="stamp">Connected</span>
                  <h3 className="mt-5 text-2xl text-ink">YouTube is connected</h3>
                  <p className="mt-3 text-base leading-relaxed text-muted">
                    Read-only access to what you liked, saved and subscribed to. YouTube exposes no
                    viewing history and no time spent, so neither is claimed.
                  </p>
                  <form action="/api/auth/signout" method="post" className="mt-6">
                    <button type="submit" className="btn btn-ghost">
                      Disconnect
                    </button>
                  </form>
                </article>
              ) : configured ? (
                <article className="card bg-tint p-8">
                  <span className="stamp">Available now</span>
                  <h3 className="mt-5 text-2xl text-ink">Connect YouTube</h3>
                  <p className="mt-3 text-base leading-relaxed text-muted">
                    Read-only access to the shelf and nothing else. The library is read on this
                    server, scored here, and no viewing history is ever claimed.
                  </p>
                  <p className="mt-4 text-base leading-relaxed text-muted">
                    The Google Cloud project behind this deployment only accepts accounts the
                    maintainer has added as test users.
                  </p>
                  <a href="/api/auth/google" className="btn btn-primary mt-6">
                    Connect with Google
                  </a>
                </article>
              ) : (
                <article className="card p-8">
                  <span className="stamp stamp-muted">Not installed</span>
                  <h3 className="mt-5 text-2xl text-ink">Connect YouTube</h3>
                  <p className="mt-3 text-base leading-relaxed text-muted">
                    Sign-in is switched off on this deployment: it carries no Google credentials, so
                    no scan can run here. That is said plainly rather than offered and then failing.
                  </p>
                  <p className="mt-6 text-sm text-muted">
                    When configured, it asks for read-only access and nothing else.
                  </p>
                </article>
              )}
            </div>
          </div>
        </section>

        {/* 07 — The questions a sceptical visitor actually has. */}
        <section id="faq" className="scroll-mt-20 bg-paper py-20">
          <div className="mx-auto max-w-3xl px-5 sm:px-6 lg:px-8">
            <div className="mb-12 text-center">
              <p className="eyebrow">Fair questions</p>
              <h2 className="mt-3 text-headline text-ink">Before you click anything</h2>
            </div>

            <div className="space-y-4">
              {FAQ.map((item) => (
                <details key={item.q} className="group card bg-tint-2 p-6">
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

        {/* 07b — Updates: a newsletter stub; the honest caption says what is real today. */}
        <NewsletterSection />

        {/* 08 — Hand the visitor to the scan page; the landing page stays informative. */}
        <section className="border-t border-rule bg-paper-2 py-16">
          <div className="mx-auto max-w-3xl px-5 text-center sm:px-6 lg:px-8">
            <p className="eyebrow">The scan</p>
            <h2 className="mt-3 text-headline text-ink">Ready when you are.</h2>
            <p className="mx-auto mt-4 max-w-2xl text-xl text-muted">
              The scan lives on its own page: connect, and your report is built there — nothing is
              invented, and nothing is read until you connect.
            </p>
            <div className="mt-8">
              <a href="/scan" className="btn btn-primary px-8 py-3">
                Open the scan
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule bg-paper-2 py-16 text-ink">
        <div className="mx-auto max-w-7xl px-5 sm:px-6 lg:px-8">
          <div className="grid gap-10 md:grid-cols-3">
            <div>
              <span className="flex items-center gap-2 text-2xl font-bold">
                <BrandFlame className="h-7 w-7 shrink-0" />
                Roast<span className="text-vermilion">Tube</span>
              </span>
              <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted">
                A fun, deterministic read of what you collected, written up as a roast, with
                read-only access to your own YouTube library.
              </p>
            </div>

            <div>
              <h2>The product</h2>
              <ul className="mt-4 space-y-2 text-sm text-muted">
                {NAV.map((item) => (
                  <li key={item.href}>
                    <a href={item.href} className="transition-colors hover:text-ink">
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h2>What it refuses</h2>
              <ul className="mt-4 space-y-2 text-sm text-muted">
                <li>Viewing history or time spent, which YouTube never exposes.</li>
                <li>An archetype for a library too thin to carry one.</li>
                <li>A citation it cannot compute from your own account.</li>
              </ul>
            </div>
          </div>

          <div className="mt-12 border-t border-rule pt-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <ul className="max-w-3xl space-y-2 text-sm text-muted">
                {PROMISES.map((promise) => (
                  <li key={promise}>{promise}</li>
                ))}
              </ul>
              <div className="shrink-0 text-sm text-muted">
                <a href="/privacy" className="transition-colors hover:text-ink">
                  Privacy
                </a>
                <span aria-hidden="true"> · </span>
                <span>RoastTube · live access only</span>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
