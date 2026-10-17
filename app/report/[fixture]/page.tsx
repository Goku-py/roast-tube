import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ReportDashboard } from '@/components/report/report-dashboard';
import { DEMO_FIXTURES, getDemoFixture, runDemoReport } from '@/lib/report/demo';

/**
 * A directly linkable report, rendered on the server.
 *
 * The same pipeline the API route uses (`runDemoReport`), so a shared URL and the demo button can
 * never disagree. Unknown keys 404 rather than being coerced into some default library.
 */

export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ fixture: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { fixture } = await params;
  const demo = getDemoFixture(fixture);
  return {
    title: demo === null ? 'Unknown library · RoastTube' : `${demo.label} · RoastTube`,
  };
}

export default async function ReportPage({ params }: PageProps): Promise<React.ReactElement> {
  const { fixture } = await params;
  const demo = getDemoFixture(fixture);
  if (demo === null) notFound();

  const payload = await runDemoReport(demo);

  return (
    <div className="min-h-screen">
      {/* Masthead, matching the landing page so a shared link still reads as this publication. */}
      <header className="border-b border-rule bg-white">
        <div className="mx-auto flex max-w-[80rem] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-5 py-4 sm:px-8">
          <Link
            href="/"
            className="text-3xl font-bold leading-none tracking-tight text-ink transition-colors hover:text-vermilion-ink"
          >
            Roast<span className="text-vermilion">Tube</span>
          </Link>
          <div className="flex flex-wrap items-center gap-x-7 gap-y-2">
            <span className="eyebrow">{demo.label}</span>
            <span className="eyebrow text-brass">Synthetic data</span>
          </div>
        </div>
      </header>

      <main id="main">
        <div className="mx-auto max-w-[80rem] px-5 py-9 sm:px-8 sm:py-12">
          <ReportDashboard payload={payload} />

          <section className="reveal mt-16" style={{ animationDelay: '380ms' }}>
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
              <h2 className="text-headline font-bold text-ink">Next in the issue</h2>
              <Link
                href="/#demo"
                className="eyebrow underline decoration-rule underline-offset-4 transition-colors hover:text-vermilion-ink"
              >
                Run the roast yourself
              </Link>
            </div>

            <ul className="mt-7 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {DEMO_FIXTURES.map((option) => (
                <li key={option.key}>
                  <Link
                    href={`/report/${option.key}`}
                    aria-current={option.key === demo.key ? 'page' : undefined}
                    className={`card-hover block h-full rounded-2xl bg-white p-6 shadow-lg ${
                      option.key === demo.key ? 'ring-2 ring-vermilion' : ''
                    }`}
                  >
                    <span className="text-title font-semibold leading-tight text-ink">
                      {option.label}
                    </span>
                    <span className="mt-2 block max-w-prose text-meta leading-relaxed text-muted">
                      {option.blurb}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}
