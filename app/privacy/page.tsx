import type { Metadata } from 'next';
import Link from 'next/link';
import { BrandFlame } from '@/components/brand-flame';
import { CONTACT_EMAIL, SITE_NAME } from '../site';

/**
 * Required for Google OAuth branding, and worth having anyway: this app reads someone's Google
 * account, so it says exactly what it reads, what it keeps and for how long.
 *
 * Claims here must match the code. If a feature changes the data flow (accounts, stored history,
 * a newsletter), this page changes in the same commit.
 */

export const metadata: Metadata = {
  title: 'Privacy',
  description:
    'What RoastTube reads from your YouTube account, what it stores, for how long, and how to delete it.',
  alternates: { canonical: '/privacy' },
};

const LAST_UPDATED = '20 October 2026';

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="mt-10">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <div className="mt-3 space-y-3 text-[0.95rem] leading-relaxed text-muted">{children}</div>
    </section>
  );
}

export default function PrivacyPage(): React.ReactElement {
  return (
    <div className="min-h-screen bg-tint">
      <header className="border-b border-rule bg-paper">
        <div className="mx-auto flex min-h-16 max-w-3xl items-center justify-between px-5 sm:px-6">
          <Link href="/" className="flex items-center gap-2 text-xl font-bold">
            <BrandFlame className="h-6 w-6 shrink-0" />
            Roast<span className="text-vermilion">Tube</span>
          </Link>
          <Link href="/" className="text-sm text-muted transition-colors hover:text-ink">
            Back to the site
          </Link>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-3xl px-5 py-12 sm:px-6 sm:py-16">
        <p className="eyebrow">Privacy</p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight">
          What {SITE_NAME} knows about you
        </h1>
        <p className="mt-4 text-muted">Last updated {LAST_UPDATED}.</p>

        <Section title="The short version">
          <p>
            {SITE_NAME} reads your own YouTube library with read-only access, writes a roast, and
            forgets you. There are no accounts, no saved report history, no ads and no tracking
            cookies. Nothing is sold.
          </p>
        </Section>

        <Section title="What it reads">
          <p>
            With your permission, Google gives this site read-only access to the parts of your
            YouTube account the report needs: your liked videos, your playlists and the channels you
            subscribe to. It cannot post, edit, delete or subscribe to anything. Your YouTube
            password is never seen or stored.
          </p>
          <p>
            YouTube does not expose watch history or time spent through this API, so {SITE_NAME}{' '}
            cannot and does not claim to read them.
          </p>
        </Section>

        <Section title="What it stores">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="text-ink">A session cookie.</strong> An encrypted, httpOnly cookie
              holds your Google OAuth tokens (access and refresh), their expiry, and your Google
              display name and avatar URL. It exists only to make the next scan work and is deleted
              when you sign out or when the connection is revoked.
            </li>
            <li>
              <strong className="text-ink">A share card, for 24 hours.</strong> When you open the
              share dialog, the card image&apos;s data is stored on our Redis host: the score, the
              roast headline, the archetype, your display name and your avatar URL. It expires
              automatically after 24 hours. Anyone with the link can view it until then, so share it
              the way you would share a public post.
            </li>
            <li>
              <strong className="text-ink">A short-lived report cache.</strong> The finished report is
              kept in server memory for the same account so a repeat scan does not call Google again.
              It is not written to a database and disappears with the server process.
            </li>
          </ul>
          <p>
            No report text, video titles or watch data are stored. There is no user database and no
            history of past roasts.
          </p>
        </Section>

        <Section title="Who processes it">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="text-ink">Google</strong> — for sign-in and the read-only YouTube
              Data API calls. Google&apos;s own privacy policy applies to those services.
            </li>
            <li>
              <strong className="text-ink">Vercel</strong> — hosts the site and provides aggregate,
              cookieless page-view analytics. No cross-site profiles, no advertising identifiers.
            </li>
            <li>
              <strong className="text-ink">Upstash</strong> — stores the 24-hour share cards.
            </li>
            <li>
              <strong className="text-ink">Google Gemini</strong> — when the AI writer is enabled,
              receives an aggregate analysis summary (counts, scores, category and channel labels; no
              video titles, no account identifiers) to draft the roast text. Without it, a
              deterministic template writes the roast instead.
            </li>
          </ul>
        </Section>

        <Section title="How long it is kept">
          <p>
            Share cards: 24 hours. Session cookie: until it expires, you sign out, or you revoke
            access. Report cache: minutes, in memory only. Analytics: aggregate counts retained by
            Vercel under its own retention policy.
          </p>
        </Section>

        <Section title="Your choices">
          <ul className="list-disc space-y-2 pl-5">
            <li>Sign out at any time using the button in the site header.</li>
            <li>
              Revoke this site&apos;s access in your{' '}
              <a
                href="https://myaccount.google.com/permissions"
                className="underline decoration-rule underline-offset-4 hover:text-ink"
                rel="noreferrer"
              >
                Google account permissions
              </a>
              . The next scan then asks you to reconnect.
            </li>
            <li>
              Share links disappear on their own within 24 hours. To have one removed sooner, email
              the address below with the link.
            </li>
            <li>
              You can also clear the session cookie from your browser; the site will treat you as
              signed out.
            </li>
          </ul>
        </Section>

        <Section title="Contact">
          <p>
            Questions, deletion requests or anything else:{' '}
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="underline decoration-rule underline-offset-4 hover:text-ink"
            >
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </Section>

        <Section title="Changes">
          <p>
            If what the site reads or stores changes, this page is updated first and the date at the
            top changes with it.
          </p>
        </Section>

        <p className="mt-12 border-t border-rule pt-6 text-sm text-muted">
          <Link href="/" className="transition-colors hover:text-ink">
            RoastTube
          </Link>{' '}
          · read-only, evidence-backed, and happy to be forgotten.
        </p>
      </main>
    </div>
  );
}
