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
  // Vercel exposes the production host without a scheme, so a deployment that forgot BASE_URL still
  // gets correct canonical/OG/sitemap URLs instead of localhost. Prefer the stable production host
  // over VERCEL_URL, which changes per deployment. Empty counts as unset.
  const productionHost = process.env['VERCEL_PROJECT_PRODUCTION_URL'];
  const deploymentHost = process.env['VERCEL_URL'];
  const vercelHost =
    typeof productionHost === 'string' && productionHost.length > 0
      ? productionHost
      : typeof deploymentHost === 'string' && deploymentHost.length > 0
        ? deploymentHost
        : null;
  if (vercelHost !== null) {
    try {
      return new URL(`https://${vercelHost}`);
    } catch {
      // Malformed system value: fall through to the localhost default.
    }
  }
  return new URL(FALLBACK_ORIGIN);
}

export const SITE_URL = publicOrigin();

/**
 * Shown on /privacy and usable as Google's support email. Set PRIVACY_CONTACT_EMAIL in production;
 * the fallback derives from BASE_URL so no personal address is hardcoded in the repo. An empty
 * value counts as unset, because `.env.example` ships the key with no value.
 */
const configuredContact = process.env['PRIVACY_CONTACT_EMAIL'];

export const CONTACT_EMAIL =
  typeof configuredContact === 'string' && configuredContact.length > 0
    ? configuredContact
    : `privacy@${SITE_URL.hostname}`;
