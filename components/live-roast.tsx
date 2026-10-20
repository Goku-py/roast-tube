'use client';

import { useEffect, useRef, useState } from 'react';
import { ScanAnimation } from '@/components/scan-animation';
import { ReportDashboard } from '@/components/report/report-dashboard';
import type { ReportPayload } from '@/lib/report/payload';

/**
 * The live scan.
 *
 * The browser asks this server to read the visitor's own library and gets back a finished report, so
 * nothing here computes a score, invents a fixture or sees a YouTube record: the payload is the
 * server's and is rendered as text. This component refuses two falsehoods in particular — it never
 * follows the route's redirect to the landing page (that would parse HTML as a report), and it never
 * turns a failed read into a report card.
 */

type State =
  | { status: 'idle' }
  | { status: 'scanning' }
  | { status: 'reconnect' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      payload: ReportPayload;
      shareId: string | null;
      shareUrl: string | null;
      name: string | null;
      picture: string | null;
    };

/** The route only ever sends our own copy, so the message is shown as written. */
async function readErrorMessage(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof message === 'string' && message.length > 0
    ? message
    : 'The report could not be produced. Try again in a moment.';
}

export function LiveRoast({
  connected,
  configured,
  autoStart = false,
}: {
  connected: boolean;
  configured: boolean;
  /** The scan page sets this when an already-connected visitor arrives: run once on mount. */
  autoStart?: boolean;
}): React.ReactElement {
  const [state, setState] = useState<State>({ status: 'idle' });
  const scanning = state.status === 'scanning';

  async function scan(): Promise<void> {
    setState({ status: 'scanning' });

    // The browser's zone is the only place it exists; without it the analysis falls back to UTC and
    // says so in an `invalid-time-zone` warning.
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    let response: Response;
    try {
      response = await fetch(`/api/analyze/library?timeZone=${encodeURIComponent(timeZone)}`, {
        method: 'POST',
        // The route answers 307 to the landing page when the session is gone. Following it would
        // hand back HTML, so it is read as the opaque redirect it is and treated as a lost
        // connection. The route also answers 503 without touching Google when sign-in is off, and
        // 502 when every collection came back unavailable.
        redirect: 'manual',
      });
    } catch {
      setState({
        status: 'error',
        message: 'The server could not be reached. Check your connection and try again.',
      });
      return;
    }

    if (response.type === 'opaqueredirect' || response.status === 0) {
      setState({ status: 'reconnect' });
      return;
    }

    if (!response.ok) {
      setState({ status: 'error', message: await readErrorMessage(response) });
      return;
    }

    try {
      const body = (await response.json()) as {
        payload: ReportPayload;
        shareId: string | null;
        shareUrl: string | null;
        name: string | null;
        picture: string | null;
      };
      setState({
        status: 'ready',
        payload: body.payload,
        shareId: body.shareId ?? null,
        shareUrl: body.shareUrl ?? null,
        name: body.name ?? null,
        picture: body.picture ?? null,
      });
    } catch {
      setState({ status: 'error', message: 'The report came back in a shape we could not read. Try again.' });
    }
  }

  // Arriving connected means the visitor already chose to scan; run it once. A ref keeps
  // re-renders from firing it twice (shortcut: dev StrictMode may still double-invoke once).
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || !connected || !configured || autoStarted.current) return;
    autoStarted.current = true;
    void scan();
  }, [autoStart, connected, configured]);

  return (
    <div aria-busy={scanning}>
      {connected ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <button type="button" className="btn btn-primary" disabled={scanning} onClick={() => void scan()}>
            {scanning ? 'Scanning…' : 'Scan my YouTube'}
          </button>
          <p className="text-meta text-muted">
            Read-only. Likes, playlists and subscriptions — nothing else.
          </p>
        </div>
      ) : configured ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <a href="/api/auth/google" className="btn btn-primary">
            Connect with Google to scan
          </a>
          <p className="text-meta text-muted">
            A report needs your own account, so nothing is read until you connect it. Access is
            read-only and can be disconnected at any time.
          </p>
        </div>
      ) : (
        <p className="max-w-prose text-meta text-muted">
          Sign-in is switched off on this deployment, so no scan can run here. When it is configured,
          it asks for read-only access to your own library and nothing else.
        </p>
      )}

      {scanning && (
        <div className="mt-8">
          <ScanAnimation />
        </div>
      )}

      {state.status === 'reconnect' && (
        <div className="mt-8 rounded-tile border border-vermilion bg-tint px-6 py-7 sm:px-8" role="alert">
          <p className="eyebrow text-vermilion-ink">Connection needed</p>
          <p className="mt-2 max-w-prose text-meta text-ink-2">
            Your Google connection is no longer usable, so nothing was read from your account. Connect
            again to run the scan.
          </p>
          <a href="/api/auth/google" className="btn btn-primary mt-5">
            Connect with Google
          </a>
        </div>
      )}

      {state.status === 'error' && (
        <div className="mt-8 rounded-tile border border-vermilion bg-tint px-6 py-7 sm:px-8" role="alert">
          <p className="eyebrow text-vermilion-ink">Scan stopped</p>
          <p className="mt-2 max-w-prose text-meta text-ink-2">
            Nothing was read. Your shelf is safe. {state.message}
          </p>
          <button type="button" className="btn btn-ghost mt-5" onClick={() => void scan()}>
            Try again
          </button>
        </div>
      )}

      {state.status === 'ready' && (
        <div className="mt-10">
          <ReportDashboard
            payload={state.payload}
            shareId={state.shareId}
            shareUrl={state.shareUrl}
            name={state.name}
            picture={state.picture}
          />
        </div>
      )}
    </div>
  );
}
