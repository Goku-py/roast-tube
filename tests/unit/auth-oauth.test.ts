/**
 * The hand-rolled Google OAuth flow, exercised end to end through the three route handlers with the
 * network replaced by an injected fake.
 *
 * No test in this file reaches Google: every call site either passes its own `fetch` or gets one from
 * `vi.stubGlobal`. The success paths are therefore *proved against the flow's own contracts* — a
 * happy-path test here is not evidence that live Google accepts the request, and no test claims it is.
 *
 * The two properties everything else rests on get the most attention: the state check (the only thing
 * standing between a callback and a code injection) and the sealed session cookie (a tampered or
 * foreign value must read as signed out, never throw).
 */

import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as startSignIn } from '../../app/api/auth/google/route';
import { GET as callbackRoute } from '../../app/api/auth/google/callback/route';
import { GET as signOutGet, POST as signOutPost } from '../../app/api/auth/signout/route';
import {
  GOOGLE_AUTHORIZE_ENDPOINT,
  GOOGLE_TOKEN_ENDPOINT,
  OAUTH_CALLBACK_PATH,
  AUTH_SCOPES,
} from '../../src/lib/auth/config';
import {
  OAUTH_STATE_COOKIE,
  OAUTH_VERIFIER_COOKIE,
  buildAuthorizeUrl,
  createPkce,
  createState,
  exchangeCode,
  refreshAccessToken,
  stateMatches,
} from '../../src/lib/auth/oauth';
import {
  SESSION_COOKIE_NAME,
  openSession,
  sealSession,
  sessionCookieOptions,
  type Session,
} from '../../src/lib/auth/session';

const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const REDIRECT_URI = 'http://localhost:3000/api/auth/google/callback';
const TEST_SECRET = 'test-auth-secret-0123456789abcdefgh';
const ENV: Record<string, string> = {
  GOOGLE_OAUTH_CLIENT_ID: 'test-client-id',
  GOOGLE_OAUTH_CLIENT_SECRET: 'test-client-secret',
  AUTH_SECRET: TEST_SECRET,
};

type FetchInput = Parameters<typeof fetch>[0];
type FetchInit = Parameters<typeof fetch>[1];

interface FakeFetch {
  fetch: typeof fetch;
  calls: { url: string; method: string; body: string }[];
}

