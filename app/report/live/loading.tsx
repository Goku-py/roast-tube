import Link from 'next/link';
import { ScanAnimation } from '@/components/scan-animation';

/**
 * The deep link's loading state.
 *
 * `/report/live` reads YouTube during the server render, so this is what a shared link shows while
 * that happens — the same indicator the in-page scan uses, so the two cannot describe the read
 * differently. A server component: it holds no state and must not pull the scan into the client
 * bundle.
 */

export default function Loading(): React.ReactElement {
  return (
    <div className="min-h-screen">
      <header className="border-b border-rule bg-white">
        <div className="mx-auto flex max-w-[80rem] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4 sm:px-8">
          <Link
            href="/"
            className="text-3xl font-bold leading-none tracking-tight text-ink transition-colors hover:text-vermilion-ink"
          >
            Roast<span className="text-vermilion">Tube</span>
          </Link>
          <span className="eyebrow">Your library</span>
          <span className="eyebrow text-vermilion-ink">Live data</span>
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
