import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { AccountMenu } from '@/components/account-menu';
import { AuthNotice } from '@/components/auth-notice';
import { BrandFlame } from '@/components/brand-flame';
import { LiveRoast } from '@/components/live-roast';
import { readAuthConfig } from '@/lib/auth/config';
import { SESSION_COOKIE_NAME, isSessionExpired, openSession } from '@/lib/auth/session';

/**
 * The scan page — its own URL, so the workflow has a place to live: the visitor arrives,
 * starts the scan themselves, and the report is built here instead of inside the landing page.
 *
 * Same session logic as the landing page (`connected` = a usable refresh token or an
 * unexpired session). The cookie read keeps this route dynamic.
 */

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'The scan',
  description:
    'Connect your YouTube account read-only and get a roast of what you actually liked, saved and subscribed to.',
  alternates: { canonical: '/scan' },
};

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ScanPage({ searchParams }: PageProps): Promise<React.ReactElement> {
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
    <div className="min-h-screen bg-tint">
      <header className="sticky top-0 z-50 border-b border-rule bg-paper">
        <div className="grid min-h-16 grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-2 px-4 sm:px-6 md:grid-cols-[1fr_auto_1fr]">
          <a href="/" className="flex items-center gap-2">
            <BrandFlame className="h-7 w-7 shrink-0" />
            <span className="text-2xl font-bold tracking-tight text-ink">
              Roast<span className="text-vermilion">Tube</span>
            </span>
          </a>
          <nav
            aria-label="Page sections"
            className="order-last col-span-2 flex items-center justify-center gap-4 md:order-none md:col-span-1"
          >
            <a href="/#start" className="text-sm font-semibold text-muted transition-colors hover:text-ink">
              How it works
            </a>
          </nav>
          <div className="justify-self-end">
            <AccountMenu
              signedIn={connected}
              name={session?.name ?? null}
              picture={session?.picture ?? null}
              configured={configured}
            />
          </div>
        </div>
      </header>

      <AuthNotice auth={auth} />

      <main id="main" className="relative overflow-hidden">
        {/* Same soft blobs as the share card, so the scan page feels like the artwork. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-vermilion/10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-28 top-72 h-64 w-64 rounded-full bg-brass/10"
        />

        <section className="relative mx-auto max-w-4xl px-5 pt-12 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <p className="eyebrow">The scan</p>
            <span className="inline-flex -rotate-3 flex-col items-center rounded-xl border-2 border-vermilion bg-white px-3 py-1.5 shadow-[3px_3px_0_rgba(234,88,12,0.15)]">
              <span className="text-[0.7rem] font-bold tracking-[0.16em] text-vermilion">
                COMPUTED
              </span>
              <span className="text-[0.58rem] font-semibold tracking-[0.18em] text-muted">
                NOT CHARMED
              </span>
            </span>
          </div>

          <h1 className="mx-auto mt-5 max-w-3xl text-balance text-center text-4xl font-bold leading-tight tracking-tight text-ink sm:text-5xl">
            Your shelf is about to get <span className="text-vermilion">roasted</span>.
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-center text-lg text-muted">
            One read-only look at what you actually saved — then a brain-rot report built from
            your own numbers. Nothing invented.
          </p>

          <ul className="mt-6 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wide text-ember-ink">
            {['Read-only access', 'No viewing history', 'Nothing invented'].map((label) => (
              <li
                key={label}
                className="rounded-full border border-vermilion/25 bg-white px-3 py-1.5"
              >
                {label}
              </li>
            ))}
          </ul>

          <div className="surface mt-10 rounded-[1.75rem] p-5 sm:p-8">
            <LiveRoast connected={connected} configured={configured} />
          </div>
        </section>
      </main>

      <footer className="border-t border-rule bg-paper-2 py-10">
        <p className="mx-auto max-w-7xl px-5 text-sm text-muted sm:px-6 lg:px-8">
          Read-only access to your own library. YouTube exposes no viewing history and no time
          spent, so neither is read or claimed.{' '}
          <a href="/privacy" className="underline decoration-rule underline-offset-4 hover:text-ink">
            Privacy
          </a>
        </p>
      </footer>
    </div>
  );
}
