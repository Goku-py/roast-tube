import type { Metadata } from 'next';
import { Bricolage_Grotesque, IBM_Plex_Mono, Instrument_Serif } from 'next/font/google';
import './globals.css';

/*
 * Three voices, loaded as variable fonts and self-hosted by Next, so the browser makes no request to
 * Google and the production build stays free of external runtime dependencies.
 *
 *  - Instrument Serif: the sentence voice. Headlines and the roast itself.
 *  - Bricolage Grotesque: the interface voice. Body copy, buttons, card titles.
 *  - IBM Plex Mono: the data voice. Ids, counts and provenance only.
 */
const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-mono',
  display: 'swap',
});

const instrumentSerif = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-instrument-serif',
  display: 'swap',
});

const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  variable: '--font-bricolage',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'RoastTube — your YouTube taste, on file',
  description:
    'A deterministic read of what you liked, saved and subscribed to, written up as a case file. Every claim cites its evidence.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plexMono.variable} ${instrumentSerif.variable} ${bricolage.variable}`}
    >
      <body className="min-h-screen">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:border focus:border-vermilion focus:bg-ink focus:px-4 focus:py-2 focus:text-xs focus:tracking-widest focus:uppercase focus:text-paper"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
