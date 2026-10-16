/**
 * Starts the Google sign-in flow.
 *
 * When no credentials are configured — the state of every environment this repository has run in —
 * this answers 503 and sends nothing to Google. It never redirects to a provider it is not
 * configured to talk to, and it never pretends a sign-in succeeded.
 *
 * Runs on the Node.js runtime because sealing a session uses node:crypto.
 */

import { NextResponse } from 'next/server';
import { isProductionRuntime, readAuthConfig } from '@/lib/auth/config';
import {
  OAUTH_STATE_COOKIE,
  OAUTH_TRANSIENT_COOKIE_MAX_AGE,
  OAUTH_VERIFIER_COOKIE,
  buildAuthorizeUrl,
  createPkce,
  createState,
} from '@/lib/auth/oauth';

export const runtime = 'nodejs';

const NOT_CONFIGURED =
  'Google sign-in is not configured on this deployment: GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and AUTH_SECRET are not all set. No request was sent to Google.';

export function GET(): NextResponse {
  const config = readAuthConfig();
  if (config === null) {
    return NextResponse.json({ error: { code: 'auth-not-configured', message: NOT_CONFIGURED } }, { status: 503 });
  }

  const { verifier, challenge } = createPkce();
  const state = createState();

  const response = NextResponse.redirect(
    buildAuthorizeUrl({
      clientId: config.clientId,
      redirectUri: config.redirectUri,
      state,
      challenge,
    }),
  );

  // The state and the verifier live only in httpOnly cookies, and both expire with the attempt.
  const options = {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: isProductionRuntime(),
    maxAge: OAUTH_TRANSIENT_COOKIE_MAX_AGE,
  };
  response.cookies.set({ ...options, name: OAUTH_STATE_COOKIE, value: state });
  response.cookies.set({ ...options, name: OAUTH_VERIFIER_COOKIE, value: verifier });

  return response;
}
