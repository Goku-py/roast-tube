/**
 * Ends the session: revoke the grant at Google, then clear the sealed cookie.
 *
 * POST only: signing out is a server-side state change and must not be reachable through a top-level
 * GET navigation (or a prefetched/link-triggered GET). GET answers 405 without touching anything.
 *
 * The cookie is cleared on every path, and revocation is best effort. It is awaited only so that the
 * request which clears the cookie is also the one that invalidates the token; if Google refuses or
 * the network fails, the user is still signed out here and the token dies at Google when it expires.
 *
 * Runs on the Node.js runtime to match the rest of the auth layer.
 */

import { type NextRequest, NextResponse } from 'next/server';
import { authOrigin, readAuthConfig } from '@/lib/auth/config';
import { endSession } from '@/lib/auth/session-lifecycle';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session';

export const runtime = 'nodejs';

export function GET(_request: NextRequest): NextResponse {
  return new NextResponse(null, { status: 405 });
}

async function signOut(request: NextRequest): Promise<NextResponse> {
  await endSession(request.cookies.get(SESSION_COOKIE_NAME)?.value, readAuthConfig());

  const response = NextResponse.redirect(new URL('/', authOrigin()), 303);
  response.cookies.delete(SESSION_COOKIE_NAME);
  return response;
}

export function POST(request: NextRequest): Promise<NextResponse> {
  return signOut(request);
}
