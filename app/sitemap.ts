import type { MetadataRoute } from 'next';
import { SITE_URL } from './site';

const at = (path: string): string => new URL(path, SITE_URL).href;

/**
 * Only public, stable pages: the landing page, the scan entry point and the privacy policy.
 * Shares expire in 24h and the live report is per-session, so neither is listed.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();

  return [
    { url: at('/'), lastModified, changeFrequency: 'monthly', priority: 1 },
    { url: at('/scan'), lastModified, changeFrequency: 'monthly', priority: 0.8 },
    { url: at('/privacy'), lastModified, changeFrequency: 'yearly', priority: 0.3 },
  ];
}
