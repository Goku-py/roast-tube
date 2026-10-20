import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import Script from 'next/script';
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, SITE_URL } from './site';
import './globals.css';

/**
 * One face, two weights.
 *
 * Inter carries everything — body, headings, labels and numbers. It is highly readable,
 * soft in nature with open curves, and self-hosted through next/font so nothing loads
 * from fonts.googleapis.com (the e2e suite asserts nothing leaves the origin).
 *
 * Weight 400 is the base; 600 is used for headings and emphasis. No synthetic bold.
 */

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-inter',
  display: 'swap',
});

const DEFAULT_TITLE = `${SITE_NAME} — ${SITE_TAGLINE}`;

export const metadata: Metadata = {
  metadataBase: SITE_URL,
  applicationName: SITE_NAME,
  title: { default: DEFAULT_TITLE, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: 'en_US',
    url: '/',
    title: DEFAULT_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_TITLE,
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    // Next 16 stopped overriding a global `scroll-behavior: smooth` during route transitions unless
    // asked to by this attribute; without it, navigating animates the scroll instead of snapping to
    // the top, while the in-page anchors on the landing page keep their smooth scrolling either way.
    // The app is light-theme only: no theme script, no `data-theme`, no stored preference.
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${inter.variable}`}
    >
      <body className="min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:border focus:border-vermilion focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-paper"
        >
          Skip to content
        </a>
        {children}
        {/* Vercel Web Analytics: cookieless, aggregate, same-origin script; see /privacy. The script
            only exists on Vercel, so local dev and tests get a harmless 404 and no request leaves. */}
        <Script src="/_vercel/insights/script.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}
