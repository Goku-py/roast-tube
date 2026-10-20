/**
 * The public origin decides every absolute URL in the app (canonical, OG, robots, sitemap), so the
 * fallback order is worth pinning: an explicit BASE_URL, then Vercel's production host, then local.
 * Vercel hands over a bare host without a scheme; forgetting to add one would be a crash at import.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadSite(): Promise<typeof import('../../app/site')> {
  vi.resetModules();
  return await import('../../app/site');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('the public origin', () => {
  it('uses BASE_URL when set, even inside a deployment', async () => {
    vi.stubEnv('BASE_URL', 'https://roasttube.fun');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'preview-abc.vercel.app');

    expect((await loadSite()).SITE_URL.origin).toBe('https://roasttube.fun');
  });

  it('falls back to the Vercel production host, adding https', async () => {
    vi.stubEnv('BASE_URL', '');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'roast-tube-vert.vercel.app');

    expect((await loadSite()).SITE_URL.origin).toBe('https://roast-tube-vert.vercel.app');
  });

  it('uses VERCEL_URL when the production host is absent', async () => {
    vi.stubEnv('BASE_URL', '');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '');
    vi.stubEnv('VERCEL_URL', 'roast-tube-abc.vercel.app');

    expect((await loadSite()).SITE_URL.origin).toBe('https://roast-tube-abc.vercel.app');
  });

  it('falls back to localhost when nothing is configured', async () => {
    vi.stubEnv('BASE_URL', '');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '');
    vi.stubEnv('VERCEL_URL', '');

    expect((await loadSite()).SITE_URL.origin).toBe('http://localhost:3000');
  });

  it('takes the contact override, and treats an empty one as unset', async () => {
    vi.stubEnv('BASE_URL', 'https://roasttube.fun');
    vi.stubEnv('PRIVACY_CONTACT_EMAIL', 'hello@roasttube.fun');
    expect((await loadSite()).CONTACT_EMAIL).toBe('hello@roasttube.fun');

    vi.stubEnv('PRIVACY_CONTACT_EMAIL', '');
    expect((await loadSite()).CONTACT_EMAIL).toBe('privacy@roasttube.fun');
  });
});
