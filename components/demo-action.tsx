'use client';

import { useRef, useState } from 'react';
import type { ReportPayload } from '@/lib/report/payload';
import { ReportDashboard } from '@/components/report/report-dashboard';

/**
 * The demo action.
 *
 * The client never sees a fixture, a YouTube record or a provider error: it posts a key, and the
 * server answers with the finished report. Errors are answered with copy the server wrote.
 *
 * The report is only ever rendered from this state, and every string in it is rendered as text.
 */

export interface DemoOption {
  key: string;
  label: string;
  blurb: string;
}

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; payload: ReportPayload };

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const error = (body as { error: unknown }).error;
      if (typeof error === 'object' && error !== null && 'message' in error) {
        const message = (error as { message: unknown }).message;
        if (typeof message === 'string' && message.length > 0) return message;
      }
    }
  } catch {
    // Fall through to the generic message below.
  }
  return 'That report could not be generated. Try another library.';
}

export function DemoAction({
  demos,
  defaultKey,
}: {
  demos: readonly DemoOption[];
  defaultKey: string;
}): React.ReactElement {
  const [selected, setSelected] = useState(defaultKey);
  const [state, setState] = useState<State>({ status: 'idle' });
  // Guards against a slow first response overwriting a faster second one.
  const latest = useRef(0);

  const loading = state.status === 'loading';

  async function run(): Promise<void> {
    const request = latest.current + 1;
    latest.current = request;
    setState({ status: 'loading' });

    let response: Response;
    try {
      response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fixture: selected }),
      });
    } catch {
      if (latest.current === request) {
        setState({ status: 'error', message: 'The server could not be reached. Check your connection and try again.' });
      }
      return;
    }

    if (latest.current !== request) return;

    if (!response.ok) {
      setState({ status: 'error', message: await readErrorMessage(response) });
      return;
    }

    try {
      const payload = (await response.json()) as ReportPayload;
      if (latest.current === request) setState({ status: 'ready', payload });
    } catch {
      setState({ status: 'error', message: 'The report came back in a shape we could not read. Try again.' });
    }
  }

  return (
    <div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <fieldset disabled={loading}>
          <legend className="section-label">Pick a sample library</legend>

          {/* The line-up as an editorial index: ruled entries, not a grid of identical cards. */}
          <div className="mt-6 grid gap-x-12 sm:grid-cols-2">
            {demos.map((demo, index) => (
              <label key={demo.key} className="persona">
                <span className="flex items-baseline justify-between gap-4">
                  <span className="num text-xs text-vermilion-ink">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="eyebrow">{demo.key}</span>
                </span>

                <span className="mt-2.5 flex items-start gap-3">
                  <input
                    type="radio"
                    name="fixture"
                    value={demo.key}
                    checked={demo.key === selected}
                    onChange={() => setSelected(demo.key)}
                    aria-labelledby={`profile-${demo.key}`}
                    className="mt-1 h-4 w-4 shrink-0 accent-vermilion"
                  />
                  <span
                    id={`profile-${demo.key}`}
                    className="text-title font-semibold leading-tight text-ink"
                  >
                    {demo.label}
                  </span>
                </span>

                <span className="mt-2.5 block max-w-prose text-meta leading-relaxed text-ink-2">
                  {demo.blurb}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-rule pt-6">
          <button type="submit" disabled={loading} className="btn btn-primary">
            {loading ? 'Reading the shelf…' : 'Roast my YouTube'}
          </button>
          <p className="text-meta text-muted">
            No account needed. Every sample is synthetic and labelled as such.
          </p>
        </div>
      </form>

      <div className="mt-8" aria-live="polite">
        {loading && (
          <div className="rounded-2xl bg-paper-2 px-6 py-7 sm:px-8" role="status">
            <p className="eyebrow text-vermilion-ink">Working</p>
            <p className="mt-2 max-w-prose text-meta text-ink-2">
              Counting the collections, computing the score, then writing the report.
            </p>
            <div className="mt-6 space-y-3" aria-hidden="true">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="h-3 animate-pulse bg-rule"
                  style={{ width: `${90 - row * 18}%` }}
                />
              ))}
            </div>
          </div>
        )}

        {state.status === 'error' && (
          <div className="rounded-2xl border border-vermilion bg-tint px-6 py-7 sm:px-8" role="alert">
            <p className="eyebrow text-vermilion-ink">Error</p>
            <p className="mt-2 max-w-prose text-meta text-ink-2">{state.message}</p>
            <button type="button" onClick={() => void run()} className="btn btn-ghost mt-5">
              Try again
            </button>
          </div>
        )}

        {state.status === 'ready' && <ReportDashboard payload={state.payload} />}
      </div>
    </div>
  );
}
