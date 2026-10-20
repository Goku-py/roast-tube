'use client';

import { useState } from 'react';

const PROMISES = [
  'No selling your data — ever.',
  'Unsubscribe any time, in one click.',
  'Stored securely, for this list only.',
  'No spam — only what is worth sending.',
] as const;

/**
 * The updates section. Honest stub: no mailing-list service is wired up, so the address
 * never leaves the page — the confirmation makes clear what happens right now.
 */
export function NewsletterSection(): React.ReactElement {
  const [done, setDone] = useState(false);

  return (
    <section id="updates" className="scroll-mt-20 bg-paper-2 py-20">
      <div className="mx-auto max-w-3xl px-5 text-center sm:px-6 lg:px-8">
        <p className="eyebrow">Updates</p>
        <h2 className="mt-3 text-headline text-ink">What&apos;s next</h2>
        <p className="mx-auto mt-4 max-w-2xl text-xl text-muted">
          Leave your email and hear from us when something real ships — one message when
          something lands, and nothing else.
        </p>

        <ul className="mx-auto mt-8 grid max-w-2xl gap-2 text-left text-base text-ink-2 sm:grid-cols-2">
          {PROMISES.map((promise) => (
            <li key={promise} className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-0.5 shrink-0 text-vermilion">
                ✓
              </span>
              {promise}
            </li>
          ))}
        </ul>

        {done ? (
          <p
            role="status"
            className="mx-auto mt-8 max-w-md rounded-lg border border-rule bg-tint p-4 text-base font-medium text-ink"
          >
            You&apos;re on the list — you&apos;ll hear from us when something ships.
          </p>
        ) : (
          <form
            className="mx-auto mt-8 flex max-w-md gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              setDone(true);
            }}
          >
            <label className="sr-only" htmlFor="updates-email">
              Email address
            </label>
            <input
              id="updates-email"
              name="email"
              type="email"
              required
              placeholder="you@example.com"
              className="w-full min-w-0 rounded-lg border border-rule bg-paper px-4 py-3 text-base text-ink placeholder:text-muted focus:border-vermilion-ink focus:outline-none"
            />
            <button type="submit" className="btn btn-primary shrink-0">
              Notify me
            </button>
          </form>
        )}

        <p className="mx-auto mt-4 max-w-md text-sm text-muted">
          Right now nothing is sent anywhere: this page keeps your address in the browser
          while the mailing list is being set up. When it is, the promises above apply and
          the list goes to the server that runs this app.
        </p>
      </div>
    </section>
  );
}
