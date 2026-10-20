/**
 * The only module that reads authentication configuration.
 *
 * `app/` and `components/` contain no `process.env` reads at all, so a route asks this module whether
 * sign-in is configured and gets either a typed config or `null`. The null path is the one that has
 * ever actually run in this repository: no Google Cloud credentials exist here, so the routes answer
 * 503 and send nothing anywhere.
 *
 * A value that is present but blank counts as absent, and so does a secret shorter than 32
 * characters: neither may seal a session.
 */

/**
 * Scopes requested at sign-in: `openid email profile` so the session can carry the visitor's
 * Google name and profile picture (needed for shareable cards), plus `youtube.readonly` for the
 * shelf scan. All of these are sensitive at Google, so a second account cannot connect until the
 * app is verified or the account is on a test-user list.
 */
export const AUTH_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/youtube.readonly',
] as const;

export const GOOGLE_AUTHORIZE_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

/** The path our own callback route answers on. Must equal the URI registered in the Google console. */
export const OAUTH_CALLBACK_PATH = '/api/auth/google/callback';

/** Only used when GOOGLE_OAUTH_REDIRECT_URI is unset: the local development origin. */
const DEFAULT_ORIGIN = 'http://localhost:3000';

const CLIENT_ID_ENV = 'GOOGLE_OAUTH_CLIENT_ID';
const CLIENT_SECRET_ENV = 'GOOGLE_OAUTH_CLIENT_SECRET';
const REDIRECT_URI_ENV = 'GOOGLE_OAUTH_REDIRECT_URI';
const SECRET_ENV = 'AUTH_SECRET';
const BASE_URL_ENV = 'BASE_URL';

/** Below this length the secret is treated as absent: it cannot safely seal a session. */
const MIN_SECRET_LENGTH = 32;

export interface AuthConfig {
  clientId: string;
  clientSecret: string;
  /** Absolute URI handed to Google and repeated on the token exchange. Must match exactly. */
  redirectUri: string;
  /** Key material for the session cookie. Never returned to a client and never logged. */
  secret: string;
}

function nonEmpty(value: string | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Returns null unless all three credential variables are set: a half-configured deployment must not
 * start a flow it cannot finish, and it must not look like it can.
 */
export function readAuthConfig(env: Record<string, string | undefined> = process.env): AuthConfig | null {
  const clientId = nonEmpty(env[CLIENT_ID_ENV]);
  const clientSecret = nonEmpty(env[CLIENT_SECRET_ENV]);
  const secret = nonEmpty(env[SECRET_ENV]);
  if (
    clientId === null ||
    clientSecret === null ||
    secret === null ||
    secret.length < MIN_SECRET_LENGTH
  )
    return null;

  return {
    clientId,
    clientSecret,
    secret,
    redirectUri: nonEmpty(env[REDIRECT_URI_ENV]) ?? DEFAULT_ORIGIN + OAUTH_CALLBACK_PATH,
  };
}

/**
 * Origin used for redirect targets. Redirects are never built from `request.url`, so a spoofed
 * `Host` header cannot move them to an attacker origin.
 */
export function authOrigin(env: Record<string, string | undefined> = process.env): string {
  const configured = env[BASE_URL_ENV];
  if (typeof configured === 'string' && configured.length > 0) {
    try {
      new URL(configured);
      return configured;
    } catch {
      // Malformed BASE_URL: fall back to the default instead of redirecting nowhere.
    }
  }
  return DEFAULT_ORIGIN;
}

export function isAuthConfigured(): boolean {
  return readAuthConfig() !== null;
}

/**
 * NODE_ENV is read here rather than in the session module so that every environment read in the auth
 * layer lives in this one file. A secure-only cookie is what makes the session refused over plain
 * HTTP in production.
 */
export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production';
}
