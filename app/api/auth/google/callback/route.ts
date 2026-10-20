/**
 * The OAuth redirect target: the one place a code is exchanged for tokens.
 *
 * The state parameter is compared to the cookie in constant time before anything else happens, so a
 * code delivered by anyone other than the browser that started the flow is rejected. Both transient
 * cookies are cleared on every path, including the failures — a half-finished attempt must not leave
 * a usable state behind.
 *
 * Failures redirect back to the landing page with an `auth` indicator the UI can read. Nothing here
 * fakes a signed-in session: without a token from Google, no session cookie is set. The failure
 * reasons name the failure, never the credential.
 *
 * Runs on the Node.js runtime because the session cookie is sealed with node:crypto.
 */

import { type NextRequest, NextResponse } from 'next/server';
import { authOrigin, readAuthConfig, AUTH_SCOPES } from '@/lib/auth/config';
import {
  OAUTH_STATE_COOKIE,
  OAUTH_VERIFIER_COOKIE,
  exchangeCode,
  grantedScopeIsWithin,
  stateMatches,
} from '@/lib/auth/oauth';
import { SESSION_COOKIE_NAME, sealSession, sessionCookieOptions } from '@/lib/auth/session';

export const runtime = 'nodejs';

const NOT_CONFIGURED =
  'Google sign-in is not configured on this deployment: GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and AUTH_SECRET are not all set.';

/** Only a short provider code ever reaches the query string; anything else is replaced. */
function safeReason(value: string): string {
  return /^[A-Za-z0-9_-]{1,40}$/.test(value) ? value : 'unknown';
}

function clearing(response: NextResponse): NextResponse {
  response.cookies.delete(OAUTH_STATE_COOKIE);
  response.cookies.delete(OAUTH_VERIFIER_COOKIE);
  return response;
}

function rejected(request: NextRequest, code: string, message: string): NextResponse {
  return clearing(NextResponse.json({ error: { code, message } }, { status: 400 }));
}

function backToLanding(request: NextRequest, indicator: string, reason: string): NextResponse {
  const target = new URL('/', authOrigin());
  target.searchParams.set('auth', indicator);
  target.searchParams.set('reason', safeReason(reason));
  return clearing(NextResponse.redirect(target));
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const config = readAuthConfig();
  if (config === null) {
    return clearing(
      NextResponse.json({ error: { code: 'auth-not-configured', message: NOT_CONFIGURED } }, { status: 503 }),
    );
  }

  const search = request.nextUrl.searchParams;
  const code = search.get('code');
  const state = search.get('state');
  const providerError = search.get('error');
  const cookieState = request.cookies.get(OAUTH_STATE_COOKIE)?.value ?? null;
  const verifier = request.cookies.get(OAUTH_VERIFIER_COOKIE)?.value ?? null;

  if (cookieState === null || verifier === null) {
    return rejected(
      request,
      'missing-flow-cookie',
      'This sign-in attempt has no matching state cookie, so it cannot be verified. Start again from the sign-in link.',
    );
  }

  if (state === null || !stateMatches(state, cookieState)) {
    return rejected(
      request,
      'state-mismatch',
      'The state parameter did not match the cookie this browser started with. The attempt was rejected.',
    );
  }

  // Checked after the state, so only the browser that started a real flow can report a denial.
  if (providerError !== null) {
    return backToLanding(request, 'denied', providerError);
  }

  if (code === null || code.length === 0) {
    return rejected(request, 'missing-code', 'Google returned no authorization code.');
  }

  const result = await exchangeCode({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
    code,
    verifier,
  });

  if (result.kind === 'success') {
    // grantedScopeIsWithin is a superset check: extra previously granted scopes (include_granted_scopes)
    // are fine, but if anything we ASKED for is missing — consent screens let the visitor uncheck —
    // the report cannot run, so the consent is turned away and the reason says which side failed.
    if (!grantedScopeIsWithin(AUTH_SCOPES, result.scope)) {
      return backToLanding(request, 'scope-rejected', 'requested-scope-missing');
    }

    // Fetch the visitor's Google profile so shareable cards can show their name and picture.
    let name: string | null = null;
    let picture: string | null = null;
    try {
      const profile = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${result.accessToken}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      });
      if (profile.ok) {
        const data = (await profile.json()) as { name?: unknown; picture?: unknown };
        if (typeof data.name === 'string') name = data.name;
        if (typeof data.picture === 'string') picture = data.picture;
      }
    } catch {
      // Profile is a nicety, not a requirement: a failed fetch leaves name/picture as null.
    }

    const response = clearing(NextResponse.redirect(new URL('/', authOrigin())));
    response.cookies.set({
      ...sessionCookieOptions(),
      name: SESSION_COOKIE_NAME,
      value: sealSession(
        {
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
          expiresAt: result.expiresAt,
          scope: result.scope,
          name,
          picture,
        },
        config.secret,
      ),
    });
    return response;
  }

  // Neither branch sets a session: the provider issued no usable token, so the user is not signed in.
  return result.kind === 'reconnect-required'
    ? backToLanding(request, 'reconnect-required', result.reason)
    : backToLanding(request, 'temporarily-unavailable', result.reason);
}
