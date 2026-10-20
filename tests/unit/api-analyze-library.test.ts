/**
 * The live report endpoint: session handling, the cache, and what may never cross the wire.
 *
 * The YouTube adapter is mocked because its own suite covers it; these assertions are about the
 * route's decisions — which status a session state maps to, whether a cookie is re-set or cleared,
 * and whether a repeat request inside the cache window spends a provider call. The token endpoint is
 * the real one, driven through a stubbed global fetch, so the refresh path exercised here is the
 * shipped one. Nothing here fabricates a successful Google response: every stubbed answer is one the
 * assertions describe.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../../app/api/analyze/library/route';
import { analyze } from '../../src/lib/analysis/index';
import { SESSION_COOKIE_NAME, sealSession } from '../../src/lib/auth/session';
import { resetLibraryReportCache } from '../../src/lib/report/library';
import { resetShareStore } from '../../src/lib/share/store';
import type { RawActivity } from '../../src/lib/analysis/types';
import type { ReportPayload } from '../../src/lib/report/payload';
import { collectActivity } from '../../src/lib/youtube/adapt';
import { FIXTURES_BY_NAME } from '../fixtures/synthetic';

vi.mock('@/lib/youtube/adapt', () => ({ collectActivity: vi.fn() }));

const collect = vi.mocked(collectActivity);

const ENV_KEYS = ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'AUTH_SECRET', 'BASE_URL'] as const;
const GEMINI_KEY = 'GEMINI_API_KEY';
const SECRET = 'test-secret-that-is-never-used-anywhere-real';

/** Distinctive, so a leak into a response body or a cache key would be unmistakable. */
const ACCESS_TOKEN = 'fake-access-token-AAAA';
const REFRESH_TOKEN = 'fake-refresh-token-BBBB';
const RENEWED_TOKEN = 'fake-renewed-access-token-CCCC';

const HOUR = 3_600_000;
const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;
let tokenRequests: string[] = [];

beforeEach(() => {
  for (const key of [...ENV_KEYS, GEMINI_KEY]) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  tokenRequests = [];
  resetLibraryReportCache();
  resetShareStore();
  collect.mockReset();
});

afterEach(() => {
  for (const key of [...ENV_KEYS, GEMINI_KEY]) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
    delete saved[key];
  }
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
});

function configure(): void {
  process.env['GOOGLE_OAUTH_CLIENT_ID'] = 'client-id';
  process.env['GOOGLE_OAUTH_CLIENT_SECRET'] = 'client-secret';
  process.env['AUTH_SECRET'] = SECRET;
}

