import type { ReportPayload } from '@/lib/report/payload';

const STATUS_TONE: Record<string, string> = {
  ok: 'text-ink',
  empty: 'text-muted',
  unavailable: 'text-vermilion-ink',
  truncated: 'text-muted',
};

/** `truncated` is a caveat, not a failure: the read worked and stopped at our own page cap. */
const STATUS_LABEL: Record<string, string> = {
  ok: 'read fine',
  empty: 'nothing there',
  unavailable: "couldn't be read",
  truncated: 'partial',
};

/**
 * Provenance and caveats.
 *
 * PLAN.md asks for this to be treated as a feature rather than a disclaimer, so it states plainly
 * which collections returned data, how many items each contributed, and what the numbers cannot say.
 */
export function SourcesPanel({
  payload,
}: {
  payload: ReportPayload;
}): React.ReactElement {
  const { sources, warnings, counts, demo, timeZone, generatedAt } = payload;

  return (
    <section
      className="reveal mt-8 rounded-2xl bg-white p-6 shadow-lg sm:p-8"
      style={{ animationDelay: '340ms' }}
      aria-labelledby="sources-heading"
    >
      <h2 id="sources-heading" className="section-label">
        05 — Sources and limitations
      </h2>

      <dl className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {[
          { term: 'Liked videos', value: counts.likedVideos },
          { term: 'Subscriptions', value: counts.subscriptions },
          { term: 'Playlists', value: counts.playlists },
          { term: 'Items in playlists', value: counts.playlistItems },
          { term: 'Different channels', value: counts.distinctLikedChannels },
          { term: 'Different categories', value: counts.distinctCategories },
          { term: 'Everything together', value: counts.total },
          { term: 'Time zone', value: timeZone },
        ].map((stat) => (
          <div key={stat.term} className="min-w-0 rounded-xl bg-paper-2 p-4">
            <dt className="eyebrow">{stat.term}</dt>
            <dd className="mt-1.5 break-words text-2xl font-semibold tabular-nums text-ink">
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>

      {sources.length > 0 && (
        <details className="mt-8 border-t border-rule pt-4">
          <summary className="eyebrow transition-colors hover:text-vermilion-ink">
            Where the data came from ({sources.length})
          </summary>
          <table className="mt-4 w-full max-w-2xl border-collapse text-left text-meta">
            <caption className="sr-only">Where the data came from</caption>
            <thead>
              <tr className="border-b border-rule">
                <th scope="col" className="eyebrow py-2 font-normal">
                  Collection
                </th>
                <th scope="col" className="eyebrow py-2 font-normal">
                  Status
                </th>
                <th scope="col" className="eyebrow py-2 text-right font-normal">
                  Items
                </th>
              </tr>
            </thead>
            <tbody>
              {sources.map((source) => (
                <tr key={source.source} className="border-b border-rule">
                  <td className="py-2 text-ink">{source.source}</td>
                  <td className={`py-2 ${STATUS_TONE[source.status] ?? 'text-muted'}`}>
                    {STATUS_LABEL[source.status] ?? source.status}
                  </td>
                  <td className="num py-2 text-right text-muted">{source.itemCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      <div className="mt-8 rounded-2xl bg-tint p-6">
        <h3 className="text-title font-bold text-ink">What this report cannot say</h3>
        <ul className="mt-4 max-w-3xl space-y-3 text-meta leading-relaxed text-ink-2">
          <li>
            YouTube does not expose viewing history or time spent to any app. This report is built from
            what you collected — likes, saved playlists, subscriptions — and never claims what was
            opened, how far it got, or how long anything took.
          </li>
          <li>
            The liked-videos list can come back smaller than the account really is, so these counts
            describe what that collection showed us, not the whole account.
          </li>
          {warnings.map((warning) => (
            <li key={warning.code}>
              <span className="num text-vermilion-ink">{warning.code}</span> — {warning.message}
              {warning.affected > 0 && (
                <span className="text-muted"> ({warning.affected} items)</span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-8 border-t border-rule pt-4 text-meta text-muted">
        <p>
          {demo.provenance === 'live' ? 'Live account' : 'Demo library'}{' '}
          <span className="text-ink-2">{demo.label}</span>
          {demo.provenance === 'synthetic' ? ` (${demo.fixture})` : ''} · {demo.provenance} data ·
          generated {generatedAt}
        </p>
        <p className="mt-2">{demo.note}</p>
      </div>
    </section>
  );
}
