/**
 * The auth configuration reader: which environment variables exist, which combinations are usable,
 * and what the default redirect URI is.
 *
 * `NODE_ENV` is stubbed rather than assumed elsewhere; here the only thing under test is that a
 * partly-configured deployment reads as unconfigured instead of half-working.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OAUTH_CALLBACK_PATH, isAuthConfigured, readAuthConfig } from '../../src/lib/auth/config';

const KEYS = [
  'GOOGLE_OAUTH_CLIENT_ID',
  'GOOGLE_OAUTH_CLIENT_SECRET',
  'GOOGLE_OAUTH_REDIRECT_URI',
  'AUTH_SECRET',
] as const;

type Key = (typeof KEYS)[number];

const REQUIRED: readonly Key[] = ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'AUTH_SECRET'];

/** Whatever the machine running the tests had set, so a developer's shell cannot change the result. */
const saved = new Map<Key, string | undefined>();

beforeEach(() => {
  for (const key of KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const key of KEYS) {
    const value = saved.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  saved.clear();
});

/** Stubs every variable the caller did not leave out. */
function configure(overrides: Partial<Record<Key, string>> = {}): void {
  const values: Partial<Record<Key, string>> = {
    GOOGLE_OAUTH_CLIENT_ID: 'test-client-id',
    GOOGLE_OAUTH_CLIENT_SECRET: 'test-client-secret',
    AUTH_SECRET: 'test-auth-secret-0123456789abcdefgh',
    ...overrides,
  };
  for (const key of KEYS) {
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else vi.stubEnv(key, value);
  }
}

describe('readAuthConfig', () => {
  it('is null when nothing is configured, so a route can answer honestly', () => {
    expect(readAuthConfig()).toBeNull();
    expect(isAuthConfigured()).toBe(false);
  });

  it.each(REQUIRED)('is null when %s is missing', (missing) => {
    configure();
    delete process.env[missing];
    expect(readAuthConfig()).toBeNull();
  });

  it('treats blank and whitespace-only values as missing', () => {
    for (const required of REQUIRED) {
      configure({ [required]: '   ' });
      expect(readAuthConfig(), required).toBeNull();
    }
  });

  it('is null when AUTH_SECRET is shorter than 32 characters, so short secrets fail closed', () => {
    configure({ AUTH_SECRET: 'short' });
    expect(readAuthConfig()).toBeNull();
    expect(isAuthConfigured()).toBe(false);
  });

  it('returns the trimmed configuration when all three required values are set', () => {
    configure({ GOOGLE_OAUTH_CLIENT_ID: '  test-client-id  ' });
    vi.stubEnv('AUTH_SECRET', ' test-auth-secret-0123456789abcdefgh ');

    expect(readAuthConfig()).toEqual({
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret',
      secret: 'test-auth-secret-0123456789abcdefgh',
      redirectUri: 'http://localhost:3000/api/auth/google/callback',
    });
    expect(isAuthConfigured()).toBe(true);
  });

  it('builds the default redirect URI from the callback path, with no trailing slash', () => {
    configure();
    const config = readAuthConfig();

    expect(OAUTH_CALLBACK_PATH).toBe('/api/auth/google/callback');
    expect(config?.redirectUri).toBe(`http://localhost:3000${OAUTH_CALLBACK_PATH}`);
    expect(config?.redirectUri).toBe('http://localhost:3000/api/auth/google/callback');
  });

  it('prefers GOOGLE_OAUTH_REDIRECT_URI when it is set', () => {
    configure({ GOOGLE_OAUTH_REDIRECT_URI: 'https://roast.example/api/auth/google/callback' });
    expect(readAuthConfig()?.redirectUri).toBe('https://roast.example/api/auth/google/callback');
  });

  it('reads an explicit environment record without touching process.env', () => {
    expect(readAuthConfig({})).toBeNull();
    expect(readAuthConfig({
      GOOGLE_OAUTH_CLIENT_ID: 'a',
      GOOGLE_OAUTH_CLIENT_SECRET: 'b',
      AUTH_SECRET: 'test-auth-secret-0123456789abcdefgh',
    })).toEqual({
      clientId: 'a',
      clientSecret: 'b',
      secret: 'test-auth-secret-0123456789abcdefgh',
      redirectUri: 'http://localhost:3000/api/auth/google/callback',
    });
  });

  it('never returns a partially trimmed secret', () => {
    configure({ AUTH_SECRET: '  spaced-secret-0123456789abcdefgh\n' });
    expect(readAuthConfig()?.secret).toBe('spaced-secret-0123456789abcdefgh');
  });
});
