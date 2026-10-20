import type { ReportPayload } from '@/lib/report/payload';

/**
 * The headline number: backend-computed, never taken from the model.
 *
 * The bands are presentation only — they label the same 0-100 number the score layer produced and
 * cannot change it.
 */
function bandFor(score: number): string {
  if (score <= 33) return 'Mild';
  if (score <= 66) return 'Moderate';
  return 'Serious';
}

const BAND_SCALE = [
  { range: '0–33', label: 'Mild' },
  { range: '34–66', label: 'Moderate' },
  { range: '67–100', label: 'Serious' },
];

export function ScoreGauge({
  score,
  confidence,
  components,
}: {
  score: number;
  confidence: ReportPayload['confidence'];
  components: ReportPayload['scoreComponents'];
}): React.ReactElement {
  const band = bandFor(score);
  const clamped = Math.min(100, Math.max(0, score));

  return (
    <section className="reveal surface p-6 sm:p-8" aria-labelledby="score-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="score-heading" className="section-label">
          01 — Brain-rot score
        </h2>
        <span className="eyebrow">
          confidence <span className="text-ink-2">{confidence}</span>
        </span>
      </div>

      <div className="mt-6 flex flex-wrap items-end gap-x-7 gap-y-2">
        <p className="score-in num text-[clamp(3.5rem,11vw,6.75rem)] font-bold leading-[0.8] text-ink">
          {score}
          <span className="ml-2 text-title font-normal text-muted">/100</span>
        </p>
        <p className="mb-3 text-title font-bold text-vermilion-ink">{band}</p>
      </div>

      <div className="mt-8">
        <div
          className="h-2.5 w-full overflow-hidden rounded-full bg-paper-2"
          role="img"
          aria-label={`Brain-rot score ${score} out of 100, in the ${band.toLowerCase()} band`}
        >
          <div className="meter-fill h-full bg-vermilion" style={{ width: `${clamped}%` }} />
        </div>
        <div className="grid grid-cols-3 gap-x-4">
          {BAND_SCALE.map((entry) => {
            const active = entry.label === band;
            return (
              <p
                key={entry.label}
                className={`eyebrow border-t pt-2 ${
                  entry.label === 'Moderate' ? 'text-center' : entry.label === 'Serious' ? 'text-right' : ''
                } ${active ? 'border-vermilion text-vermilion-ink' : 'border-rule text-muted'}`}
              >
                {entry.range} · {entry.label}
              </p>
            );
          })}
        </div>
      </div>

      <details className="mt-8 border-t border-rule pt-4">
        <summary className="eyebrow transition-colors hover:text-vermilion-ink">
          Where that number comes from
        </summary>
        <p className="mt-3 max-w-2xl text-meta leading-relaxed text-muted">
          Every habit below nudges the score up a little, by however much it is worth.
        </p>
        <ul className="mt-5 max-w-3xl">
          {components.map((component) => (
            <li
              key={component.id}
              className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 border-b border-rule py-2.5"
            >
              <span className="text-meta text-ink-2">
                {component.label}
                <span className="text-muted"> · worth {Math.round(component.weight * 100)}% of the score</span>
              </span>
              <span className="num text-meta text-muted">
                measured {component.raw}, scaled {component.normalized.toFixed(2)}
              </span>
              <span className="col-span-2 mt-1.5 block h-1 w-full bg-paper-2" aria-hidden="true">
                <span
                  className="block h-full bg-ink-2"
                  style={{ width: `${Math.max(1, component.normalized * 100)}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