/** The token endpoint, and only it: the YouTube client is mocked away. */
function answerToken(status: number, body: unknown): void {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    tokenRequests.push(String(input));
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

function cookieFor(expiresAt: number, refreshToken: string | null = REFRESH_TOKEN): string {
  return sealSession(
    { accessToken: ACCESS_TOKEN, refreshToken, expiresAt, scope: SCOPE, name: null, picture: null },
    SECRET,
  );
}

function activity(overrides: Partial<RawActivity> = {}): RawActivity {
  return { ...FIXTURES_BY_NAME.sparse.activity, ...overrides };
}

function unavailableActivity(): RawActivity {
  return activity({
    sources: FIXTURES_BY_NAME.sparse.activity.sources.map((source) => ({
      ...source,
      status: 'unavailable' as const,
      itemCount: 0,
    })),
  });
}

function post(cookie?: string, query = ''): Promise<Response> {
  return POST(
    new NextRequest(`http://localhost:3000/api/analyze/library${query}`, {
      method: 'POST',
      headers: cookie === undefined ? {} : { cookie: `${SESSION_COOKIE_NAME}=${cookie}` },
    }),
  );
}

describe('POST /api/analyze/library', () => {
  it('answers 503 without touching Google when sign-in is not configured', async () => {
    answerToken(200, { access_token: RENEWED_TOKEN, expires_in: 3600 });
    collect.mockResolvedValue({ activity: activity(), warnings: [] });

    const response = await post(cookieFor(Date.now() + HOUR));

    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('auth-not-configured');
    expect(tokenRequests).toEqual([]);
    expect(collect).not.toHaveBeenCalled();
  });

  it('sends a visitor with no cookie back to the landing page for a connection', async () => {
    configure();

    const response = await post();

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('auth=required');
    expect(collect).not.toHaveBeenCalled();
  });

  it('treats an unopenable cookie as signed out and never touches Google', async () => {
    configure();
    answerToken(200, { access_token: RENEWED_TOKEN, expires_in: 3600 });
    collect.mockResolvedValue({ activity: activity(), warnings: [] });

    const response = await post('not-a-session');

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('auth=required');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(collect).not.toHaveBeenCalled();
    expect(tokenRequests).toEqual([]);
  });

  it('treats a revoked grant as a reconnect, and clears the dead cookie', async () => {
    configure();
    answerToken(401, { error: 'invalid_grant' });

    const response = await post(cookieFor(Date.now() - HOUR));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('auth=reconnect-required');
    const cleared = response.headers.get('set-cookie') ?? '';
    expect(cleared).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(cleared).not.toMatch(new RegExp(`${SESSION_COOKIE_NAME}=[A-Za-z0-9]`));
    expect(collect).not.toHaveBeenCalled();
  });

  it('asks for a retry, and keeps the cookie, when the token endpoint is merely unreachable', async () => {
    configure();
    answerToken(500, { error: 'server_error' });

    const response = await post(cookieFor(Date.now() - HOUR));

    expect(response.status).toBe(503);
    // The connection is intact: signing the visitor out over a provider hiccup would be a lie.
    expect(response.headers.get('set-cookie')).toBeNull();
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('auth-temporarily-unavailable');
    expect(collect).not.toHaveBeenCalled();
  });

  it('gives the share link an absolute origin taken from BASE_URL, not the request host', async () => {
    configure();
    process.env['BASE_URL'] = 'https://roast.example';
    collect.mockResolvedValue({ activity: activity(), warnings: [] });

    const response = await post(cookieFor(Date.now() + HOUR), '?timeZone=UTC');

    expect(response.status).toBe(200);
    const { shareId, shareUrl } = (await response.json()) as {
      shareId: string | null;
      shareUrl: string | null;
    };
    expect(shareId).not.toBeNull();
    expect(shareUrl).toBe(`https://roast.example/share/${shareId}`);
  });

  it('renders the live report and re-sets the cookie after a successful refresh', async () => {
    configure();
    answerToken(200, { access_token: RENEWED_TOKEN, expires_in: 3600 });
    collect.mockResolvedValue({ activity: activity(), warnings: [] });

    const response = await post(cookieFor(Date.now() - HOUR));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');

    // The renewed token is the one that was used, not the stale one.
    expect(collect).toHaveBeenCalledWith({ accessToken: RENEWED_TOKEN });

    const { payload } = (await response.json()) as {
      payload: ReportPayload;
      shareId: string | null;
    };
    expect(payload.demo.fixture).toBe('live');
    expect(payload.demo.provenance).toBe('live');
    expect(payload.counts.total).toBeGreaterThan(0);
    expect(JSON.stringify(payload)).not.toContain(RENEWED_TOKEN);
    expect(JSON.stringify(payload)).not.toContain(REFRESH_TOKEN);
  });

  it('carries the adapter warnings into the payload the reader sees', async () => {
    configure();
    collect.mockResolvedValue({
      activity: activity(),
      warnings: [
        {
          code: 'likes-missing-metadata',
          message: 'Two liked videos were not described by YouTube and were left out.',
          affected: 2,
        },
      ],
    });

    const response = await post(cookieFor(Date.now() + HOUR));

    const { payload } = (await response.json()) as {
      payload: ReportPayload;
      shareId: string | null;
    };
    expect(response.status).toBe(200);
    expect(payload.warnings.map((warning) => warning.code)).toContain('likes-missing-metadata');
  });

  it('refuses to render a report when every source came back unavailable', async () => {
    configure();
    collect.mockResolvedValue({ activity: unavailableActivity(), warnings: [] });

    const response = await post(cookieFor(Date.now() + HOUR));

    expect(response.status).toBe(502);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('library-unavailable');
    expect(Object.keys(body)).toEqual(['error']);
    expect(JSON.stringify(body)).not.toContain('sources');
  });

  it('reads the library once for two requests inside the cache window', async () => {
    configure();
    collect.mockResolvedValue({ activity: activity(), warnings: [] });
    const cookie = cookieFor(Date.now() + HOUR);

    const first = await post(cookie);
    const second = await post(cookie);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(collect).toHaveBeenCalledTimes(1);
    const firstBody = await first.json();
    const secondBody = await second.json();
    expect(secondBody.payload).toEqual(firstBody.payload);
    // Same report → same link: the share store keys entries by payload digest,
    // so a cached repeat reuses the share id instead of minting a new one.
    expect(secondBody.shareId).toEqual(firstBody.shareId);
  });

  it('re-fetches when the time zone changes inside the cache window', async () => {
    configure();
    collect.mockResolvedValue({ activity: activity(), warnings: [] });
    const cookie = cookieFor(Date.now() + HOUR);

    const first = await post(cookie, '?timeZone=UTC');
    const second = await post(cookie, '?timeZone=America/New_York');

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(collect).toHaveBeenCalledTimes(2);
  });

  it('ignores the request body, so a caller cannot feed records in or name an account', async () => {
    configure();
    // The session's own library, which is the only thing this route may ever read.
    const own = activity();
    collect.mockResolvedValue({ activity: own, warnings: [] });

    const smuggled = FIXTURES_BY_NAME.rankedMenace.activity;
    const response = await POST(
      new NextRequest('http://localhost:3000/api/analyze/library', {
        method: 'POST',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${cookieFor(Date.now() + HOUR)}` },
        body: JSON.stringify({
          activity: smuggled,
          accessToken: 'a-token-of-the-callers-choosing',
          account: 'someone-else',
        }),
      }),
    );

    expect(response.status).toBe(200);
    // The only record source is the session's token, never the body.
    expect(collect).toHaveBeenCalledTimes(1);
    expect(collect).toHaveBeenCalledWith({ accessToken: ACCESS_TOKEN });

    const { payload } = (await response.json()) as {
      payload: ReportPayload;
      shareId: string | null;
    };
    const ownCounts = analyze({ activity: own, timeZone: '' }).signalSet.counts;
    const smuggledCounts = analyze({ activity: smuggled, timeZone: '' }).signalSet.counts;

    // The two libraries really are distinguishable, so the comparison below means something.
    expect(smuggledCounts.total).not.toBe(ownCounts.total);
    expect(payload.counts).toEqual(ownCounts);
    expect(JSON.stringify(payload)).not.toContain('someone-else');
    expect(JSON.stringify(payload)).not.toContain('a-token-of-the-callers-choosing');
  });

  it('treats a structurally valid cookie sealed with a foreign key as signed out', async () => {
    configure();
    const forged = sealSession(
      { accessToken: 'forged-access-token', refreshToken: 'forged-refresh-token', expiresAt: Date.now() + HOUR, scope: SCOPE, name: null, picture: null },
      'a-key-the-attacker-chose',
    );
    collect.mockResolvedValue({ activity: activity(), warnings: [] });

    const response = await post(forged);

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('auth=required');
    expect(collect).not.toHaveBeenCalled();
    // Nothing was renewed either: an unopenable cookie is not a session to refresh.
    expect(tokenRequests).toEqual([]);
  });

  it('never serves one account the report cached for another', async () => {
    configure();
    const other = FIXTURES_BY_NAME.rankedMenace.activity;
    collect
      .mockResolvedValueOnce({ activity: activity(), warnings: [] })
      .mockResolvedValueOnce({ activity: other, warnings: [] });

    const first = await post(cookieFor(Date.now() + HOUR, 'refresh-token-for-the-first-account'));
    const second = await post(cookieFor(Date.now() + HOUR, 'refresh-token-for-the-second-account'));

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(collect).toHaveBeenCalledTimes(2);

    const { payload: firstPayload } = (await first.json()) as {
      payload: ReportPayload;
      shareId: string | null;
    };
    const { payload: secondPayload } = (await second.json()) as {
      payload: ReportPayload;
      shareId: string | null;
    };

    // The two fixtures have different totals, so a shared cache entry would be visible here.
    expect(analyze({ activity: other, timeZone: '' }).signalSet.counts.total).not.toBe(
      analyze({ activity: activity(), timeZone: '' }).signalSet.counts.total,
    );
    expect(firstPayload.counts).toEqual(analyze({ activity: activity(), timeZone: '' }).signalSet.counts);
    expect(secondPayload.counts).toEqual(analyze({ activity: other, timeZone: '' }).signalSet.counts);
  });
});
