/**
 * Ends the session: revoke the grant at Google, then clear the sealed cookie.
 *
 * GET is accepted as well as POST so a plain link works. That is a deliberate trade: a cross-site GET
 * can sign a user out but cannot read anything, and the cookie itself is httpOnly and meaningless to
 * a client. The redirect is 303 so a POST is followed with a GET.
 *
 * The cookie is cleared on every path, and revocation is best effort. It is awaited only so that the
 * request which clears the cookie is also the one that invalidates the token; if Google refuses or
 * the network fails, the user is still signed out here and the token dies at Google when it expires.
 *
 * Runs on the Node.js runtime to match the rest of the auth layer.
 */

import { type NextRequest, NextResponse } from 'next/server';
import { readAuthConfig } from '@/lib/auth/config';
import { endSession } from '@/lib/auth/session-lifecycle';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session';

export const runtime = 'nodejs';

async function signOut(request: NextRequest): Promise<NextResponse> {
  await endSession(request.cookies.get(SESSION_COOKIE_NAME)?.value, readAuthConfig());

  const response = NextResponse.redirect(new URL('/', request.url), 303);
  response.cookies.delete(SESSION_COOKIE_NAME);
  return response;
}

export function GET(request: NextRequest): Promise<NextResponse> {
  return signOut(request);
}

export function POST(request: NextRequest): Promise<NextResponse> {
  return signOut(request);
}
