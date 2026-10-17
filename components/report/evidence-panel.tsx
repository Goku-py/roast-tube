import type { ReportPayload } from '@/lib/report/payload';

/** Friendly names for the internal `kind` slugs the evidence records carry. */
const KIND_LABEL: Record<string, string> = {
  volume: 'how much there is',
  category: 'category',
  keyword: 'words in titles',
  timing: 'when you like',
  duration: 'video length',
  obscurity: 'how obscure',
  recency: 'how old the videos were',
  velocity: 'subscribing pace',
  divergence: 'follow vs. like',
  concentration: 'one-channel focus',
};

/**
 * The exhibits. Every number in the roast above is supposed to trace back to one of these records,
 * so they are shown in full rather than summarised — that is the whole point of the panel.
 */
export function EvidencePanel({
  evidence,
  categories,
  keywords,
}: {
  evidence: ReportPayload['evidence'];
  categories: ReportPayload['categories'];
  keywords: ReportPayload['keywords'];
}): React.ReactElement {
  return (
    <section
      className="reveal mt-8 rounded-2xl bg-white p-6 shadow-lg sm:p-8"
      style={{ animationDelay: '300ms' }}
      aria-labelledby="evidence-heading"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="evidence-heading" className="section-label">
          04 — Evidence
        </h2>
        <span className="eyebrow">{evidence.length} records</span>
      </div>
      <p className="mt-3 max-w-2xl text-meta leading-relaxed text-muted">
        Every one of these is a number worked out from your own library. The writing here comes from
        the analysis, not from the joke writer.
      </p>

      <ul className="mt-6 grid gap-x-12 sm:grid-cols-2">
        {evidence.map((record) => (
          <li
            key={record.id}
            className="flex flex-wrap items-baseline gap-x-3 border-t border-rule py-2.5"
          >
            <span className="num shrink-0 text-[0.6875rem] text-vermilion-ink">[{record.id}]</span>
            <span className="min-w-0 flex-1 text-meta leading-snug text-ink">{record.label}</span>
            <span className="w-full text-[0.75rem] leading-snug text-muted">
              {KIND_LABEL[record.kind] ?? record.kind} · number {record.value}
            </span>
          </li>
        ))}
      </ul>

      {categories.length > 0 && (
        <details className="mt-8 border-t border-rule pt-4">
          <summary className="eyebrow transition-colors hover:text-vermilion-ink">
            Category mix ({categories.length})
          </summary>
          <ul className="mt-4 grid max-w-3xl gap-x-12 sm:grid-cols-2">
            {categories.map((category) => (
              <li
                key={`${category.name}-${category.likedCount}-${category.subscribedCount}`}
                className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-rule py-1.5 text-meta"
              >
                <span className="text-ink">{category.name}</span>
                <span className="num text-muted">
                  {category.likedCount} liked · {category.subscribedCount} subscribed
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {keywords.length > 0 && (
        <details className="mt-4 border-t border-rule pt-4">
          <summary className="eyebrow transition-colors hover:text-vermilion-ink">
            Words in the titles ({keywords.length})
          </summary>
          <p className="mt-3 max-w-2xl text-meta text-muted">
            We check the words in the titles you liked and in the names of the channels you follow.
            The titles themselves never leave the server.
          </p>
          <ul className="mt-4 flex flex-wrap gap-2">
            {keywords.map((bucket) => (
              <li
                key={bucket.label}
                className="rounded-full border border-rule bg-paper-2 px-3 py-1 text-meta text-ink"
              >
                {bucket.label}
                <span className="num ml-2 text-muted">
                  {bucket.likedMatchCount} liked · {bucket.subscribedMatchCount} subscribed
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
