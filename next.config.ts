import type { NextConfig } from 'next';

/**
 * Nothing here is exotic: one Next app, server route handlers for OAuth and analysis, Upstash for
 * 24-hour share links, and an in-memory report cache. No database, no middleware, no rewrites.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
};

export default nextConfig;
