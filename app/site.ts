/**
 * Public origin and contact details, in one place for metadata, robots, the sitemap and /privacy.
 *
 * This lives under `app/` on purpose: `tests/unit/ai-boundary.test.ts` pins the only `src/` modules
 * allowed to read `process.env`, and a site URL is presentation config, not a secret.
 */

const FALLBACK_ORIGIN = 'http://localhost:3000';

export const SITE_NAME = 'RoastTube';
export const SITE_TAGLINE = 'your YouTube taste, on file';
export const SITE_DESCRIPTION =
  'A fun, deterministic read of what you liked, saved and subscribed to, written up as a roast. Every claim cites its evidence.';

function publicOrigin(): URL {
  const configured = process.env['BASE_URL'];
  if (typeof configured === 'string' && configured.length > 0) {
    try {
      return new URL(configured);
    } catch {
      // Malformed BASE_URL: fall back rather than break every absolute URL in the app.
    }
  }
  return new URL(FALLBACK_ORIGIN);
}

export const SITE_URL = publicOrigin();

/**
 * Shown on /privacy and usable as Google's support email. Set PRIVACY_CONTACT_EMAIL in production;
 * the fallback derives from BASE_URL so no personal address is hardcoded in the repo.
 */
export const CONTACT_EMAIL =
  process.env['PRIVACY_CONTACT_EMAIL'] ?? `privacy@${SITE_URL.hostname}`;
