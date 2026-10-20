/**
 * The session cookie: a `Session` sealed with AES-256-GCM under a key derived from AUTH_SECRET.
 *
 * The cookie is httpOnly, SameSite=Lax and server-only; the tokens inside it never reach a client
 * component, a log line or a response body. The value is versioned and self-describing
 * (`v1.<iv>.<ciphertext+tag>`, both parts base64url) so a future format change is a rejection rather
 * than a misparse.
 *
 * `openSession` is total by design: a truncated, tampered, foreign or wrongly-keyed cookie is a
 * signed-out user, never an exception on a request path.
 */

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { isProductionRuntime } from './config';

/*
 * No `__Secure-` prefix: `__Secure-` requires the Secure attribute, which would be dropped over
 * plain-HTTP development. `secure` here is `isProductionRuntime()` -- conditional -- so these
 * cookies work over HTTP in dev and are Secure-only in production. httpOnly, SameSite=Lax,
 * server-only, path is `/`.
 */
export const SESSION_COOKIE_NAME = 'rt_session';

/** Thirty days, in seconds: how long a signed-in browser stays signed in. */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const TAG_BYTES = 16;
const KDF_SALT = 'roasttube.auth.session';
const KDF_INFO = 'aes-256-gcm-session';

export interface Session {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch milliseconds. */
  expiresAt: number;
  scope: string;
  /** The visitor's Google profile name, for shareable cards. */
  name: string | null;
  /** The visitor's Google profile picture URL, for shareable cards. */
  picture: string | null;
}

export interface SessionCookieOptions {
  httpOnly: true;
  sameSite: 'lax';
  path: '/';
  /** Only over HTTPS, which production always is. */
  secure: boolean;
  maxAge: number;
}

/** HKDF-SHA256 over the shared secret, so the key is never the secret itself. */
function deriveKey(secret: string): Buffer {
  const key = hkdfSync(
    'sha256',
    Buffer.from(secret, 'utf8'),
    Buffer.from(KDF_SALT, 'utf8'),
    Buffer.from(KDF_INFO, 'utf8'),
    KEY_BYTES,
  );
  return Buffer.from(key);
}

/** GCM is authenticated, so a tampered value fails to open rather than decrypting to garbage. */
export function sealSession(session: Session, secret: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, deriveKey(secret), iv);
  const sealed = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return `${VERSION}.${iv.toString('base64url')}.${sealed.toString('base64url')}`;
}

function parseSession(value: unknown): Session | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;

  const accessToken = record['accessToken'];
  const refreshToken = record['refreshToken'];
  const expiresAt = record['expiresAt'];
  const scope = record['scope'];
  const name = record['name'];
  const picture = record['picture'];

  if (typeof accessToken !== 'string' || accessToken.length === 0) return null;
  if (refreshToken !== null && typeof refreshToken !== 'string') return null;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null;
  if (typeof scope !== 'string') return null;
  if (name !== null && typeof name !== 'string') return null;
  if (picture !== null && typeof picture !== 'string') return null;

  return { accessToken, refreshToken, expiresAt, scope, name, picture };
}

export function openSession(value: string, secret: string): Session | null {
  try {
    const parts = value.split('.');
    if (parts.length !== 3) return null;

    const [version, ivPart, sealedPart] = parts;
    if (version !== VERSION || ivPart === undefined || sealedPart === undefined) return null;

    const iv = Buffer.from(ivPart, 'base64url');
    const sealed = Buffer.from(sealedPart, 'base64url');
    if (iv.length !== IV_BYTES || sealed.length <= TAG_BYTES) return null;

    const decipher = createDecipheriv(ALGORITHM, deriveKey(secret), iv);
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
    const plaintext = Buffer.concat([
      decipher.update(sealed.subarray(0, sealed.length - TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');

    return parseSession(JSON.parse(plaintext) as unknown);
  } catch {
    return null;
  }
}

/**
 * Renew a token a little before it dies, so a request already in flight does not fail on a
 * credential that expires underneath it.
 */
export const SESSION_REFRESH_SKEW_MS = 60_000;

/** The access token is already unusable. */
export function isSessionExpired(session: Session, now: number = Date.now()): boolean {
  return session.expiresAt <= now;
}

/**
 * The access token is gone, or close enough to expiry that it should be renewed first. `now` is an
 * argument so the decision is testable without stubbing the clock.
 */
export function needsRefresh(session: Session, now: number = Date.now()): boolean {
  return session.expiresAt - SESSION_REFRESH_SKEW_MS <= now;
}

/**
 * Opens the cookie and refuses an expired session, so no consumer can mistake a dead access token
 * for a signed-in user. A session that needs renewing is still accepted here; call `needsRefresh`
 * next and refresh before using it.
 */
export function readSession(
  value: string | undefined,
  secret: string,
  now: number = Date.now(),
): Session | null {
  if (value === undefined) return null;
  const session = openSession(value, secret);
  if (session === null || isSessionExpired(session, now)) return null;
  return session;
}

/**
 * Seals a refreshed session only when it is strictly newer than the cookie the request carried. Two
 * concurrent refreshes can land out of order, and without this the slower response would overwrite a
 * fresher cookie with the older token. Returns null when the caller must leave the cookie alone.
 */
export function sealIfNewer(
  incoming: string | undefined,
  refreshed: Session,
  secret: string,
): string | null {
  if (incoming !== undefined) {
    const current = openSession(incoming, secret);
    if (current !== null && current.expiresAt >= refreshed.expiresAt) return null;
  }
  return sealSession(refreshed, secret);
}

export function sessionCookieOptions(): SessionCookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: isProductionRuntime(),
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}
