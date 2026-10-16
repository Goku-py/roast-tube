import type { NextConfig } from 'next';

/**
 * Nothing here is exotic. The app is a demo: one server route runs the existing analysis engine and
 * the existing AI layer over a synthetic fixture. No OAuth, no YouTube calls, no database.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
};

export default nextConfig;
