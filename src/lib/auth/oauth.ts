/**
 * The Google OAuth 2.0 flow as pure functions.
 *
 * Nothing here reads the environment and nothing here reaches the network on its own: both token
 * calls take their `fetch` as a parameter, defaulting to the runtime's, which is what lets the unit
 * tests drive the success, reconnect and transient paths without a live Google call. No credential,
 * token or secret value is logged, returned, or embedded in a failure reason.
 *
 * The two transient cookies and the PKCE pair are the whole cross-site request forgery defence: the
 * authorize request carries a state derived from a random value we also keep in an httpOnly cookie,
 * and the callback only accepts a code that comes back with that exact state.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { GOOGLE_AUTHORIZE_ENDPOINT, GOOGLE_TOKEN_ENDPOINT, AUTH_SCOPES } from './config';

/** Cookie names for the two short-lived values that guard the callback. */
export const OAUTH_STATE_COOKIE = 'rt_oauth_state';
export const OAUTH_VERIFIER_COOKIE = 'rt_oauth_verifier';

/*
 * No `__Secure-` prefix: `__Secure-` requires the Secure attribute, which would be dropped over
 * plain-HTTP development. `secure` here is `isProductionRuntime()` -- conditional -- so these
 * cookies work over HTTP in dev and are Secure-only in production. httpOnly, SameSite=Lax,
 * path is `/`.
 */

/** How long the user has to finish at Google before the pending-flow cookies expire, in seconds. */
export const OAUTH_TRANSIENT_COOKIE_MAX_AGE = 600;

/** Timeout for a token request: long enough for a slow exchange, short enough to fail deliberately. */
export const TOKEN_REQUEST_TIMEOUT_MS = 10_000;

/** Used when a success response omits `expires_in`. Google's usual value is one hour. */
const DEFAULT_TOKEN_LIFETIME_SECONDS = 3600;

export interface PkcePair {
  verifier: string;
  challenge: string;
}

/**
 * A fresh PKCE pair. The verifier is 32 random bytes in base64url (43 characters, inside RFC 7636's
 * 43-128 range) and the challenge is its SHA-256 in base64url — the S256 method, never `plain`.
 */
