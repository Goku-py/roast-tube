# Design.md — RoastTube design system & design state

> Living document. Update it whenever the visuals, theme system or component furniture changes.
> Last updated: 2026-10-19 (light-only theme; OG card token-aligned; CTAs and copy-link fixed).

## Update log

| Date | Change |
|------|--------|
| 2026-10-19 | Drawer removed: the header is now an always-visible navbar (section links + CTA; wraps on small screens); nav-drawer.tsx deleted. Also: evidence panel redesigned into plain-English grouped proof cards. |
| 2026-10-20 | **Short-by-default report:** the default view is now the verdict — provenance line, headline, score gauge, archetype, the first four roast lines, and red flags. Everything else folds: the remaining roast lines ("Read the other N lines"), side notes, the whole evidence panel (summary shows the fact count), and the source table (already folded). Three redundant meta lines above the headline were removed. Nothing is deleted — closed `<details>` still render their content for citations and tests. |
| 2026-10-20 | **Scan page gets the card's vibe:** cream canvas with soft vermilion/brass blobs, a rotated "COMPUTED / NOT CHARMED" stamp beside the eyebrow (no "certified" claim — nothing certifies this), a punchy "Your shelf is about to get roasted." headline, three trust chips instead of a paragraph, and the scan panel in a soft rounded surface. Scanning copy now reads "Scanning your shelf. Counting the damage." and the idle hint is one line. Honesty facts stay in the chips/footer, not in a wall of text. |
| 2026-10-20 | **Share card polish:** headlines scale with length (30/34/37/44px) instead of a fixed 150px clip, so the full sentence renders; the band chip baseline-aligns with the score; the preview now shows the real name/photo — `/api/analyze/library` returns the session profile, `LiveRoast` and `/report/live` pass it into `ReportDashboard` → `ShareModal`, so preview and PNG match. |
| 2026-10-20 | **Share card redesign + overlay preview:** the card is now a portrait poster — cream canvas, ink border, vermilion "COMPUTED / NOT CHARMED" stamp (rotated 6°), archetype pill, 150px score with a Mild/Moderate/Serious chip, decorative tint blobs, and a footer with the name and a "Get roasted too" pill. `ShareModal` is the third client island: a translucent scrim (`ink/70` + blur) opens a dialog with a scaled live preview of the same `ShareCard` and two buttons — Download (the PNG) and Copy link (clipboard with a "Copied!" state), closable via ×, scrim click and Escape. Card tokens gained `tint`, `tint-2`, `ember-ink`. |
| 2026-10-20 | **OG card render fix:** the PNG route returned 500s because Satori ignores stylesheets and requires an explicit `display` on every multi-child element. `ShareCard` now carries inline styles (from `card-theme.ts`) and the route's `CARD_CSS`/`<style>` block is gone; the avatar `<img>` declares width/height so no remote measurement is needed. The card's look now also reaches the web share page, which had no card CSS before. Regression test `tests/unit/og-share-card.test.ts` renders real PNG bytes. |
| 2026-10-20 | **Publish readiness:** `/privacy` (what is read, the 24h share card, the session cookie, Gemini), `robots.txt` + `sitemap.xml`, canonical/OG/Twitter metadata via `app/site.ts` (`BASE_URL`), Search Console verification, `noindex` on share and live-report pages, share links get a real OG image, a site-wide 1200×630 `app/opengraph-image.tsx`, a styled 404, and no analytics script (Vercel Analytics is unavailable on this plan, so `/privacy` says none is collected). Behaviour: share links move to Upstash in production (24h, 200 cap, in-memory fallback), scans are limited to 6 per account per 10 minutes, and `README.md` + `PUBLISH.md` document setup and launch. |
| 2026-10-19 | **Light-only theme:** ThemeToggle component, pre-paint theme script, dark palette and dark-only flourishes (spotlight, dot-grid, drift/story utilities) removed; update-log entry + §2/§3 rewritten. |
| 2026-10-19 | P1 batch: OG share card switched to light-theme tokens via `src/lib/share/card-theme.ts` (+ contract test) and renders in the default sans (real fonts deferred); `#/scan` CTA fixes; share copy-link now absolute. |
| 2026-10-19 | **UX batch:** the scan lives on its own `/scan` page (landing's inline scan section replaced by a routed CTA; signed-out scan POSTs redirect back to `/scan?auth=…`); `LiveRoast` gains `autoStart`; evidence-panel `[id]` chips hidden behind `sr-only` (prod-look); header/footer logo = favicon's flame via `components/brand-flame.tsx`; `AuthNotice` extracted and shared by both pages. |
| 2026-10-20 | **Updates section:** `components/newsletter-section.tsx` (client component) added after the FAQ; NAV gains `#updates`. Honest stub — email is local-only, caption says so; promises list covers selling/unsubscribe/storage/spam. |
| 2026-10-19 | **Sitewide tag sweep:** every raw `[kind:id]` citation chip hidden (`Citations` in `report-dashboard.tsx` now renders `sr-only` text — one choke point covers the live report, the share page and the scan page); "Case file · live", "written by {model} · N line(s) cut" and "Picked by the {archetype.id} rule" debug copy replaced with reader-facing lines; `.cite` chip CSS removed; gauge band scale labels aligned left / center / right under their spans (ui-report tests updated to match). |
| 2026-10-19 | First written-down version: tokens, theme system, typography, components, motion, accessibility, known drift. Based on the Phase 5 "go live-only" state of the code. |

---

## 1. Design direction (what the site is trying to be)

Soft, playful, and a little irreverent — but editorially honest. The report reads like a
publication's case file rather than a dashboard: a masthead strip, a deck (verdict headline),
one dominant archetype heading, cited roast lines, evidence panels. Cards carry **borders +
soft shadows**, not fill-only tiles. Warm "ember" accents; nothing neon.

Rules the design already commits to (from code comments + copy):

- **Light theme only.** No toggle, no stored preference, no dark palette (decided 2026-10-19).
- **One dominant element per screen** — the hero headline (or the archetype line in the report).
- **Every colour is a token.** Nothing in the app shell hard-codes a hex (one exception: the
  OG share-card renderer, see §8).
- **Citations are furniture.** Evidence ids render as small tinted chips beside every claim.
- **No fake data, no sample library.** Copy promises "nothing is read until you connect", and
  empty/thin states say so plainly.

---

## 2. Theme system (light only)

The product is **light-theme only**, by decision on 2026-10-19. There is no toggle, no stored
preference and no dark palette:

- `app/globals.css` `:root` is the only theme; `color-scheme: light` keeps form controls and
  scrollbars native.
- No pre-paint script, no `data-theme` attribute, no `localStorage['roasttube-theme']`.
- `components/theme-toggle.tsx` was deleted; `components/card-theme.ts` for the OG PNG keeps
  the same light values by design.
- All colour pairings clear WCAG AA at the sizes they are used; the axe suite runs over the
  app's pages.

---

## 3. Colour tokens (`@theme` in `app/globals.css`)

### Light

| Token | Value | Use |
|-------|-------|-----|
| `--color-paper` | `#fafaf9` | page canvas |
| `--color-paper-2` | `#f4f5f7` | banded sections |
| `--color-white` | `#ffffff` | text on accent fills |
| `--color-tile` | `#ffffff` | card fill |
| `--color-ink` | `#1f2937` | primary text |
| `--color-ink-2` / `--color-muted` | `#4b5563` | secondary text |
| `--color-rule` / `--color-line` | `#e4e7ee` | hairlines, card borders |
| `--color-vermilion` | `#ea580c` | primary action colour |
| `--color-vermilion-ink` | `#9a3412` | accent text on light bg |
| `--color-brass` | `#b45309` | highlight |
| `--color-ember` | `#c2410c` | button fill, stamps |
| `--color-ember-ink` | `#7c2d12` | darker ember text / selection |
| `--color-tint` | `#fff7ed` | wash backgrounds, cite chips |
| `--color-tint-2` | `#ffedd5` | stronger wash (FAQ, selection) |

### Dark (`:root[data-theme='dark']`) — REMOVED

The dark palette was deleted with the theme switch on 2026-10-19. The escape hatch lives in
git history (this file's earlier versions and `app/globals.css` history) if a dark theme is
ever wanted back.

| Token | Value |
|-------|-------|
| `--color-paper` | `#0f172a` |
| `--color-paper-2` / `--color-tile` | `#1e293b` |
| `--color-ink` | `#f8fafc` |
| `--color-ink-2` | `#cbd5e1` |
| `--color-muted` | `#94a3b8` |
| `--color-rule` / `--color-line` | `#334155` |
| `--color-vermilion` | `#ff6b35` |
| `--color-vermilion-ink` | `#fdba74` |
| `--color-brass` | `#ff9500` |
| `--color-ember` | `#ff4500` |
| `--color-ember-ink` | `#ffad60` |
| `--color-tint` | `#241809` |
| `--color-tint-2` | `#451a03` |

Card radius `--radius-card: 16px`; shadows `--shadow-card` / `--shadow-card-hover`
(ink at 6% / 10%). Card hover lifts the shadow and warms the border to vermilion.

---

## 4. Typography

- **One face, two weights:** Inter 400 + 600, self-hosted via `next/font/google`
  (`--font-inter`, `display: swap`, latin subset). Nothing loads from fonts.googleapis.com —
  the e2e suite asserts all requests stay on-origin. Weight 600 replaces synthetic bold
  everywhere (headings, buttons, stamps, eyebrows).
- All display font tokens (`--font-serif`, `--font-cover`, `--font-display`, `--font-mono`)
  deliberately alias **Inter** — the report is one voice, not five.
- Size ramp (tokens with line-heights, some tracking):
  - `--text-hero: clamp(2rem, 6vw, 4.5rem)` @ 1.1, tracked −0.02em (landing h1)
  - `--text-cover: clamp(3rem, 10vw, 6rem)` (the archetype label — largest type in the report)
  - `--text-headline: 1.875rem` (section verdicts, report headline)
  - `--text-title: 1.25rem`, `--text-lede: 1.125rem` @ 1.7, `--text-meta: 0.8125rem` @ 1.55
  - `.prose-roast` — clamp(1.125rem, 1.6vw, 1.375rem) @ 1.7, the reading voice
- Numbers: `.num`, `dd`, `time` are tabular-nums (kept on Inter even though the token is
  named `mono`).
- `h1/h2/h3` get `text-wrap: balance`; paragraphs `text-wrap: pretty`.

---

## 5. Component library (CSS layer, `app/globals.css`)

| Class | Shape |
|-------|-------|
| `.card` / `.surface` / `.fragment` / `.fragment-white` | token card: tile fill, 1px rule border, 16px radius, soft shadow |
| `.stamp` / `.stamp-sm` / `.stamp-muted` | pill chip: ember fill (or ink wash), uppercase 600 at 0.6875rem |
| `.eyebrow` / `.section-label` | uppercase micro-label; label variant in vermilion-ink |
| `.pull`, `.prose-roast` | lede and roast reading voices |
| `.cite` | inline evidence-id chip: mono 0.6875rem, vermilion-ink on tint |
| `.rule` / `.rule-ink` / `.flag` | hairline dividers; `.flag` rows tint on hover |
| `.btn` / `.btn-primary` / `.btn-ghost` | pill buttons; primary = ember fill, ghost = bordered |
| `.halftone`, `.tilt-l/r` | kept as no-ops so old collage markup can't reintroduce textures |

React furniture:

- Landing header: plain visible navbar — logo (the `BrandFlame` inline SVG, identical to the
  favicon's flame, replaced the earlier 🔥 emoji in the header and the footer) left; the
  section links (The shelf / The verdict / How it works) and a "Roast my YouTube" CTA sit
  openly on the right (wraps to a second row on very small screens; no drawer, nothing
  hidden). Hero: `HeroPreview` (preview tiles), `ScanAnimation` (the scanning sweep panel).
  The former `nav-drawer.tsx` was removed.
- Scan page (`app/scan/page.tsx`): the workflow's own URL — labelled navbar (same flame
  wordmark), `AuthNotice` banner for `?auth=` markers, "Read your own shelf." headline, and
  `LiveRoast autoStart` so an already-connected visitor's scan begins on arrival; the
  landing page's former inline `#scan` section became a short routed CTA ("Open the scan").
- Landing page (`app/page.tsx`): sections The shelf → The verdict → Evidence → How it works →
  FAQ → Updates (nav is four links: #shelf, #verdict, #decision, #updates). The `#updates`
  section is a newsletter stub (`components/newsletter-section.tsx`, client component): email
  field + "Notify me", the four data promises (no selling, unsubscribe anytime, stored
  securely, no spam), and a caption that says plainly nothing leaves the browser until a real
  list service is wired up — the confirmation is local state only.
- Report: `ReportDashboard` (masthead → headline → `ScoreGauge` → archetype panel → roast
  lines → red flags → `EvidencePanel` → `SourcesPanel` → `ShareModal`), `ScoreGauge`
  (animated meter + component breakdown). `EvidencePanel` groups proof records into
  plain-English families — big picture, categories, title words, hours, length, obscurity,
  freshness, pace, follow-vs-like, focus — each card showing a subject line, the sentence,
  and "the number behind it" (the raw record id stays for screen readers, `sr-only`).
- Share: `ShareCard` (avatar, name, headline, archetype, score, CTA), `ShareModal`
  (native `<details>`; PNG download + copy-link input).

---

## 6. Motion rules

- **Transform-only.** Every keyframe animates `transform` (translate/scale) — never opacity.
  Reason is written in the CSS: an opacity-fade variant left text below AA contrast mid-riser
  on every load and axe flagged it. Rises now move a solid block.
- Utilities: `.reveal` (rise 560ms), `.score-in` (settle 620ms), `.meter-fill` (sweep 900ms),
  `.scan-sweep` (1400ms infinite), `.drift` (18s), `.story-rise`/`.story-drift`
  (scroll-driven via `animation-timeline: view()` behind `@supports`, opt-out of
  `prefers-reduced-motion`).
- `prefers-reduced-motion: reduce` kills every animation and turns `scroll-behavior` off.
- Landing page opts into Next 16's scroll-behaviour override via
  `<html data-scroll-behavior="smooth">`, so route changes snap and in-page anchors stay smooth.

---

## 7. Accessibility commitments

- Skip-to-content link rendered first in `<body>`; visible on focus.
- `:focus-visible` outline: 2px ember, 2px offset.
- Auth-failure notices render as `role="status"` banners; scan errors/reconnect as
  `role="alert"`; thin-data report banner as `role="status"`.
- Decorative elements carry `aria-hidden="true"`; the archetype "Verdict" stamp is labelled by
  the section heading.
- Share-card avatar `alt=""` (decorative) while the person's name sits in real text.
- The report keeps untrusted model prose as **text only** — no `innerHTML` anywhere in
  `ReportDashboard`.
- axe suite passes over the light-only pages (see §9 for what has actually been verified).

---

## 8. Known drift / issues the design still carries

Resolved on 2026-10-19 (P1 batch): dead `/scan` links, the relative copy-link in the share
modal, and the OG card's fake fonts + off-token hexes; the OG card renders with light-theme
token values from `src/lib/share/card-theme.ts` (a contract test pins them to
`app/globals.css`). Resolved same day (UX batch): the scan moved to its own `/scan` page and
every CTA routes there (`/scan` / `/#decision` per context); the evidence panel's debug
`[id]` tags are hidden (`sr-only`) so the report reads like a finished product; the
header/footer wordmark uses the favicon's own flame SVG (`components/brand-flame.tsx`).

Still open:

1. **Split-side share-person identity:** the report-dashboard's ShareModal gets
   `name:null picture:null` from ReportDashboard, so a PNG downloaded from inside the report
   shows "Someone" even though the session knows the name/photo (P2.2).
2. **NAV array sits in `app/page.tsx` only** (the drawer was deleted) — no dup left, but the
   scan page's navbar hand-writes its one link; fine until a second page nav is needed.
3. **OG card in the default sans:** real `next/og` font loading deferred to P2 (see the
   `shortcut:` comment in `app/api/og/share/route.tsx`). The OG card is light by design — the
   app has no dark theme.

---

## 9. Verification status (checked 2026-10-19, post-P1 batch)

- `npm run test` — 26 files, **508/508 unit tests passed** (includes the new
  api-share, og-card-theme suites and payload round-trip checks).
- `npm run typecheck` — clean.
- Playwright production suite — **16/16 passed** (desktop + mobile chrome: landing copy, no
  offsite requests, scan endpoint redirect, deep-link honest states, drawer `#scan` CTA,
  axe over `/` and `/report/live`).
- OG card PNG with a real shareId was not visually rendered end-to-end (needs a connected
  account to produce one); the route's error paths were exercised against the production
  build instead.
