/**
 * Keeping a session usable, and ending it cleanly.
 *
 * The cookie is the only store, so there is nothing to lock. The hazards are instead: a token that
 * expired between requests, a refresh Google rejects (the user must sign in again), a refresh that
 * fails transiently (retry later), two refreshes landing out of order, and a sign-out that must
 * revoke the grant without ever being able to strand the user. Each gets its own outcome, so a
 * caller cannot mistake "try again" for "sign in again".
 *
 * Configuration and `fetch` arrive as arguments: this module reads no environment, which is also
 * what makes the refresh and revoke paths testable without touching Google.
 */

import { type AuthConfig, GOOGLE_REVOKE_ENDPOINT } from './config';
import { type TokenEndpointFetch, TOKEN_REQUEST_TIMEOUT_MS, refreshAccessToken } from './oauth';
import { type Session, needsRefresh, openSession, sealIfNewer } from './session';

export type SessionState =
  | { kind: 'signed-out' }
  /** `cookie` is the value to re-set, or null when the caller must leave the cookie alone. */
  | { kind: 'ready'; session: Session; refreshed: boolean; cookie: string | null }
  /** The grant is gone; only a fresh consent screen fixes this. */
  | { kind: 'reconnect-required'; reason: 'missing-refresh-token' | 'refresh-rejected' }
  /** The provider was unreachable or unwell. The same session may work on the next request. */
  | { kind: 'unavailable'; reason: string };

/**
 * Opens the session cookie and renews the access token before it is used.
 *
 * `refresh-rejected` covers both a revoked grant and an expired refresh token: Google answers
 * `invalid_grant` for each, and inventing a distinction it does not send would be a guess.
 */
export async function ensureFreshSession(
  cookieValue: string | undefined,
  config: AuthConfig,
  options: { now?: number; fetch?: TokenEndpointFetch } = {},
): Promise<SessionState> {
  const session = cookieValue === undefined ? null : openSession(cookieValue, config.secret);
  if (session === null) return { kind: 'signed-out' };
  if (!needsRefresh(session, options.now)) {
    return { kind: 'ready', session, refreshed: false, cookie: null };
  }
  if (session.refreshToken === null) {
    return { kind: 'reconnect-required', reason: 'missing-refresh-token' };
  }

  const result = await refreshAccessToken({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    refreshToken: session.refreshToken,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });

  if (result.kind === 'reconnect-required') {
    return { kind: 'reconnect-required', reason: 'refresh-rejected' };
  }
  if (result.kind === 'transient-failure') {
    return { kind: 'unavailable', reason: result.reason };
  }

  const refreshed: Session = {
    accessToken: result.accessToken,
    // Google omits the refresh token when it renews one; the token we hold is still the right one.
    refreshToken: result.refreshToken ?? session.refreshToken,
    expiresAt: result.expiresAt,
    scope: result.scope,
    name: session.name,
    picture: session.picture,
  };

  return {
    kind: 'ready',
    session: refreshed,
    refreshed: true,
    cookie: sealIfNewer(cookieValue, refreshed, config.secret),
  };
}

/**
 * Asks Google to invalidate the grant. The refresh token is the one worth revoking: revoking it
 * invalidates the whole grant, access token included.
 *
 * Best effort by design. The caller clears the local cookie whatever happens, so a provider outage
 * cannot leave a user unable to sign out. Never throws, and never returns the token — so nothing
 * here can leak one into a response body, a redirect or a log.
 */
export async function revokeGrant(params: {
  token: string;
  fetch?: TokenEndpointFetch;
}): Promise<boolean> {
  const fetchImpl = params.fetch ?? globalThis.fetch;
  try {
    const response = await fetchImpl(GOOGLE_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: params.token }).toString(),
      signal: AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Ends a session: revoke the grant when there is one to revoke, and report only whether Google
 * accepted. A null config or an unusable cookie is not an error — the caller clears the cookie
 * either way, so the return value never gates signing out.
 *
 * The session is opened without an expiry check on purpose: an expired session still holds a token
 * worth revoking.
 */
export async function endSession(
  cookieValue: string | undefined,
  config: AuthConfig | null,
  options: { fetch?: TokenEndpointFetch } = {},
): Promise<{ revoked: boolean }> {
  if (config === null || cookieValue === undefined) return { revoked: false };

  const session = openSession(cookieValue, config.secret);
  const token = session?.refreshToken ?? session?.accessToken;
  if (token === undefined || token === '') return { revoked: false };

  return {
    revoked: await revokeGrant({
      token,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    }),
  };
}