export function createPkce(): PkcePair {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** A fresh opaque state value. Kept in a cookie until the callback compares it back. */
export function createState(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Constant-time comparison, for the one place where an attacker controls one side of an equality
 * test. A length mismatch returns false instead of throwing, because `timingSafeEqual` requires
 * equal-length buffers and a truncated state must be a rejection, not a 500.
 */
export function stateMatches(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * Google canonicalizes shorthand name grants: asking for `email`/`profile` is granted (and
 * reported in the token response) as the full `userinfo.email`/`userinfo.profile` URLs, so
 * exact string matching would wrongly reject a complete grant. Both sides map to the same
 * canonical key; `youtube.readonly` and `openid` are matched as-is.
 */
const SCOPE_CANONICAL: Record<string, string> = {
  email: 'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.email': 'https://www.googleapis.com/auth/userinfo.email',
  profile: 'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/userinfo.profile': 'https://www.googleapis.com/auth/userinfo.profile',
};

/**
 * True only when every scope we asked for was granted by Google. Any requested scope missing
 * from the grant means the consent is incomplete and the callback must reject it.
 *
 * `include_granted_scopes=true` can return older grants alongside new ones, so extra granted
 * scopes are fine — we only require that everything we asked for is present. Matching is
 * canonical because Google reports granted names in URL form (see SCOPE_CANONICAL).
 */
export function grantedScopeIsWithin(requested: readonly string[], granted: string): boolean {
  const canonicalGranted = new Set(
    granted
      .split(/\s+/)
      .filter(Boolean)
      .map((scope) => SCOPE_CANONICAL[scope] ?? scope),
  );
  if (canonicalGranted.size === 0) return false;
  return requested.every((scope) => canonicalGranted.has(SCOPE_CANONICAL[scope] ?? scope));
}

export interface AuthorizeUrlParams {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}

/**
 * The URL the browser is sent to. Every parameter here is load-bearing:
 * `access_type=offline` plus `prompt=consent` are what make Google return a refresh token,
 * `include_granted_scopes` keeps earlier grants, and `S256` is the PKCE method.
 */
export function buildAuthorizeUrl({ clientId, redirectUri, state, challenge }: AuthorizeUrlParams): string {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: AUTH_SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  });
  return `${GOOGLE_AUTHORIZE_ENDPOINT}?${query.toString()}`;
}

export interface TokenSuccess {
  kind: 'success';
  accessToken: string;
  /** What the provider returned; null when this response carried none. */
  refreshToken: string | null;
  /** Epoch milliseconds. */
  expiresAt: number;
  scope: string;
}

/** The refresh token was rejected: only the user can fix this, by signing in again. */
export interface TokenReconnectRequired {
  kind: 'reconnect-required';
  /** A provider error code or a small fixed label. Never a credential. */
  reason: string;
}

/** A timeout, a rate limit, a provider 5xx or a network error: retrying may work. */
export interface TokenTransientFailure {
  kind: 'transient-failure';
  reason: string;
}

export type TokenResult = TokenSuccess | TokenReconnectRequired | TokenTransientFailure;

export type TokenEndpointFetch = typeof fetch;

export interface ExchangeCodeParams {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  verifier: string;
  /** Injected by tests. Defaults to the runtime's fetch at call time. */
  fetch?: TokenEndpointFetch;
}

export interface RefreshTokenParams {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  /** Injected by tests. Defaults to the runtime's fetch at call time. */
  fetch?: TokenEndpointFetch;
}

/** Swaps the authorization code for tokens. The verifier must be the one that created the challenge. */
export function exchangeCode(params: ExchangeCodeParams): Promise<TokenResult> {
  return requestToken(
    {
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      code: params.code,
      code_verifier: params.verifier,
      grant_type: 'authorization_code',
    },
    params.fetch ?? globalThis.fetch,
  );
}

/**
 * Trades a refresh token for a new access token. Google usually omits `refresh_token` here, so the
 * caller must keep the one it already has when `refreshToken` comes back null.
 */
export function refreshAccessToken(params: RefreshTokenParams): Promise<TokenResult> {
  return requestToken(
    {
      client_id: params.clientId,
      client_secret: params.clientSecret,
      refresh_token: params.refreshToken,
      grant_type: 'refresh_token',
    },
    params.fetch ?? globalThis.fetch,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await response.json();
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * One bounded POST to the token endpoint, mapped to a three-way result.
 *
 * `invalid_grant`, 401 and 403 mean the credential is dead and only a new sign-in helps. Everything
 * else that is not a success — 429, 5xx, a timeout, a thrown fetch, an unparsable body — is transient,
 * because no token was issued and retrying is safe. An unexpected 4xx (a wrong client, a malformed
 * request) lands in the transient branch too: the message names the status, never the credential,
 * and no retry can amplify a failure that returns no token.
 */
async function requestToken(body: Record<string, string>, fetchImpl: TokenEndpointFetch): Promise<TokenResult> {
  let response: Response;
  try {
    response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return { kind: 'transient-failure', reason: 'network-error' };
  }

  const payload = (await readJson(response)) ?? {};

  if (response.ok) {
    const accessToken = payload['access_token'];
    if (typeof accessToken !== 'string' || accessToken.length === 0) {
      return { kind: 'transient-failure', reason: 'malformed-token-response' };
    }

    const refreshToken = payload['refresh_token'];
    const lifetime = Number(payload['expires_in']);
    const seconds = Number.isFinite(lifetime) && lifetime > 0 ? lifetime : DEFAULT_TOKEN_LIFETIME_SECONDS;
    const scope = payload['scope'];

    return {
      kind: 'success',
      accessToken,
      refreshToken: typeof refreshToken === 'string' && refreshToken.length > 0 ? refreshToken : null,
      expiresAt: Date.now() + seconds * 1000,
      scope: typeof scope === 'string' && scope.length > 0 ? scope : AUTH_SCOPES.join(' '),
    };
  }

  const error = payload['error'];
  const code = typeof error === 'string' && error.length > 0 ? error : 'unknown-error';
  if (code === 'invalid_grant' || response.status === 401 || response.status === 403) {
    return { kind: 'reconnect-required', reason: code };
  }
  return { kind: 'transient-failure', reason: `${code}-${response.status}` };
}
