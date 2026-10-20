/**
 * The share endpoint and the store it writes to.
 *
 * The route is exercised through its exported `POST`, exactly like the analyze route's suite: real
 * session cookies sealed with the test secret, and the store is the real in-memory one, reset
 * between tests. The payload fixtures are built through the production pipeline (analyze + template
 * roast) so a "valid" case here is valid for the same reason the report page is.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../../app/api/share/route';
import { SESSION_COOKIE_NAME, sealSession } from '../../src/lib/auth/session';
import { createShare, getShare, resetShareStore } from '../../src/lib/share/store';
import { analyze } from '../../src/lib/analysis/index';
import { renderTemplateRoast } from '../../src/lib/ai/template';
import { buildReportPayload } from '../../src/lib/report/payload';
import type { DemoLabel, ReportPayload, ShareCardData } from '../../src/lib/report/payload';
import { FIXTURES_BY_NAME } from '../fixtures/synthetic';
import type { SyntheticFixture } from '../fixtures/synthetic';

const ENV_KEYS = ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'AUTH_SECRET'] as const;
const SECRET = 'test-secret-that-is-never-used-anywhere-real';
const HOUR = 3_600_000;
const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const NAME = 'Pratik the Tester';
const PICTURE = 'https://lh3.googleusercontent.com/a/test-picture';

const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  resetShareStore();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
    delete saved[key];
  }
  vi.useRealTimers();
});

function configure(): void {
  process.env['GOOGLE_OAUTH_CLIENT_ID'] = 'client-id';
  process.env['GOOGLE_OAUTH_CLIENT_SECRET'] = 'client-secret';
  process.env['AUTH_SECRET'] = SECRET;
}

function cookieFor(expiresAt: number, name: string | null = NAME, picture: string | null = PICTURE): string {
  return sealSession(
    { accessToken: 'fake-access-token', refreshToken: null, expiresAt, scope: SCOPE, name, picture },
    SECRET,
  );
}

const demoLabel = (fixture: SyntheticFixture): DemoLabel => ({
  fixture: fixture.name,
  label: fixture.name,
  blurb: 'test blurb',
  provenance: 'synthetic',
  note: fixture.notes,
});

function payloadFor(fixture: SyntheticFixture): ReportPayload {
  const analysis = analyze({ activity: fixture.activity, timeZone: fixture.timeZone });
  return buildReportPayload(analysis, renderTemplateRoast(analysis), demoLabel(fixture));
}

function cardFor(payload: ReportPayload): ShareCardData {
  return {
    score: payload.score,
    headline: payload.roast.headline.text,
    archetype: { id: payload.archetype.id, label: payload.archetype.label },
  };
}

function post(
  body?: string,
  cookie: string | null = cookieFor(Date.now() + HOUR),
): Promise<Response> {
  return POST(
    new NextRequest('http://localhost:3000/api/share', {
      method: 'POST',
      headers: cookie === null ? {} : { cookie: `${SESSION_COOKIE_NAME}=${cookie}` },
      ...(body === undefined ? {} : { body }),
    }),
  );
}

describe('POST /api/share', () => {
  it('answers 503 auth-not-configured when sign-in is unset', async () => {
    const response = await post(JSON.stringify({ payload: payloadFor(FIXTURES_BY_NAME.sparse) }));

    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('auth-not-configured');
  });

  it('answers 401 without reading the body when there is no session cookie', async () => {
    configure();

    const response = await post(undefined, null);

    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('auth-required');
    expect(body.error.message).toContain('Sign in');
  });

  it('answers 401 for an unopenable cookie and for an expired one', async () => {
    configure();

    const forged = await post('{}', 'not-a-session');
    const expired = await post('{}', cookieFor(Date.now() - HOUR));

    expect(forged.status).toBe(401);
    expect(expired.status).toBe(401);
    expect(((await expired.json()) as { error: { code: string } }).error.code).toBe('auth-required');
  });

  it('answers 400 malformed-body for a body that is not JSON', async () => {
    configure();

    const response = await post('not json at all');

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('malformed-body');
  });

  it('answers 413 before parsing when the body is over the 64 KB cap', async () => {
    configure();

    const response = await post('x'.repeat(64 * 1024 + 1));

    expect(response.status).toBe(413);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('body-too-large');
  });

  it('answers 400 with a Zod issue summary for a missing, null or wrong-typed payload', async () => {
    configure();

    for (const raw of ['{}', '{"payload":null}', '{"payload":5}']) {
      const response = await post(raw);
      const body = (await response.json()) as { error: { code: string; message: string } };

      expect(response.status).toBe(400);
      expect(body.error.code).toBe('invalid-payload');
      expect(body.error.message).toContain('payload:');
      // Self-authored copy only: whatever the client sent is not echoed back.
      expect(body.error.message).not.toContain('SECRET_MARKER');
    }
  });

  it('accepts a real pipeline payload and serves the card projection on the share page path', async () => {
    configure();
    const payload = payloadFor(FIXTURES_BY_NAME.sparse);

    const response = await post(JSON.stringify({ payload }));

    expect(response.status).toBe(200);
    const { shareId } = (await response.json()) as { shareId: string };
    expect(shareId).toMatch(/^[0-9a-f]{64}$/);

    const share = await getShare(shareId);
    expect(share).toEqual({ card: cardFor(payload), name: NAME, picture: PICTURE, expiresAt: expect.any(Number) });
    // Only the card is stored: the roast detail beyond the headline never reaches the store.
    expect(JSON.stringify(share)).not.toContain('roastLines');
  });

  it('rejects a payload with an extra unknown field (strict, no widening)', async () => {
    configure();
    const payload = payloadFor(FIXTURES_BY_NAME.sparse);

    const response = await post(
      JSON.stringify({ payload: { ...payload, adversarialExtra: 'PROVIDER_ERROR_SECRET' } }),
    );

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { message: string } };
    // Zod reports unrecognized keys in the message; the client's key name is quoted, its value never is.
    expect(body.error.message).toContain('"adversarialExtra"');
    expect(body.error.message).not.toContain('PROVIDER_ERROR_SECRET');
  });

  it('rejects a score outside the 0–100 range', async () => {
    configure();
    const payload = payloadFor(FIXTURES_BY_NAME.sparse);

    for (const score of [101, -1]) {
      const response = await post(JSON.stringify({ payload: { ...payload, score } }));
      const body = (await response.json()) as { error: { message: string } };

      expect(response.status).toBe(400);
      expect(body.error.message).toContain('payload.score');
    }
  });

  it('returns the same shareId for the same payload and a new one for a changed payload', async () => {
    configure();
    const payload = payloadFor(FIXTURES_BY_NAME.sparse);

    const first = await post(JSON.stringify({ payload }));
    const second = await post(JSON.stringify({ payload }));
    const changed = await post(
      JSON.stringify({ payload: { ...payload, generatedAt: '2025-08-02T00:00:00.000Z' } }),
    );

    const firstId = ((await first.json()) as { shareId: string }).shareId;
    const secondId = ((await second.json()) as { shareId: string }).shareId;
    const changedId = ((await changed.json()) as { shareId: string }).shareId;

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(secondId).toBe(firstId);
    expect(changedId).not.toBe(firstId);
  });
});

describe('the share store', () => {
  it('gives an expired entry a clean recreation: same id, fresh card and identity', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-08-01T00:00:00.000Z'));
    const payload = payloadFor(FIXTURES_BY_NAME.sparse);

    const shareId = await createShare(payload, NAME, PICTURE);

    vi.setSystemTime(new Date('2025-08-02T01:00:00.000Z'));
    expect(await getShare(shareId)).toBeNull();

    const recreated = await createShare(payload, 'Someone Else', null);

    expect(recreated).toBe(shareId);
    expect((await getShare(shareId))?.name).toBe('Someone Else');
    expect((await getShare(shareId))?.card).toEqual(cardFor(payload));
  });

  it('evicts the oldest entry first at the 200 cap', async () => {
    const ids: string[] = [];
    const at = (index: number): ReportPayload => {
      const payload = payloadFor(FIXTURES_BY_NAME.sparse);
      return { ...payload, generatedAt: `2025-08-01T00:00:00.${String(index).padStart(3, '0')}Z` };
    };

    for (let index = 0; index < 200; index += 1) ids.push(await createShare(at(index), null, null));
    expect(await getShare(ids[0] ?? '')).not.toBeNull();

    const newest = await createShare(at(200), null, null);

    expect(await getShare(ids[0] ?? '')).toBeNull();
    expect(await getShare(ids[1] ?? '')).not.toBeNull();
    expect(await getShare(newest)).not.toBeNull();
  });
});
