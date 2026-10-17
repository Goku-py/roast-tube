/**
 * The scanning indicator, shared by the in-page scan and the deep link's loading state.
 *
 * It says only what is happening — the account is being read with read-only access — and it refuses
 * to invent progress: there is no percentage and no step count, because the reads have no reportable
 * progress. Motion is transform-only and reverts under `prefers-reduced-motion`, so the message
 * still reads when the sweep is switched off.
 */

export function ScanAnimation(): React.ReactElement {
  return (
    <div role="status" aria-live="polite">
      <div className="rounded-2xl bg-paper-2 px-6 py-7 sm:px-8">
        <p className="eyebrow text-vermilion-ink">Working</p>
        <p className="mt-2 text-lede font-medium text-ink">Scanning your YouTube account…</p>
        <p className="mt-2 max-w-prose text-meta text-muted">
          Reading your likes, saved playlists and subscriptions, then counting them. Nothing is read
          from your account until this scan runs.
        </p>

        <div
          aria-hidden="true"
          className="mt-6 h-2 w-full overflow-hidden rounded-full bg-rule"
        >
          <div className="scan-sweep h-2 w-1/3 rounded-full bg-gradient-to-r from-ember to-red-700" />
        </div>
      </div>
    </div>
  );
}
