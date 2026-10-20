/**
 * Creates a shareable entry for a finished report.
 *
 * The client sends the report payload it received from `/api/analyze/library`; this route re-checks
 * it with the strict payload schema (so nothing wider than what the server built is ever stored),
 * takes the visitor's name and picture from their own session cookie (httpOnly, never exposed to
 * the browser) and returns a shareId the client uses to build the share link.
 *
 * Answers, in order:
 *  - `503 auth-not-configured` — sign-in is not configured on this deployment.
 *  - `401 auth-required` — no cookie, or an unopenable or expired one (checked with `readSession`,
 *    the page-level convention that refuses a dead access token).
 *  - `413 body-too-large` — the body is over the size cap, before any parsing.
 *  - `400 malformed-body` — the body is not JSON.
 *  - `400 invalid-payload` — the payload does not match the schema (a Zod issue summary, never a
 *    provider string).
 *  - `200 {shareId}` — identical payloads share ids; see the share store.
 *
 * Runs on Node.js because the session cookie is unsealed with node:crypto.
 */

import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { readAuthConfig } from '@/lib/auth/config';
import { SESSION_COOKIE_NAME, readSession } from '@/lib/auth/session';
import { ReportPayloadSchema } from '@/lib/report/payload';
import { createShare } from '@/lib/share/store';

export const runtime = 'nodejs';

/** A report payload is a few KB; anything larger is a mistake or abuse and is rejected unread. */
const MAX_BODY_BYTES = 64 * 1024;

function jsonError(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

/** Self-authored summary: our schema's messages, path-first, capped — no echoing the raw body. */
function issueSummary(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.length > 0 ? issue.path.join('.') : '(root)'}: ${issue.message}`)
    .join('; ');
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const config = readAuthConfig();
  if (config === null) {
    return jsonError(503, 'auth-not-configured', 'Sign-in is not configured on this deployment.');
  }

  // Auth first: a signed-out caller's body is never even read. The name and picture live inside the
  // sealed cookie; `readSession` (with the expiry check) is the one session-reading convention.
  const cookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = readSession(cookie, config.secret);
  if (session === null) {
    return jsonError(401, 'auth-required', 'Sign in to share your roast.');
  }

  const text = await request.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
    return jsonError(413, 'body-too-large', 'The report is too large to share. Start a new scan.');
  }

  let body: unknown;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    return jsonError(400, 'malformed-body', 'Request body must be JSON.');
  }

  const envelope = z.strictObject({ payload: ReportPayloadSchema }).safeParse(body);
  if (!envelope.success) {
    return jsonError(
      400,
      'invalid-payload',
      'The report payload did not match the expected shape: ' + issueSummary(envelope.error),
    );
  }

  const shareId = await createShare(envelope.data.payload, session.name, session.picture);
  return NextResponse.json({ shareId });
}
