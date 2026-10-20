/**
 * The session lifecycle: when a session is refused, when it is renewed, and what sign-out does.
 *
 * Every provider response here is a fake and the configuration is passed in. These tests prove the
 * lifecycle's own logic; they do not, and cannot, show that Google accepts anything. No live request
 * is made, and none is simulated.
 */

import { describe, expect, it } from 'vitest';
import type { AuthConfig } from '../../src/lib/auth/config';
import { endSession, ensureFreshSession, revokeGrant } from '../../src/lib/auth/session-lifecycle';
import {
  type Session,
  SESSION_REFRESH_SKEW_MS,
  openSession,
  readSession,
  sealIfNewer,
  sealSession,
} from '../../src/lib/auth/session';

const SECRET = 'test-secret-that-is-never-used-anywhere-real';
const NOW = 1_700_000_000_000;
const HOUR = 60 * 60 * 1000;

const CONFIG: AuthConfig = {
  clientId: 'client-id',
  clientSecret: 'client-secret',
  redirectUri: 'http://localhost:3000/api/auth/google/callback',
  secret: SECRET,
};

function session(overrides: Partial<Session> = {}): Session {
  return {
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
    expiresAt: NOW + HOUR,
    scope: 'https://www.googleapis.com/auth/youtube.readonly',
    name: null,
    picture: null,
    ...overrides,
  };
}

/** A fetch that answers once and records what it was asked. */
function fetchAnswering(status: number, body: unknown): { calls: { url: string; body: string }[]; fetchImpl: typeof fetch } {
  const calls: { url: string; body: string }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), body: String(init.body ?? '') });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

/** A fetch that fails the way an unreachable provider does. */
function fetchThrowing(): typeof fetch {
  return (async () => {
    throw new Error('network is on fire');
  }) as unknown as typeof fetch;
}

describe('a dead session is refused', () => {
  it('accepts a session that is still valid', () => {
    const value = sealSession(session(), SECRET);
    expect(readSession(value, SECRET, NOW)?.accessToken).toBe('access-token');
  });

  it('refuses a session whose access token has already expired', () => {
    const value = sealSession(session({ expiresAt: NOW - 1 }), SECRET);
    expect(readSession(value, SECRET, NOW)).toBeNull();
  });

  it('refuses a session that expires exactly now', () => {
    const value = sealSession(session({ expiresAt: NOW }), SECRET);
    expect(readSession(value, SECRET, NOW)).toBeNull();
  });

  it('still opens an expired cookie, so refusal is a policy and not silent data loss', () => {
    const value = sealSession(session({ expiresAt: NOW - HOUR }), SECRET);
    expect(openSession(value, SECRET)).not.toBeNull();
    expect(readSession(value, SECRET, NOW)).toBeNull();
  });

  it('refuses a tampered cookie', () => {
    const value = sealSession(session(), SECRET);
    const tampered = `${value.slice(0, -4)}AAAA`;
    expect(readSession(tampered, SECRET, NOW)).toBeNull();
  });

  it('refuses a cookie sealed under a different secret', () => {
    const value = sealSession(session(), 'some-other-secret');
    expect(readSession(value, SECRET, NOW)).toBeNull();
  });

  it('refuses an absent cookie', () => {
    expect(readSession(undefined, SECRET, NOW)).toBeNull();
  });
});

