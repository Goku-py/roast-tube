import type { MetadataRoute } from 'next';
import { SITE_URL } from './site';

/**
 * Share pages are ephemeral and per-user, report pages require a session, and API routes are not
 * documents: none of them belong in an index. Everything else is crawlable.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/api/', '/share/', '/report/'],
      },
    ],
    sitemap: new URL('/sitemap.xml', SITE_URL).href,
    host: SITE_URL.origin,
  };
}
