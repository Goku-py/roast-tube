import type { Metadata } from 'next';
import { DM_Sans } from 'next/font/google';
import './globals.css';

/**
 * One voice.
 *
 * DM Sans carries the interface, the headings and the roast. It is loaded through `next/font` so
 * Next self-hosts it and the browser makes no request to Google — the e2e suite asserts that
 * nothing leaves the origin, and a `<link>` to fonts.googleapis.com would break that.
 */

const dmSans = DM_Sans({
  subsets: ['latin'],
  variable: '--font-dm-sans',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'RoastTube — your YouTube taste, on file',
  description:
    'A deterministic read of what you liked, saved and subscribed to, written up as a case file. Every claim cites its evidence.',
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
    <html lang="en" data-scroll-behavior="smooth" className={dmSans.variable}>
      <body className="min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:border focus:border-vermilion focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-paper"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
