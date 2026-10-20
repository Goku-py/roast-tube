import type { ReportPayload } from '@/lib/report/payload';

/**
 * The evidence, grouped the way a reader thinks.
 *
 * Every proof record belongs to a family the panel names in plain English (the same families the
 * analysis layer uses internally via `kind`). Splitting each label on its leading phrase turns
 * sentences like "Music: 94 of your 148 liked videos…" into a subject line plus a readable
 * sentence, so nobody has to parse the internal evidence id to understand what they are reading —
 * the id is kept as a small chip only because the roast's citations point at them.
 */
const GROUPS: ReadonlyArray<{ kind: string; title: string; blurb: string }> = [
  { kind: 'volume', title: 'The big picture', blurb: 'Everything your library holds, counted once.' },
  { kind: 'category', title: 'What you like, by category', blurb: 'How your favourites spread across YouTube’s topic shelves.' },
  { kind: 'keyword', title: 'Words in the titles', blurb: 'Themes that keep showing up in the videos you keep.' },
  { kind: 'timing', title: 'When you like', blurb: 'The hours your likes land in, in your own local time.' },
  { kind: 'duration', title: 'Video length', blurb: 'How long the videos you kept actually run.' },
  { kind: 'obscurity', title: 'How obscure your picks are', blurb: 'How few views a typical liked video has.' },
  { kind: 'recency', title: 'How fresh your library is', blurb: 'How many likes were already old when you made them.' },
  { kind: 'velocity', title: 'How fast you subscribe', blurb: 'Whether channels piled up at once or trickled in.' },
  { kind: 'divergence', title: 'Follow vs. like', blurb: 'Channels you follow that never earned a single like.' },
  { kind: 'concentration', title: 'One-channel focus', blurb: 'How much of your library leans on a single channel.' },
];

/** "Music: 94 of your 148 liked videos…" → subject "Music", sentence "94 of your 148 liked videos…". */
function splitLabel(label: string): { topic: string | null; body: string } {
  const colonAt = label.indexOf(': ');
  if (colonAt > 0) {
    return { topic: label.slice(0, colonAt), body: label.slice(colonAt + 2) };
  }
  return { topic: null, body: label };
}

/**
 * The exhibits. Every number in the roast above is supposed to trace back to one of these records,
 * so they are shown grouped and in full rather than summarised — that is the whole point of the panel.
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
  const groups = [
    ...GROUPS.map((group) => ({
      ...group,
      records: evidence.filter((record) => record.kind === group.kind),
    })),
    {
      kind: '__other__',
      title: 'Other measurements',
      blurb: 'Anything that does not fit the families above.',
      records: evidence.filter((record) => !GROUPS.some((group) => group.kind === record.kind)),
    },
  ].filter((group) => group.records.length > 0);

  return (
    <details
      className="reveal mt-8 surface p-6 sm:p-8"
      style={{ animationDelay: '300ms' }}
    >
      <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 className="section-label">04 — Evidence</h2>
        <span className="eyebrow">
          {evidence.length} {evidence.length === 1 ? 'fact' : 'facts'} · open to check the numbers
        </span>
      </summary>
      <p className="mt-3 max-w-2xl text-meta leading-relaxed text-muted">
        This is the raw material behind the roast above — plain numbers and sentences, no jokes.
        Each proof card carries its citation in the corner, so a line in the roast can be checked
        against the exact number it leans on.
      </p>

      {groups.map((group) => (
        <div key={group.kind} className="mt-8 first:mt-6 border-t border-rule pt-6">
          <h3 className="eyebrow text-vermilion-ink">{group.title}</h3>
          <p className="mt-1 text-meta text-muted">{group.blurb}</p>

          <ul className="mt-4 grid gap-x-10 sm:grid-cols-2">
            {group.records.map((record) => {
              const { topic, body } = splitLabel(record.label);
              return (
                <li key={record.id} className="border-b border-rule py-4 last:border-b-0">
                  <div className="flex items-start justify-between gap-x-3">
                    <p className="text-sm font-semibold leading-snug text-ink">
                      {topic ?? group.title}
                    </p>
                    {/* The citation id stays for screen readers and tests; the visible page
                        looks like a finished product, not a debug listing. */}
                    <span className="sr-only">Evidence id: {record.id}</span>
                  </div>
                  <p className="mt-1.5 text-meta leading-relaxed text-ink-2">{body}</p>
                  <p className="mt-2 text-[0.75rem] text-muted">
                    The number behind it&nbsp;·&nbsp;<span className="num">{record.value}</span>
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      {categories.length > 0 && (
        <details className="mt-8 border-t border-rule pt-4">
          <summary className="eyebrow transition-colors hover:text-vermilion-ink">
            Liked and subscribed, category by category ({categories.length})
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
    </details>
  );
}
