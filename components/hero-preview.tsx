/**
 * A sketch of the report, sitting in the hero's right column.
 *
 * It is furniture, not data: the three tiles mirror the report's own shape (the score band, the four
 * counts, the archetype chip) using the same tokens and badges the live report uses, so the visitor
 * sees what they are being asked for before they connect. Every number-shaped slot holds an em dash
 * rather than a plausible figure, because a real-looking score here would be a claim about a library
 * that has not been read yet — and the page's whole argument is that it never invents one.
 *
 * Server component, no client JavaScript, no images. It is decorative, so the whole grid is hidden
 * from assistive technology; the copy beside it carries the meaning. Below `lg` the tiles stack in
 * one column, at `lg` they sit in two staggered columns, and at `xl` — where the hero's right column
 * is finally wide enough for three — in three, like an editorial media grid. Each tile is offset
 * further down than the one before, so the group reads as a stagger rather than a strip, and every
 * tile is sized to survive the ~178px column that `xl` gives it, because the archetype stamp and the
 * collection names cannot wrap.
 */

const BANDS = [
  { range: '0–33', label: 'Mild' },
  { range: '34–66', label: 'Notable' },
  { range: '67–100', label: 'Severe' },
] as const;

/** The four collections the scan reads, in the order the report lists them. */
const COLLECTIONS = ['Liked videos', 'Saved videos', 'Playlists', 'Subscriptions'] as const;

export function HeroPreview(): React.ReactElement {
  return (
    <div
      aria-hidden="true"
      className="grid gap-4 lg:grid-cols-2 lg:items-start lg:gap-5 xl:grid-cols-3"
    >
      {/* 01 — The verdict: a score band, with the score itself left blank. */}
      <div className="surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="section-label">01 — The verdict</p>
          <span className="stamp stamp-sm stamp-muted">Preview</span>
        </div>

        <p className="num mt-5 text-4xl leading-none text-ink">
          —<span className="ml-2 text-title font-normal text-muted">/100</span>
        </p>
        <p className="mt-3 text-meta leading-relaxed text-muted">
          The number lands here once your own library has been counted on the server.
        </p>

        <div className="mt-5 h-2 w-full rounded-full bg-paper-2" />
        <dl>
          {BANDS.map((band) => (
            <div
              key={band.label}
              className="flex items-baseline justify-between gap-2 border-t border-rule py-2"
            >
              <dt className="eyebrow">{band.label}</dt>
              <dd className="text-meta text-muted">{band.range}</dd>
            </div>
          ))}
        </dl>
      </div>

      {/* 02 — The reading: one line per collection, counted rather than interpreted. Offset a step
          down so the three tiles read as a staggered grid rather than a strip. */}
      <div className="surface p-5 lg:mt-12">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="section-label">02 — The reading</p>
          <span className="stamp stamp-sm stamp-muted">Counted</span>
        </div>

        <ul className="mt-5">
          {COLLECTIONS.map((collection) => (
            <li
              key={collection}
              className="flex items-baseline justify-between gap-2 border-b border-rule py-3 last:border-b-0 last:pb-0"
            >
              <span className="text-sm text-ink-2">{collection}</span>
              <span className="num text-sm text-muted">—</span>
            </li>
          ))}
        </ul>

        <p className="mt-4 text-meta leading-relaxed text-muted">
          Counts, not opinions. It takes no position on what you watched.
        </p>
      </div>

      {/* 03 — The label: one archetype, picked by the score rather than by the writer. Offset further
          than the second, which is what makes the column read as a stagger. */}
      <div className="surface p-5 lg:mt-24">
        <p className="section-label">03 — The label</p>
        <p className="mt-3 text-meta leading-relaxed text-muted">
          One archetype, assigned from the score. The writing engine cannot move it.
        </p>
        <span className="stamp mt-5">Your archetype</span>
      </div>
    </div>
  );
}
