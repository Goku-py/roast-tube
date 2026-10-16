/**
 * The analysis endpoint.
 *
 * Input is a demo fixture key and nothing else: the server owns the data, so a caller cannot feed
 * arbitrary records into the pipeline, and there is no path here that touches YouTube or a database.
 * Errors are answered with our own copy — a provider error never reaches the browser.
 *
 * Runs on the Node.js runtime because the AI layer talks to the Gemini SDK, which is server-only.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { demoKeys, getDemoFixture, runDemoReport } from '@/lib/report/demo';

export const runtime = 'nodejs';

const requestSchema = z.strictObject({
  fixture: z.string().min(1).max(64),
});

function problem(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: Request): Promise<NextResponse> {
  const expected = demoKeys().join(', ');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return problem(400, 'invalid-body', `The request body must be JSON shaped like {"fixture":"..."}. Available: ${expected}.`);
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return problem(400, 'invalid-input', `Send exactly one field, "fixture", as a string. Available: ${expected}.`);
  }

  const fixture = getDemoFixture(parsed.data.fixture);
  if (fixture === null) {
    return problem(404, 'unknown-fixture', `"${parsed.data.fixture}" is not a demo library. Available: ${expected}.`);
  }

  try {
    const payload = await runDemoReport(fixture);
    // no-store: a report is generated per request and must not be cached by an intermediary.
    return NextResponse.json(payload, { status: 200, headers: { 'cache-control': 'no-store' } });
  } catch {
    // Unreachable in practice (analyze is total and generateRoast always resolves), so the message
    // stays generic rather than risking a provider error on its way to the browser.
    return problem(500, 'report-failed', 'The report could not be generated. Please try another demo library.');
  }
}
