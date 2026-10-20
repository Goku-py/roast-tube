/**
 * The live report endpoint.
 *
 * The visitor's own library, read with the token inside their session cookie and never with anything
 * the caller sends: there is no request body, so no caller can feed records into the pipeline or ask
 * for another account. This is also the first caller `ensureFreshSession` has ever had, which is what
 * that module was written for.
 *
 * Two rules drive the mapping below:
 *   - a transient provider failure must never sign anyone out, so `'unavailable'` leaves the cookie
 *     alone and asks for a retry;
 *   - a failed read must never render as an empty library, so when every source came back
 *     `'unavailable'` this answers with an error instead of a report.
 *
 * Every error body is our own copy. No provider error, status or token reaches the browser.
 * Runs on the Node.js runtime because the session cookie is unsealed with node:crypto and the AI
 * layer talks to the Gemini SDK.
 */

import { type NextRequest, NextResponse } from 'next/server';
import { authOrigin, readAuthConfig } from '@/lib/auth/config';
import { SESSION_COOKIE_NAME, sessionCookieOptions } from '@/lib/auth/session';
import { ensureFreshSession } from '@/lib/auth/session-lifecycle';
import { cacheKeyFor, cachedLibraryReport, runLibraryReport } from '@/lib/report/library';
import { collectActivity } from '@/lib/youtube/adapt';
import { consumeRateLimit, createShare } from '@/lib/share/store';

export const runtime = 'nodejs';

const NOT_CONFIGURED =
  'Google sign-in is not configured on this deployment: GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and AUTH_SECRET are not all set. No request was sent to Google.';

const TEMPORARILY_UNAVAILABLE =
  'Google could not be reached to renew this session, so nothing was read. The connection is still in place — try again in a moment.';

const ALL_SOURCES_UNAVAILABLE =
  'Every YouTube collection came back unavailable, so there is nothing trustworthy to report. Nothing is shown rather than an empty library you do not have.';

const REPORT_FAILED = 'The report could not be generated. Please try again.';

const RATE_LIMITED =
  'That is a lot of scans in ten minutes. Wait a moment, then try again — the report is cached for the next visit.';

function problem(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

/** Re-sets the cookie only when the session was actually renewed; `null` means leave it alone. */
function withRefreshedSession(response: NextResponse, cookie: string | null): NextResponse {
  if (cookie !== null) {
    response.cookies.set({
      ...sessionCookieOptions(),
      name: SESSION_COOKIE_NAME,
      value: cookie,
    });
  }
  return response;
}

function report(
  payload: unknown,
  cookie: string | null,
  shareId: string | null,
  name: string | null,
  picture: string | null,
): NextResponse {
  // The share link's origin comes from `authOrigin`, which trusts the configured BASE_URL and never
  // a request header, so a spoofed Host cannot hand out share URLs on an attacker origin.
  const shareUrl = shareId === null ? null : new URL(`/share/${shareId}`, authOrigin()).href;
  // no-store: a report is read per request and must not be cached by an intermediary.
  return withRefreshedSession(
    NextResponse.json(
      { payload, shareId, shareUrl, name, picture },
      { status: 200, headers: { 'cache-control': 'no-store' } },
    ),
    cookie,
  );
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const config = readAuthConfig();
  if (config === null) return problem(503, 'auth-not-configured', NOT_CONFIGURED);

  const cookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const state = await ensureFreshSession(cookie, config);

  if (state.kind === 'signed-out') {
    return NextResponse.redirect(new URL('/scan?auth=required', request.url));
  }
  if (state.kind === 'reconnect-required') {
    // The grant is gone, so the dead cookie goes with it rather than failing again on every visit.
    const response = NextResponse.redirect(new URL('/scan?auth=reconnect-required', request.url));
    response.cookies.delete(SESSION_COOKIE_NAME);
    return response;
  }
  if (state.kind === 'unavailable') {
    return problem(503, 'auth-temporarily-unavailable', TEMPORARILY_UNAVAILABLE);
  }

  // Six scans per ten minutes per account. A normal visit never gets close (the 24h report cache
  // answers repeat scans without a provider call); a loop does. Keyed on the token fingerprint rather
  // than the cookie, so a session refresh does not reset the bucket.
  const allowed = await consumeRateLimit(cacheKeyFor(state.session, 'scan-rate'), 6, 600);
  if (!allowed) return problem(429, 'rate-limited', RATE_LIMITED);

  // The visitor's timezone is a request-level detail; when it is missing or unknown the analysis
  // layer falls back to UTC and says so in `invalid-time-zone` rather than this route guessing.
  const timeZone = request.nextUrl.searchParams.get('timeZone') ?? '';

  const cacheKey = cacheKeyFor(state.session, timeZone);
  const cached = cachedLibraryReport(cacheKey);
  if (cached !== null) {
    const shareId = await createShare(cached, state.session.name, state.session.picture);
    return report(cached, state.cookie, shareId, state.session.name, state.session.picture);
  }

  try {
    const collected = await collectActivity({ accessToken: state.session.accessToken });

    if (collected.activity.sources.every((source) => source.status === 'unavailable')) {
      return problem(502, 'library-unavailable', ALL_SOURCES_UNAVAILABLE);
    }

    const payload = await runLibraryReport(collected.activity, timeZone, {
      cacheKey,
      warnings: collected.warnings,
    });
    const shareId = await createShare(payload, state.session.name, state.session.picture);
    return report(payload, state.cookie, shareId, state.session.name, state.session.picture);
  } catch {
    // Unreachable in practice — the adapter never throws and `generateRoast` always resolves — so the
    // message stays generic rather than risking a provider error on its way to the browser.
    return problem(503, 'report-failed', REPORT_FAILED);
  }
}