describe('a session is renewed before it is used', () => {
  it('leaves a comfortable session alone and calls nothing', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    const state = await ensureFreshSession(sealSession(session(), SECRET), CONFIG, {
      now: NOW,
      fetch: fetchImpl,
    });

    expect(state.kind).toBe('ready');
    if (state.kind !== 'ready') return;
    expect(state.refreshed).toBe(false);
    expect(state.cookie).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('renews a session inside the skew window', async () => {
    const expiring = session({ expiresAt: NOW + SESSION_REFRESH_SKEW_MS - 1 });
    const { calls, fetchImpl } = fetchAnswering(200, {
      access_token: 'fresh-access-token',
      refresh_token: 'fresh-refresh-token',
      expires_in: 3600,
      scope: 'https://www.googleapis.com/auth/youtube.readonly',
    });

    const state = await ensureFreshSession(sealSession(expiring, SECRET), CONFIG, {
      now: NOW,
      fetch: fetchImpl,
    });

    expect(state.kind).toBe('ready');
    if (state.kind !== 'ready') return;
    expect(state.refreshed).toBe(true);
    expect(state.session.accessToken).toBe('fresh-access-token');
    expect(state.session.refreshToken).toBe('fresh-refresh-token');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toContain('grant_type=refresh_token');
  });

  it('renews a session exactly at the skew boundary', async () => {
    // needsRefresh is inclusive: expiresAt === now + SESSION_REFRESH_SKEW_MS must still renew,
    // so a token does not expire underneath a request already in flight.
    const expiring = session({ expiresAt: NOW + SESSION_REFRESH_SKEW_MS });
    const { calls, fetchImpl } = fetchAnswering(200, {
      access_token: 'fresh-access-token',
      expires_in: 3600,
    });

    const state = await ensureFreshSession(sealSession(expiring, SECRET), CONFIG, {
      now: NOW,
      fetch: fetchImpl,
    });

    expect(state.kind).toBe('ready');
    if (state.kind !== 'ready') return;
    expect(state.refreshed).toBe(true);
    expect(state.session.accessToken).toBe('fresh-access-token');
    expect(calls).toHaveLength(1);
  });

  it('leaves a session just outside the skew window alone and calls nothing', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    const notYet = session({ expiresAt: NOW + SESSION_REFRESH_SKEW_MS + 1 });

    const state = await ensureFreshSession(sealSession(notYet, SECRET), CONFIG, {
      now: NOW,
      fetch: fetchImpl,
    });

    expect(state.kind).toBe('ready');
    if (state.kind !== 'ready') return;
    expect(state.refreshed).toBe(false);
    expect(state.cookie).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('keeps the refresh token it already holds when Google omits a new one', async () => {
    const expiring = session({ expiresAt: NOW - HOUR, refreshToken: 'the-original-refresh-token' });
    const { fetchImpl } = fetchAnswering(200, { access_token: 'fresh-access-token', expires_in: 3600 });

    const state = await ensureFreshSession(sealSession(expiring, SECRET), CONFIG, {
      now: NOW,
      fetch: fetchImpl,
    });

    expect(state.kind).toBe('ready');
    if (state.kind !== 'ready') return;
    expect(state.session.accessToken).toBe('fresh-access-token');
    expect(state.session.refreshToken).toBe('the-original-refresh-token');
  });

  it('renews an already-expired session rather than treating it as signed out', async () => {
    const { fetchImpl } = fetchAnswering(200, { access_token: 'fresh-access-token', expires_in: 3600 });
    const state = await ensureFreshSession(
      sealSession(session({ expiresAt: NOW - 5 * HOUR }), SECRET),
      CONFIG,
      { now: NOW, fetch: fetchImpl },
    );

    expect(state.kind).toBe('ready');
    if (state.kind !== 'ready') return;
    expect(state.refreshed).toBe(true);
  });

  it('asks for a fresh sign-in when there is no refresh token, and calls nothing', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    const state = await ensureFreshSession(
      sealSession(session({ refreshToken: null, expiresAt: NOW - HOUR }), SECRET),
      CONFIG,
      { now: NOW, fetch: fetchImpl },
    );

    expect(state).toEqual({ kind: 'reconnect-required', reason: 'missing-refresh-token' });
    expect(calls).toHaveLength(0);
  });

  it('reports a revoked or expired grant as needing a fresh sign-in', async () => {
    const { fetchImpl } = fetchAnswering(400, { error: 'invalid_grant' });
    const state = await ensureFreshSession(
      sealSession(session({ expiresAt: NOW - HOUR }), SECRET),
      CONFIG,
      { now: NOW, fetch: fetchImpl },
    );

    expect(state).toEqual({ kind: 'reconnect-required', reason: 'refresh-rejected' });
  });

  it('reports a provider outage as temporary, not as a lost grant', async () => {
    const { fetchImpl } = fetchAnswering(500, { error: 'backend_error' });
    const state = await ensureFreshSession(
      sealSession(session({ expiresAt: NOW - HOUR }), SECRET),
      CONFIG,
      { now: NOW, fetch: fetchImpl },
    );

    expect(state.kind).toBe('unavailable');
  });

  it('reports a thrown request as temporary', async () => {
    const state = await ensureFreshSession(
      sealSession(session({ expiresAt: NOW - HOUR }), SECRET),
      CONFIG,
      { now: NOW, fetch: fetchThrowing() },
    );

    expect(state).toEqual({ kind: 'unavailable', reason: 'network-error' });
  });

  it('reports a signed-out user for a cookie it cannot open', async () => {
    const state = await ensureFreshSession('v1.not.a-cookie', CONFIG, { now: NOW });
    expect(state).toEqual({ kind: 'signed-out' });
  });

  it('reports a signed-out user when the cookie is absent', async () => {
    const state = await ensureFreshSession(undefined, CONFIG, { now: NOW });
    expect(state).toEqual({ kind: 'signed-out' });
  });

  it('never renews without a provider answer, so a failure cannot look signed in', async () => {
    const { fetchImpl } = fetchAnswering(503, {});
    const state = await ensureFreshSession(
      sealSession(session({ expiresAt: NOW - HOUR }), SECRET),
      CONFIG,
      { now: NOW, fetch: fetchImpl },
    );

    expect(state.kind).not.toBe('ready');
  });
});

describe('two refreshes that land out of order cannot overwrite the fresher cookie', () => {
  it('seals a genuinely newer session', () => {
    const incoming = sealSession(session({ expiresAt: NOW + HOUR }), SECRET);
    const refreshed = session({ expiresAt: NOW + 2 * HOUR });
    expect(sealIfNewer(incoming, refreshed, SECRET)).not.toBeNull();
  });

  it('refuses to write a session that is older than the cookie the request carried', () => {
    const incoming = sealSession(session({ expiresAt: NOW + 2 * HOUR }), SECRET);
    const stale = session({ expiresAt: NOW + HOUR });
    expect(sealIfNewer(incoming, stale, SECRET)).toBeNull();
  });

  it('refuses to write a session as old as the one already held', () => {
    const incoming = sealSession(session({ expiresAt: NOW + HOUR }), SECRET);
    expect(sealIfNewer(incoming, session({ expiresAt: NOW + HOUR }), SECRET)).toBeNull();
  });

  it('seals when there was no incoming cookie', () => {
    expect(sealIfNewer(undefined, session(), SECRET)).not.toBeNull();
  });

  it('seals when the incoming cookie cannot be opened', () => {
    expect(sealIfNewer('v1.garbage.value', session(), SECRET)).not.toBeNull();
  });

  it('drops a stale renewal rather than handing it to the caller', async () => {
    // The request carried a session that is already fresher than the renewal it just received.
    // Dates are relative to the real clock because a token response stamps its own expiry.
    const realNow = Date.now();
    const newer = session({ expiresAt: realNow + 10 * HOUR });
    const { fetchImpl } = fetchAnswering(200, { access_token: 'stale-access-token', expires_in: 3600 });

    const state = await ensureFreshSession(sealSession(newer, SECRET), CONFIG, {
      now: realNow + 10 * HOUR - 1000,
      fetch: fetchImpl,
    });

    expect(state.kind).toBe('ready');
    if (state.kind !== 'ready') return;
    expect(state.cookie).toBeNull();
  });
});

describe('sign-out revokes the grant without ever being able to strand the user', () => {
  it('revokes the grant when Google accepts', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    const outcome = await endSession(sealSession(session(), SECRET), CONFIG, { fetch: fetchImpl });

    expect(outcome.revoked).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain('oauth2.googleapis.com/revoke');
  });

  it('sends the refresh token, never the access token, and keeps it out of the URL', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    await endSession(
      sealSession(session({ accessToken: 'the-access-token', refreshToken: 'the-refresh-token' }), SECRET),
      CONFIG,
      { fetch: fetchImpl },
    );

    expect(calls[0]?.body).toContain('the-refresh-token');
    expect(calls[0]?.body).not.toContain('the-access-token');
    expect(calls[0]?.url).not.toContain('the-refresh-token');
    expect(calls[0]?.url).not.toContain('the-access-token');
  });

  it('falls back to the access token when there is no refresh token', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    const outcome = await endSession(
      sealSession(session({ refreshToken: null, accessToken: 'the-access-token' }), SECRET),
      CONFIG,
      { fetch: fetchImpl },
    );

    expect(outcome.revoked).toBe(true);
    expect(calls[0]?.body).toContain('the-access-token');
  });

  it('reports a refused revocation without throwing', async () => {
    const { fetchImpl } = fetchAnswering(400, { error: 'invalid_token' });
    const outcome = await endSession(sealSession(session(), SECRET), CONFIG, { fetch: fetchImpl });
    expect(outcome.revoked).toBe(false);
  });

  it('reports an unreachable provider without throwing', async () => {
    const outcome = await endSession(sealSession(session(), SECRET), CONFIG, { fetch: fetchThrowing() });
    expect(outcome.revoked).toBe(false);
  });

  it('does nothing at all when the deployment is unconfigured', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    const outcome = await endSession(sealSession(session(), SECRET), null, { fetch: fetchImpl });

    expect(outcome.revoked).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('does nothing when there is no cookie', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    const outcome = await endSession(undefined, CONFIG, { fetch: fetchImpl });

    expect(outcome.revoked).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('does nothing when the cookie cannot be opened', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    const outcome = await endSession('v1.tampered.value', CONFIG, { fetch: fetchImpl });

    expect(outcome.revoked).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('still revokes an expired session, because its token is still live at Google', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    const outcome = await endSession(
      sealSession(session({ expiresAt: NOW - 10 * HOUR }), SECRET),
      CONFIG,
      { fetch: fetchImpl },
    );

    expect(outcome.revoked).toBe(true);
    expect(calls).toHaveLength(1);
  });
});

describe('revokeGrant on its own', () => {
  it('posts a form body and reports the answer', async () => {
    const { calls, fetchImpl } = fetchAnswering(200, {});
    expect(await revokeGrant({ token: 'a-token', fetch: fetchImpl })).toBe(true);
    expect(calls[0]?.body).toBe('token=a-token');
  });

  it('never throws, whatever the provider does', async () => {
    expect(await revokeGrant({ token: 'a-token', fetch: fetchThrowing() })).toBe(false);
  });
});
