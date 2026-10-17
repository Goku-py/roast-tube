import type { ReportPayload } from '@/lib/report/payload';
import { EvidencePanel } from './evidence-panel';
import { ScoreGauge } from './score-gauge';
import { SourcesPanel } from './sources-panel';

/**
 * The report.
 *
 * Two kinds of text are kept visibly apart: `roast.*` is model-or-template prose (untrusted, rendered
 * as text and nothing else), while the score and archetype are backend facts copied straight from the
 * analysis. Nothing here uses innerHTML, and no client-side data fetching happens in this component,
 * so it renders identically from a server page or inside the client demo action.
 *
 * Laid out as a stack of white cards on the light canvas: a masthead strip, the deck, the score in its
 * own panel, then one card per numbered section.
 */

function Citations({ ids }: { ids: readonly string[] }): React.ReactElement {
  return (
    <span className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
      {ids.map((id) => (
        <span key={id} className="cite">
          {id}
        </span>
      ))}
    </span>
  );
}

export function ReportDashboard({ payload }: { payload: ReportPayload }): React.ReactElement {
  const { roast, archetype, archetypeRunnersUp, redFlags, confidence, demo, notes, counts } = payload;
  const thin = confidence === 'low' || archetype.id === 'insufficient-data';

  return (
    <article>
      {/* Cover masthead. */}
      <div className="reveal flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 rounded-2xl bg-white p-6 shadow-lg">
        <p className="eyebrow text-vermilion-ink">
          {demo.provenance === 'live' ? 'Live account · your own library' : 'Demo · synthetic data'}
        </p>
        <p className="eyebrow">
          {roast.source === 'template' ? 'written deterministically, no model' : `written by ${roast.model}`}
          {roast.droppedLines > 0 && (
            <span className="text-vermilion-ink"> · {roast.droppedLines} line(s) rejected</span>
          )}
        </p>
      </div>

      <p className="eyebrow mt-8">Case file · {demo.fixture}</p>

      {/* The deck: the report's own verdict sentence, set as a piece of writing. */}
      <h1 className="mt-4 max-w-4xl text-headline font-bold text-ink">{roast.headline.text}</h1>
      <Citations ids={roast.headline.evidenceIds} />

      {/* 01 — the score, in its own panel. */}
      <div className="mt-8">
        <ScoreGauge score={payload.score} confidence={confidence} components={payload.scoreComponents} />
      </div>

      {/* 02 — the personality, given the largest type on the page. */}
      <section
        className="relative mt-8 rounded-2xl bg-white p-6 shadow-lg sm:p-8"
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

        <p className="mt-4 text-cover font-bold text-ink">{archetype.label}</p>

        <p className="mt-7 max-w-prose text-title text-ink-2">{roast.archetypeLine.text}</p>
        <Citations ids={roast.archetypeLine.evidenceIds} />

        <p className="eyebrow mt-6 normal-case tracking-normal">
          Selected by rule id <span className="text-vermilion-ink">{archetype.id}</span> · match
          strength {Math.round(archetype.score * 100)}%
        </p>

        {archetypeRunnersUp.length > 0 ? (
          <details className="mt-5 border-t border-rule pt-3">
            <summary className="eyebrow transition-colors hover:text-vermilion-ink">
              Runners-up ({archetypeRunnersUp.length})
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
            No runner-up cleared the threshold, so this label is the only one the data supports.
          </p>
        )}

        {notes.length > 0 && (
          <details className="mt-3 border-t border-rule pt-3">
            <summary className="eyebrow transition-colors hover:text-vermilion-ink">
              Generation notes ({notes.length})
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
        <section className="reveal mt-8 rounded-2xl border border-vermilion bg-tint p-6 sm:p-8" role="status">
          <h2 className="eyebrow text-vermilion-ink">Not much to go on</h2>
          <p className="mt-3 max-w-3xl text-lede text-ink-2">
            {counts.total === 0
              ? 'This library came back empty, so there is nothing to analyse and nothing to accuse you of. Connect real data to produce a report with substance.'
              : 'There were too few items for a report that means anything, so the archetype is withheld rather than guessed at and no red flags are claimed. The counts below are still exact.'}
          </p>
        </section>
      )}

      {/* 03 — the roast itself. */}
      <section
        className="reveal mt-8 rounded-2xl bg-white p-6 shadow-lg sm:p-8"
        style={{ animationDelay: '160ms' }}
        aria-labelledby="roast-heading"
      >
        <h2 id="roast-heading" className="section-label">
          03 — The roast
        </h2>

        <ol className="mt-2 max-w-3xl">
          {roast.roastLines.map((line) => (
            <li key={line.text} className="border-b border-rule py-5 last:border-b-0">
              <p className="prose-roast">{line.text}</p>
              <Citations ids={line.evidenceIds} />
            </li>
          ))}
        </ol>

        {roast.habitNotes.length > 0 && (
          <div className="mt-8 border-t border-rule pt-6">
            <h3 className="eyebrow">Side notes</h3>
            <ul className="mt-4 grid gap-x-12 lg:grid-cols-2">
              {roast.habitNotes.map((note) => (
                <li key={note.text} className="border-t border-rule py-3">
                  <p className="text-meta leading-relaxed text-ink-2">{note.text}</p>
                  <Citations ids={note.evidenceIds} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {redFlags.length > 0 && (
        <section
          className="reveal mt-8 rounded-2xl bg-white p-6 shadow-lg sm:p-8"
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
    </article>
  );
}
