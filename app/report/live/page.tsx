import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { ReportDashboard } from '@/components/report/report-dashboard';
import { readAuthConfig } from '@/lib/auth/config';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session';
import { ensureFreshSession } from '@/lib/auth/session-lifecycle';
import { cacheKeyFor, runLibraryReport } from '@/lib/report/library';
import { collectActivity } from '@/lib/youtube/adapt';
import { consumeRateLimit } from '@/lib/share/store';

/**
 * The visitor's own report, rendered on the server.
 *
 * Same pipeline as the POST route (`collectActivity` → `runLibraryReport`), so a shared URL and the
 * API cannot disagree about what the account contains. Every state that is not a readable library is
 * said plainly, with a way forward — never a spinner, and never an empty report standing in for a
 * failed read.
 *
 * Reading the cookie is enough to make this route dynamic; nothing here is cached by Next, only by the
 * report module's own 24h map.
 */

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Your library',
  // Per-session report: never a search result.
  robots: { index: false, follow: false },
};

/** The page shell shared by the report and every honest failure state. */
function Page({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <div className="min-h-screen">
      <header className="border-b border-rule bg-paper">
        <div className="mx-auto flex max-w-[80rem] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4 sm:px-8">
          <Link
            href="/"
            className="text-3xl font-bold leading-none tracking-tight text-ink transition-colors hover:text-vermilion-ink"
          >
            Roast<span className="text-vermilion">Tube</span>
          </Link>
          {/* The two states of this page, kept in one cluster so the header wraps to two tidy
              lines on a narrow screen instead of four. */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <span className="eyebrow">Your library</span>
            <span className="eyebrow text-vermilion-ink">Live data</span>
          </div>
        </div>
      </header>
      <main id="main">
        <div className="mx-auto max-w-[80rem] px-5 py-9 sm:px-8 sm:py-12">{children}</div>
      </main>
    </div>
  );
}

function Notice({
  eyebrow,
  heading,
  body,
  action,
}: {
  eyebrow: string;
  heading: string;
  body: string;
  action?: React.ReactNode;
}): React.ReactElement {
  return (
    <article className="surface mx-auto max-w-2xl p-8">
      <span className="stamp stamp-muted">{eyebrow}</span>
      <h1 className="mt-5 text-headline text-ink">{heading}</h1>
      <p className="mt-3 text-base leading-relaxed text-muted">{body}</p>
      {action === undefined ? null : <div className="mt-6">{action}</div>}
    </article>
  );
}

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LiveReportPage({ searchParams }: PageProps): Promise<React.ReactElement> {
  const config = readAuthConfig();

  if (config === null) {
    return (
      <Page>
        <Notice
          eyebrow="Sign-in switched off"
          heading="This deployment carries no Google credentials"
          body="Sign-in is off rather than offered and then failing, so there is no library to read here. This app reads a real account or nothing: a report needs a Google account this deployment has been allowed to read."
          action={
            <Link href="/" className="btn btn-ghost">
              Back to the landing page
            </Link>
          }
        />
      </Page>
    );
  }

  const cookie = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const state = await ensureFreshSession(cookie, config);

  if (state.kind === 'signed-out') {
    return (
      <Page>
        <Notice
          eyebrow="Not connected"
          heading="Connect YouTube to read your library"
          body="This page reads the likes, saved playlists and subscriptions on your own account, with read-only access. Nothing is read until you connect, and no viewing history is ever claimed."
          action={
            <a href="/api/auth/google" className="btn btn-primary">
              Connect with Google
            </a>
          }
        />
      </Page>
    );
  }

  if (state.kind === 'reconnect-required') {
    // A Server Component cannot clear a cookie, so the dead session stays until the visitor
    // disconnects or reconnects — both of which replace it.
    return (
      <Page>
        <Notice
          eyebrow="Connection expired"
          heading="Google no longer accepts this connection"
          body="Your Google connection expired or was revoked, so nothing was read. Connect again to carry on."
          action={
            <a href="/api/auth/google" className="btn btn-primary">
              Connect with Google
            </a>
          }
        />
      </Page>
    );
  }

  if (state.kind === 'unavailable') {
    return (
      <Page>
        <Notice
          eyebrow="Google unreachable"
          heading="The session could not be renewed just now"
          body="Your connection is still in place — nothing was disconnected. Nothing was read, and no report is shown rather than an empty library you do not have."
          action={
            <Link href="/report/live" className="btn btn-ghost">
              Try again
            </Link>
          }
        />
      </Page>
    );
  }

  // Same bucket as the POST route, so a visitor cannot spend the allowance twice by using both paths.
  const allowed = await consumeRateLimit(cacheKeyFor(state.session, 'scan-rate'), 6, 600);
  if (!allowed) {
    return (
      <Page>
        <Notice
          eyebrow="Slow down"
          heading="Six scans in ten minutes is the limit"
          body="A finished report is cached for 24 hours, so opening this page again inside that window costs nothing. Give it a few minutes before asking Google for another read."
          action={
            <Link href="/" className="btn btn-ghost">
              Back to the landing page
            </Link>
          }
        />
      </Page>
    );
  }

  // shortcut: a Server Component cannot set cookies (cookies().set is Route Handler or Server Action
  // only), so a token refreshed during this render is used and discarded; the next load refreshes
  // again. Upgrade if this page ever moves its work into the POST route.
  const collected = await collectActivity({ accessToken: state.session.accessToken });

  if (collected.activity.sources.every((source) => source.status === 'unavailable')) {
    return (
      <Page>
        <Notice
          eyebrow="Nothing to read"
          heading="YouTube returned nothing"
          body="Every collection came back unavailable, so there is nothing trustworthy to report. Nothing is shown rather than an empty library you do not have."
          action={
            <Link href="/report/live" className="btn btn-ghost">
              Try again
            </Link>
          }
        />
      </Page>
    );
  }

  // Same rule as the POST route: the timezone is the visitor's to state, and an absent or unknown one
  // falls back to UTC with the `invalid-time-zone` warning saying so out loud.
  const requested = (await searchParams)['timeZone'];
  const timeZone = typeof requested === 'string' ? requested : '';

  const payload = await runLibraryReport(collected.activity, timeZone, {
    warnings: collected.warnings,
  });

  return (
    <Page>
      <ReportDashboard
        payload={payload}
        name={state.session.name ?? null}
        picture={state.session.picture ?? null}
      />
    </Page>
  );
}
