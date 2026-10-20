import Link from 'next/link';
import { ScanAnimation } from '@/components/scan-animation';

/**
 * The deep link's loading state.
 *
 * `/report/live` reads YouTube during the server render, so this is what a shared link shows while
 * that happens — the same indicator the in-page scan uses, so the two cannot describe the read
 * differently. A server component: it holds no state and must not pull the scan into the client
 * bundle. The status strip and the header are the page's own, so the shell above the fold is
 * identical once the report replaces this.
 */

export default function Loading(): React.ReactElement {
  return (
    <div className="min-h-screen">
      <header className="border-b border-rule bg-paper">
        <div className="mx-auto flex max-w-[80rem] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4 sm:px-8">
          <Link
            href="/"
            className="text-3xl font-bold leading-none tracking-tight text-ink transition-colors hover:text-vermilion-ink"
          >
            Roast<span className="text-vermilion">Tube</span>
          </Link>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <span className="eyebrow">Your library</span>
            <span className="eyebrow text-vermilion-ink">Live data</span>
          </div>
        </div>
      </header>

      <main id="main">
        <div className="mx-auto max-w-[80rem] px-5 py-9 sm:px-8 sm:py-12">
          <ScanAnimation />
        </div>
      </main>
    </div>
  );
}
