import type { ReportPayload } from '@/lib/report/payload';
import { EvidencePanel } from './evidence-panel';
import { ScoreGauge } from './score-gauge';
import { SourcesPanel } from './sources-panel';
import { ShareModal } from '../share-modal';

/**
 * The report.
 *
 * Two kinds of text are kept visibly apart: `roast.*` is model-or-template prose (untrusted, rendered
 * as text and nothing else), while the score and archetype are backend facts copied straight from the
 * analysis. Nothing here uses innerHTML, and no client-side data fetching happens in this component,
 * so it renders identically from a server page or inside the client demo action.
 *
 * Laid out as a stack of borderless tiles: a masthead strip, the deck, the score in its own panel,
 * then one tile per numbered section. The fill separates each one from the page; the hairlines that
 * remain are dividers inside a tile.
 */

/** Kept for screen readers and tests; the visible page looks like a finished product. */
function Citations({ ids }: { ids: readonly string[] }): React.ReactElement | null {
  if (ids.length === 0) return null;
  return (
    <span className="sr-only">Backed by evidence: {ids.join(', ')}</span>
  );
}

export function ReportDashboard({ payload, shareId, shareUrl, name = null, picture = null }: { payload: ReportPayload; shareId?: string | null; shareUrl?: string | null; name?: string | null; picture?: string | null }): React.ReactElement {
  const { roast, archetype, archetypeRunnersUp, redFlags, confidence, demo, notes, counts } = payload;
  const thin = confidence === 'low' || archetype.id === 'insufficient-data';

  return (
    <article>
      {/* Cover masthead — provenance only; the receipts pointer lives with the evidence fold. */}
      <p className="eyebrow text-vermilion-ink">
        {demo.provenance === 'live' ? 'Live account · your own library' : 'Demo · synthetic data'}
      </p>

      {/* The deck: the report's own verdict sentence, set as a piece of writing. */}
      <h1 className="mt-4 max-w-4xl text-headline text-ink">{roast.headline.text}</h1>
      <Citations ids={roast.headline.evidenceIds} />

      {/* 01 — the score, in its own panel. */}
      <div className="mt-8">
        <ScoreGauge score={payload.score} confidence={confidence} components={payload.scoreComponents} />
      </div>

      {/* 02 — the personality, given the largest type on the page. */}
      <section
        className="relative mt-8 surface p-6 sm:p-8"
        aria-labelledby="archetype-heading"
      >
        <h2 id="archetype-heading" className="section-label">
          02 — Archetype
        </h2>

        {/* The publication's insignia, pressed beside the verdict. Decorative; the section is
            already named by its heading. */}
        <span className="stamp stamp-sm absolute right-8 top-8 hidden sm:inline-flex" aria-hidden="true">
          Verdict
        </span>

        <p className="mt-4 font-cover text-cover text-ink">{archetype.label}</p>

        <p className="mt-7 max-w-prose text-title text-ink-2">{roast.archetypeLine.text}</p>
        <Citations ids={roast.archetypeLine.evidenceIds} />

        <p className="eyebrow mt-6 normal-case tracking-normal">
          Matched by the archetype rules ·{' '}
          {Math.round(archetype.score * 100)}% fit
        </p>

        {archetypeRunnersUp.length > 0 ? (
          <details className="mt-5 border-t border-rule pt-3">
            <summary className="eyebrow transition-colors hover:text-vermilion-ink">
              Close calls ({archetypeRunnersUp.length})
            </summary>
            <ul className="mt-3 max-w-lg">
              {archetypeRunnersUp.map((match) => (
                <li
                  key={match.id}
                  className="flex items-baseline justify-between gap-4 border-b border-rule py-1.5 text-meta"
                >
                  <span className="text-ink-2">{match.label}</span>
                  <span className="num text-muted">{Math.round(match.score * 100)}%</span>
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <p className="mt-5 max-w-prose border-t border-rule pt-3 text-meta text-muted">
            No other label came close, so this is the only one the data backs.
          </p>
        )}

        {notes.length > 0 && (
          <details className="mt-3 border-t border-rule pt-3">
            <summary className="eyebrow transition-colors hover:text-vermilion-ink">
              Notes on the writing ({notes.length})
            </summary>
            <ul className="mt-3 max-w-prose space-y-2 text-meta leading-relaxed text-muted">
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {thin && (
        <section className="reveal mt-8 rounded-tile border border-vermilion bg-tint p-6 sm:p-8" role="status">
          <h2 className="eyebrow text-vermilion-ink">Not much to go on</h2>
          <p className="mt-3 max-w-3xl text-lede text-ink-2">
            {counts.total === 0
              ? 'This library came back empty, so there is nothing to analyse and nothing to accuse you of. Connect an account that has something in it and this report has something to work with.'
              : 'There were too few items for a report that means anything, so the archetype is withheld rather than guessed at and no red flags are claimed. The counts below are still exact.'}
          </p>
        </section>
      )}

      {/* 03 — the roast itself. */}
      <section
        className="reveal mt-8 surface p-6 sm:p-8"
        style={{ animationDelay: '160ms' }}
        aria-labelledby="roast-heading"
      >
        <h2 id="roast-heading" className="section-label">
          03 — The roast
        </h2>

        <ol className="mt-2 max-w-3xl">
          {roast.roastLines.slice(0, 4).map((line) => (
            <li key={line.text} className="border-b border-rule py-5 last:border-b-0">
              <p className="prose-roast">{line.text}</p>
              <Citations ids={line.evidenceIds} />
            </li>
          ))}
        </ol>

        {roast.roastLines.length > 4 && (
          <details className="mt-2 border-t border-rule pt-3">
            <summary className="eyebrow cursor-pointer transition-colors hover:text-vermilion-ink">
              Read the other {roast.roastLines.length - 4} lines
            </summary>
            <ol className="mt-2 max-w-3xl">
              {roast.roastLines.slice(4).map((line) => (
                <li key={line.text} className="border-b border-rule py-5 last:border-b-0">
                  <p className="prose-roast">{line.text}</p>
                  <Citations ids={line.evidenceIds} />
                </li>
              ))}
            </ol>
          </details>
        )}

        {roast.habitNotes.length > 0 && (
          <details className="mt-8 border-t border-rule pt-6">
            <summary className="eyebrow cursor-pointer transition-colors hover:text-vermilion-ink">
              Side notes ({roast.habitNotes.length})
            </summary>
            <ul className="mt-4 grid gap-x-12 lg:grid-cols-2">
              {roast.habitNotes.map((note) => (
                <li key={note.text} className="border-t border-rule py-3">
                  <p className="text-meta leading-relaxed text-ink-2">{note.text}</p>
                  <Citations ids={note.evidenceIds} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {redFlags.length > 0 && (
        <section
          className="reveal mt-8 surface p-6 sm:p-8"
          style={{ animationDelay: '220ms' }}
          aria-labelledby="flags-heading"
        >
          <h2 id="flags-heading" className="section-label">
            Flagged · {redFlags.length}
          </h2>

          <ul className="mt-4 grid gap-x-12 lg:grid-cols-2">
            {redFlags.map((flag) => (
              <li key={flag.id} className="flag">
                <p className="font-display text-title">{flag.title}</p>
                <p className="mt-2 max-w-prose text-meta leading-relaxed text-ink-2">{flag.detail}</p>
                <Citations ids={flag.evidenceIds} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <EvidencePanel
        evidence={payload.evidence}
        categories={payload.categories}
        keywords={payload.keywords}
      />
      <SourcesPanel payload={payload} />
      {shareId != null && (
        <ShareModal payload={payload} name={name} picture={picture} shareId={shareId} shareUrl={shareUrl ?? null} />
      )}
    </article>
  );
}
