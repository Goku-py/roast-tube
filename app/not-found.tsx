import Link from 'next/link';
import { BrandFlame } from '@/components/brand-flame';

/**
 * A share link that expired and an address that never existed get the same answer: nothing here,
 * and a way back. Kept deliberately plain — no apology essay, no fake "try again" button.
 */
export default function NotFound(): React.ReactElement {
  return (
    <main id="main" className="flex min-h-screen items-center justify-center bg-tint px-5 py-16">
      <div className="surface w-full max-w-lg rounded-[1.75rem] p-8 text-center sm:p-10">
        <span className="inline-flex items-center gap-2 text-2xl font-bold">
          <BrandFlame className="h-7 w-7 shrink-0" />
          Roast<span className="text-vermilion">Tube</span>
        </span>
        <p className="eyebrow mt-8">404</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">This page has left the shelf.</h1>
        <p className="mt-4 text-muted">
          Share links expire after 24 hours, and some pages only exist for the person who made them.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link href="/" className="btn btn-primary px-6 py-3">
            Back to RoastTube
          </Link>
          <Link href="/scan" className="btn px-6 py-3">
            Run a scan
          </Link>
        </div>
      </div>
    </main>
  );
}