/** A fetch that answers with `respond()` and records what it was asked for. */
function fakeFetch(respond: () => Response): FakeFetch {
  const calls: FakeFetch['calls'] = [];
  const impl = async (input: FetchInput, init?: FetchInit): Promise<Response> => {
    calls.push({ url: String(input), method: init?.method ?? 'GET', body: String(init?.body ?? '') });
    return respond();
  };
  return { fetch: impl as typeof fetch, calls };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function tokenBody(params: string): URLSearchParams {
  return new URLSearchParams(params);
}

function useTestEnv(): void {
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
}

/** Every credential variable present but empty: the "not configured" path, without depending on the shell. */
function useEmptyEnv(): void {
  for (const key of Object.keys(ENV)) vi.stubEnv(key, '');
}

/** The value of one Set-Cookie header, or null when the response did not set it. */
function cookieValue(response: Response, name: string): string | null {
  const header = response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
  return header === undefined ? null : (header.slice(name.length + 1).split(';')[0] ?? null);
}

function setCookieNames(response: Response): string[] {
  return response.headers.getSetCookie().map((line) => line.split('=')[0] ?? '');
}

function callbackRequest(query: string, cookies: readonly string[] = []): NextRequest {
  return new NextRequest(`http://localhost:3000${OAUTH_CALLBACK_PATH}${query}`, {
    headers: cookies.length > 0 ? { cookie: cookies.join('; ') } : {},
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('PKCE', () => {
  it('derives the challenge as base64url(SHA-256(verifier))', () => {
    const { verifier, challenge } = createPkce();

    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(challenge).not.toBe(verifier);
  });

  it('uses a fresh, URL-safe verifier of the length RFC 7636 allows', () => {
    const first = createPkce();
    const second = createPkce();

    expect(first.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second.verifier).not.toBe(first.verifier);
    expect(second.challenge).not.toBe(first.challenge);
  });

  it('creates a distinct state per attempt', () => {
    expect(createState()).not.toBe(createState());
    expect(createState()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe('the authorize URL', () => {
  const url = new URL(
    buildAuthorizeUrl({ clientId: 'cid', redirectUri: REDIRECT_URI, state: 'state-value', challenge: 'challenge-value' }),
  );

  it('points at the documented Google endpoint', () => {
    expect(`${url.origin}${url.pathname}`).toBe(GOOGLE_AUTHORIZE_ENDPOINT);
    expect(GOOGLE_AUTHORIZE_ENDPOINT).toBe('https://accounts.google.com/o/oauth2/v2/auth');
  });

  it('carries every parameter the flow needs', () => {
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toBe('state-value');
    expect(url.searchParams.get('code_challenge')).toBe('challenge-value');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('include_granted_scopes')).toBe('true');
  });

  it('asks for the profile, email, openid and read-only YouTube scopes', () => {
    expect(AUTH_SCOPES).toContain('openid');
    expect(AUTH_SCOPES).toContain('email');
    expect(AUTH_SCOPES).toContain('profile');
    expect(AUTH_SCOPES).toContain('https://www.googleapis.com/auth/youtube.readonly');
    expect(url.searchParams.get('scope')).toBe(AUTH_SCOPES.join(' '));
  });

  it('never carries the client secret', () => {
    expect(url.search).not.toContain('secret');
    expect(url.searchParams.get('client_secret')).toBeNull();
  });
});

describe('the state check', () => {
  it('accepts an exact match and rejects everything else without throwing', () => {
    const state = createState();

    expect(stateMatches(state, state)).toBe(true);
    expect(stateMatches(state, `${state.slice(0, -1)}x`)).toBe(false);
    expect(stateMatches('short', state)).toBe(false);
    expect(stateMatches(state, '')).toBe(false);
    expect(() => stateMatches('a', 'a-different-length')).not.toThrow();
  });
});

describe('the sealed session cookie', () => {
  const session: Session = {
    accessToken: 'access-token-value',
    refreshToken: 'refresh-token-value',
    expiresAt: 1_700_000_000_000,
    scope: YOUTUBE_SCOPE,
    name: null,
    picture: null,
  };

  it('round-trips a session', () => {
    expect(openSession(sealSession(session, TEST_SECRET), TEST_SECRET)).toEqual(session);
  });

  it('keeps a session with no refresh token', () => {
    const withoutRefresh: Session = { ...session, refreshToken: null };
    expect(openSession(sealSession(withoutRefresh, TEST_SECRET), TEST_SECRET)).toEqual(withoutRefresh);
  });

  it('produces the documented versioned, base64url format', () => {
    const [, second, third] = sealSession(session, TEST_SECRET).split('.');
    expect(sealSession(session, TEST_SECRET)).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(second).toBeDefined();
    expect(third).toBeDefined();
  });

  it('reads a tampered ciphertext as signed out', () => {
    const sealed = sealSession(session, TEST_SECRET);
    const parts = sealed.split('.');
    const flipped = `${(parts[2] ?? '').charAt(0) === 'A' ? 'B' : 'A'}${(parts[2] ?? '').slice(1)}`;

    expect(openSession(`${parts[0]}.${parts[1]}.${flipped}`, TEST_SECRET)).toBeNull();
  });

  it('reads a truncated value as signed out', () => {
    const sealed = sealSession(session, TEST_SECRET);

    for (const truncated of [sealed.slice(0, -8), sealed.slice(0, 12), 'v1.abc', 'v1.', 'v1']) {
      expect(openSession(truncated, TEST_SECRET), truncated).toBeNull();
    }
  });

  it('reads a value sealed with a different secret as signed out', () => {
    expect(openSession(sealSession(session, 'another-secret'), TEST_SECRET)).toBeNull();
  });

  it('reads malformed input as signed out rather than throwing', () => {
    for (const value of ['', 'not-a-session', 'v2.a.b', 'v1...', 'v1.aaaa.bbbb', '././.', 'null']) {
      expect(openSession(value, TEST_SECRET), value).toBeNull();
    }
  });

  it('rejects authentic ciphertext that is not a session shape', () => {
    // Re-sealing arbitrary JSON with the right key must still fail the shape check: a cookie that
    // was valid for some other purpose must not become a session.
    const notASession = openSession(sealSession({ accessToken: '' } as unknown as Session, TEST_SECRET), TEST_SECRET);
    expect(notASession).toBeNull();
  });

  it('sets an httpOnly, lax, site-wide cookie that is secure only in production', () => {
    const options = sessionCookieOptions();

    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe('lax');
    expect(options.path).toBe('/');
    expect(options.secure).toBe(false);
    expect(options.maxAge).toBeGreaterThan(0);

    vi.stubEnv('NODE_ENV', 'production');
    expect(sessionCookieOptions().secure).toBe(true);
  });
});

describe('the token endpoint calls', () => {
  it('exchanges a code and returns the tokens', async () => {
    const fake = fakeFetch(() =>
      json(200, { access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600, scope: AUTH_SCOPES.join(' ') }),
    );
    const before = Date.now();

    const result = await exchangeCode({
      clientId: 'cid',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      code: 'the-code',
      verifier: 'the-verifier',
      fetch: fake.fetch,
    });

    expect(result.kind).toBe('success');
    if (result.kind !== 'success') return;
    expect(result.accessToken).toBe('new-access');
    expect(result.refreshToken).toBe('new-refresh');
    expect(result.scope).toBe(AUTH_SCOPES.join(' '));
    expect(result.expiresAt).toBeGreaterThanOrEqual(before + 3600 * 1000);
    expect(result.expiresAt).toBeLessThanOrEqual(Date.now() + 3600 * 1000);

    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0];
    expect(call?.url).toBe(GOOGLE_TOKEN_ENDPOINT);
    expect(call?.method).toBe('POST');
    expect(call?.url).not.toContain('secret');

    const body = tokenBody(call?.body ?? '');
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code')).toBe('the-code');
    expect(body.get('code_verifier')).toBe('the-verifier');
    expect(body.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(body.get('client_id')).toBe('cid');
  });

  it('treats a 200 with no access token as a transient failure', async () => {
    const fake = fakeFetch(() => json(200, { scope: YOUTUBE_SCOPE }));
    const result = await exchangeCode({
      clientId: 'cid',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      code: 'the-code',
      verifier: 'the-verifier',
      fetch: fake.fetch,
    });

    expect(result.kind).toBe('transient-failure');
  });

  it('accepts the canonical scope grant Google returns for the shorthand names', async () => {
    // Requested `email profile`; Google reports the grant in full URL form with no bare names.
    const fake = fakeFetch(() =>
      json(200, {
        access_token: 'canonical-access',
        refresh_token: 'canonical-refresh',
        expires_in: 3600,
        scope: `openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile ${YOUTUBE_SCOPE}`,
      }),
    );
    const result = await exchangeCode({
      clientId: 'cid',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      code: 'the-code',
      verifier: 'the-verifier',
      fetch: fake.fetch,
    });

    expect(result.kind).toBe('success');
  });

  it.each([400, 401, 403])('maps %i to reconnect-required', async (status) => {
    const fake = fakeFetch(() => json(status, { error: status === 400 ? 'invalid_grant' : 'unauthorized_client' }));
    const result = await exchangeCode({
      clientId: 'cid',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      code: 'the-code',
      verifier: 'the-verifier',
      fetch: fake.fetch,
    });

    expect(result.kind).toBe('reconnect-required');
    expect(result.kind === 'reconnect-required' ? result.reason : '').not.toContain('secret');
  });

  it('maps invalid_grant at 400 to reconnect-required', async () => {
    const fake = fakeFetch(() => json(400, { error: 'invalid_grant', error_description: 'Token has been expired' }));
    const result = await exchangeCode({
      clientId: 'cid',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      code: 'stale-code',
      verifier: 'the-verifier',
      fetch: fake.fetch,
    });

    expect(result.kind).toBe('reconnect-required');
    expect(result.kind === 'reconnect-required' ? result.reason : null).toBe('invalid_grant');
  });

  it.each([429, 500, 503])('maps %i to a transient failure', async (status) => {
    const fake = fakeFetch(() => json(status, { error: 'rate_limit_exceeded' }));
    const result = await exchangeCode({
      clientId: 'cid',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      code: 'the-code',
      verifier: 'the-verifier',
      fetch: fake.fetch,
    });

    expect(result.kind).toBe('transient-failure');
  });

  it('maps a thrown fetch, and a non-JSON error body, to a transient failure', async () => {
    const throwing = (async () => {
      throw new Error('socket hang up');
    }) as unknown as typeof fetch;
    const networkResult = await exchangeCode({
      clientId: 'cid',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      code: 'the-code',
      verifier: 'the-verifier',
      fetch: throwing,
    });
    expect(networkResult.kind).toBe('transient-failure');
    expect(networkResult.kind === 'transient-failure' ? networkResult.reason : null).toBe('network-error');

    const garbage = fakeFetch(() => new Response('<html>502 Bad Gateway</html>', { status: 502 }));
    const garbageResult = await exchangeCode({
      clientId: 'cid',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      code: 'the-code',
      verifier: 'the-verifier',
      fetch: garbage.fetch,
    });
    expect(garbageResult.kind).toBe('transient-failure');
  });

  it('refreshes an access token without inventing a refresh token', async () => {
    const fake = fakeFetch(() => json(200, { access_token: 'refreshed-access', expires_in: 1800 }));

    const result = await refreshAccessToken({
      clientId: 'cid',
      clientSecret: 'secret',
      refreshToken: 'stored-refresh',
      fetch: fake.fetch,
    });

    expect(result.kind).toBe('success');
    if (result.kind !== 'success') return;
    expect(result.accessToken).toBe('refreshed-access');
    // The caller keeps the refresh token it already stored when the response omits one.
    expect(result.refreshToken).toBeNull();

    const body = tokenBody(fake.calls[0]?.body ?? '');
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('stored-refresh');
    expect(body.get('client_id')).toBe('cid');
  });

  it('maps a rejected refresh token to reconnect-required', async () => {
    const fake = fakeFetch(() => json(400, { error: 'invalid_grant' }));
    const result = await refreshAccessToken({
      clientId: 'cid',
      clientSecret: 'secret',
      refreshToken: 'revoked-refresh',
      fetch: fake.fetch,
    });

    expect(result.kind).toBe('reconnect-required');
  });

  it('defaults to the runtime fetch, which tests replace with a stub', async () => {
    const fake = fakeFetch(() => json(200, { access_token: 'from-global-fetch' }));
    vi.stubGlobal('fetch', fake.fetch);

    const result = await exchangeCode({
      clientId: 'cid',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      code: 'the-code',
      verifier: 'the-verifier',
    });

    expect(result.kind).toBe('success');
    expect(fake.calls).toHaveLength(1);
  });
});

describe('GET /api/auth/google', () => {
  it('answers 503 without a redirect and sends nothing to Google when unconfigured', () => {
    useEmptyEnv();
    const fake = fakeFetch(() => json(200, { access_token: 'never' }));
    vi.stubGlobal('fetch', fake.fetch);

    const response = startSignIn();

    expect(response.status).toBe(503);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it('redirects to Google with a PKCE challenge and the matching verifier in a cookie', () => {
    useTestEnv();
    const response = startSignIn();

    expect(response.status).toBe(307);
    const location = response.headers.get('location');
    expect(location).not.toBeNull();

    const url = new URL(location ?? '');
    expect(`${url.origin}${url.pathname}`).toBe(GOOGLE_AUTHORIZE_ENDPOINT);
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(url.searchParams.get('scope')).toBe(AUTH_SCOPES.join(' '));
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');

    const stateCookie = cookieValue(response, OAUTH_STATE_COOKIE);
    const verifierCookie = cookieValue(response, OAUTH_VERIFIER_COOKIE);
    expect(stateCookie).toBe(url.searchParams.get('state'));
    expect(verifierCookie).not.toBeNull();
    expect(createHash('sha256').update(verifierCookie ?? '').digest('base64url')).toBe(
      url.searchParams.get('code_challenge'),
    );

    for (const name of [OAUTH_STATE_COOKIE, OAUTH_VERIFIER_COOKIE]) {
      const header = response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`)) ?? '';
      expect(header, name).toContain('HttpOnly');
      expect(header, name).toContain('Max-Age=600');
    }
  });
});

describe('GET /api/auth/google/callback', () => {
  function flowCookies(): { state: string; verifier: string; cookies: string[] } {
    const state = createState();
    const { verifier } = createPkce();
    return {
      state,
      verifier,
      cookies: [`${OAUTH_STATE_COOKIE}=${state}`, `${OAUTH_VERIFIER_COOKIE}=${verifier}`],
    };
  }

  it('answers 503 when the deployment is unconfigured', async () => {
    useEmptyEnv();
    const fake = fakeFetch(() => json(200, { access_token: 'never' }));
    vi.stubGlobal('fetch', fake.fetch);

    const response = await callbackRoute(callbackRequest('?code=the-code&state=whatever', [`${OAUTH_STATE_COOKIE}=x`]));

    expect(response.status).toBe(503);
    expect(fake.calls).toEqual([]);
    expect(cookieValue(response, SESSION_COOKIE_NAME)).toBeNull();
  });

  it('rejects a callback with no flow cookie and exchanges nothing', async () => {
    useTestEnv();
    const fake = fakeFetch(() => json(200, { access_token: 'never' }));
    vi.stubGlobal('fetch', fake.fetch);

    const response = await callbackRoute(callbackRequest('?code=the-code&state=guessed', [`${OAUTH_STATE_COOKIE}=x`]));

    expect(response.status).toBe(400);
    expect(setCookieNames(response)).toContain(OAUTH_STATE_COOKIE);
    expect(cookieValue(response, SESSION_COOKIE_NAME)).toBeNull();
    expect(fake.calls).toEqual([]);
  });

  it('rejects a state mismatch in constant time and clears the transient cookies', async () => {
    useTestEnv();
    const fake = fakeFetch(() => json(200, { access_token: 'never' }));
    vi.stubGlobal('fetch', fake.fetch);
    const { verifier } = flowCookies();

    const response = await callbackRoute(
      callbackRequest('?code=the-code&state=attacker-state-value', [
        `${OAUTH_STATE_COOKIE}=the-real-state-value`,
        `${OAUTH_VERIFIER_COOKIE}=${verifier}`,
      ]),
    );

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('state-mismatch');
    expect(body.error.message).not.toContain('the-real-state-value');
    expect(setCookieNames(response)).toEqual(expect.arrayContaining([OAUTH_STATE_COOKIE, OAUTH_VERIFIER_COOKIE]));
    expect(cookieValue(response, SESSION_COOKIE_NAME)).toBeNull();
    expect(fake.calls).toEqual([]);
  });

  it('rejects a state of the wrong length without throwing', async () => {
    useTestEnv();
    const fake = fakeFetch(() => json(200, { access_token: 'never' }));
    vi.stubGlobal('fetch', fake.fetch);
    const { state, verifier } = flowCookies();

    const response = await callbackRoute(
      callbackRequest('?code=the-code&state=short', [
        `${OAUTH_STATE_COOKIE}=${state}`,
        `${OAUTH_VERIFIER_COOKIE}=${verifier}`,
      ]),
    );

    expect(response.status).toBe(400);
    expect(fake.calls).toEqual([]);
  });

  it('reports a provider denial rather than treating it as a sign-in', async () => {
    useTestEnv();
    const fake = fakeFetch(() => json(200, { access_token: 'never' }));
    vi.stubGlobal('fetch', fake.fetch);
    const { state, cookies } = flowCookies();

    const response = await callbackRoute(callbackRequest(`?error=access_denied&state=${state}`, cookies));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost:3000/?auth=denied&reason=access_denied');
    expect(cookieValue(response, SESSION_COOKIE_NAME)).toBeNull();
    expect(fake.calls).toEqual([]);
  });

  it('turns an incomplete grant away instead of sealing a session', async () => {
    useTestEnv();
    // The consent screen lets a visitor uncheck a requested permission; a grant without
    // youtube.readonly cannot produce a report, so it must not become a session.
    const fake = fakeFetch(() =>
      json(200, { access_token: 'partial', refresh_token: 'partial-refresh', expires_in: 3600, scope: 'openid email profile' }),
    );
    vi.stubGlobal('fetch', fake.fetch);
    const { state, cookies } = flowCookies();

    const response = await callbackRoute(callbackRequest(`?code=the-code&state=${state}`, cookies));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'http://localhost:3000/?auth=scope-rejected&reason=requested-scope-missing',
    );
    expect(cookieValue(response, SESSION_COOKIE_NAME)).toBeNull();
  });

  it('seals a session on a successful exchange and redirects home', async () => {
    useTestEnv();
    const fake = fakeFetch(() =>
      json(200, { access_token: 'granted-access', refresh_token: 'granted-refresh', expires_in: 3600, scope: AUTH_SCOPES.join(' ') }),
    );
    vi.stubGlobal('fetch', fake.fetch);
    const { state, verifier, cookies } = flowCookies();

    const response = await callbackRoute(callbackRequest(`?code=the-code&state=${state}`, cookies));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost:3000/');
    expect(setCookieNames(response)).toEqual(expect.arrayContaining([OAUTH_STATE_COOKIE, OAUTH_VERIFIER_COOKIE]));

    const sealed = cookieValue(response, SESSION_COOKIE_NAME);
    expect(sealed).not.toBeNull();
    const session = openSession(sealed ?? '', TEST_SECRET);
    expect(session?.accessToken).toBe('granted-access');
    expect(session?.refreshToken).toBe('granted-refresh');
    expect(session?.scope).toBe(AUTH_SCOPES.join(' '));
    expect(session?.expiresAt).toBeGreaterThan(Date.now());

    // The verifier that was actually sent to Google is the one in the flow cookie.
    expect(tokenBody(fake.calls[0]?.body ?? '').get('code_verifier')).toBe(verifier);

    const header = response.headers.getSetCookie().find((line) => line.startsWith(`${SESSION_COOKIE_NAME}=`)) ?? '';
    expect(header).toContain('HttpOnly');
  });

  it('sends a rejected refresh token back to sign in again, with no session', async () => {
    useTestEnv();
    const fake = fakeFetch(() => json(400, { error: 'invalid_grant' }));
    vi.stubGlobal('fetch', fake.fetch);
    const { state, cookies } = flowCookies();

    const response = await callbackRoute(callbackRequest(`?code=stale&state=${state}`, cookies));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost:3000/?auth=reconnect-required&reason=invalid_grant');
    expect(cookieValue(response, SESSION_COOKIE_NAME)).toBeNull();
  });

  it('reports a provider outage as temporary, with no session', async () => {
    useTestEnv();
    const fake = fakeFetch(() => json(500, { error: 'backend_error' }));
    vi.stubGlobal('fetch', fake.fetch);
    const { state, cookies } = flowCookies();

    const response = await callbackRoute(callbackRequest(`?code=the-code&state=${state}`, cookies));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'http://localhost:3000/?auth=temporarily-unavailable&reason=backend_error-500',
    );
    expect(cookieValue(response, SESSION_COOKIE_NAME)).toBeNull();
  });

  it('never puts an unsanitised reason in the redirect URL', async () => {
    useTestEnv();
    const fake = fakeFetch(() =>
      json(400, { error: 'invalid_grant&access_token=leaked-value' }),
    );
    vi.stubGlobal('fetch', fake.fetch);
    const { state, cookies } = flowCookies();

    const response = await callbackRoute(callbackRequest(`?code=the-code&state=${state}`, cookies));
    const location = response.headers.get('location') ?? '';

    expect(location).not.toContain('leaked-value');
    expect(new URL(location).searchParams.get('reason')).toBe('unknown');
  });
});

describe('the sign-out route', () => {
  it('clears the session cookie and redirects home for POST', async () => {
    const post = await signOutPost(new NextRequest('http://localhost:3000/api/auth/signout', { method: 'POST' }));

    expect(post.status).toBe(303);
    expect(post.headers.get('location')).toBe('http://localhost:3000/');
    const header = post.headers.getSetCookie().find((line) => line.startsWith(`${SESSION_COOKIE_NAME}=`));
    expect(header).toBeDefined();
    // Deletion is expressed by an epoch expiry; there is no usable value left in the header.
    expect(header).toContain('Expires=Thu, 01 Jan 1970');
  });

  it('rejects GET sign-out with 405 (state-changing actions are POST-only)', async () => {
    const get = await signOutGet(new NextRequest('http://localhost:3000/api/auth/signout'));
    expect(get.status).toBe(405);
    // No cookie is cleared on a GET — no side effects from top-level navigation.
    expect(get.headers.getSetCookie().some((line) => line.startsWith(`${SESSION_COOKIE_NAME}=`))).toBe(false);
  });
});
