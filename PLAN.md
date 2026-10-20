# plan.md — RoastTube plans & roadmap

> Living document: append new plans under a new sub-heading; keep this file as the single
> front door for "what's next". Last updated: 2026-10-19 (post P1 batch + light-only theme).
> Note: an accidental overwrite by an agent destroyed the first draft of this file; it is
> fully reconstructed below from session records, with execution results folded in.
> A separate git-tracked `PLAN.md` remains the historical implementation spec of record.

## Where the site stands today

- ✅ Analysis layer: pure, deterministic, fenced by static tests (no I/O, clock, randomness).
- ✅ YouTube adapter: paginated, capped, failure-describing, never exposing tokens.
- ✅ Auth: PKCE OAuth, constant-time checks, encrypted session cookies, honest failure paths.
- ✅ AI layer: pinned model, strict output contract, banned-language + unsupported-number
  rejection, deterministic template fallback so a report always ships.
- ✅ Report payload projection: browser sees only redacted, friendly-shape data.
- ✅ Live-only product: scan inline on the landing page; no sample data, no invented numbers.
- ✅ P1 fix batch (2026-10-19): all five must-fix items landed (see execution record below).
- ✅ Light-only theme (2026-10-19): ThemeToggle, pre-paint script, dark palette removed.
- ✅ Verification: `tsc --noEmit` clean; **508/508 unit tests** (26 files); **16/16 Playwright**
  e2e (desktop + mobile, axe over all pages); OG route runtime paths verified on the prod build.

---

## Audit fix list (P1/P2/P3) — current state

### P1 — Must fix — ALL DONE (2026-10-19)

1. ✅ Dead `/scan` links: drawer CTA → `#scan`, share-card CTA → `/#scan`; unused import removed.
   *Superseded later the same day:* the scan now has its own page — all CTAs point to `/scan`
   (share-card included), and the landing's inline scan section became a routed CTA.

2. ✅ `/api/share` deleted and rebuilt with validation: strict Zod `ReportPayloadSchema`,
   session identity via `readSession` (expiry-checked), 64 KB body cap → `413` measured from
   the read body (lying Content-Length can't bypass), card-only storage, self-authored error
   copy, full 12-scenario test matrix (`tests/unit/api-share.test.ts`).
3. ✅ Absolute share URLs: analyze route returns `{ payload, shareId, shareUrl }`, origin from
   `authOrigin()` only (`BASE_URL`) — the plan's request-origin fallback was dropped
   deliberately: it would reintroduce Host-header spoofability. A CLI-less prod deploy
   (broken OAuth anyway) yields localhost links as its degenerate case.
4. ✅ Same report → same link: share store keys entries by sha256 of the payload's canonical
   JSON (server-built payloads are stable; `generatedAt` decorrelates real collisions). `shareId`
   is now a 64-char hex. Cap (200, oldest-first) and 24h TTL unchanged; restart still clears
   (admitted in code comments + flow.md).
5. ✅ OG card honest: fake font families dropped (`shortcut:` comment pinning the P2 fonts
   task), hexes moved to `src/lib/share/card-theme.ts` aligned to real light tokens, with
   `tests/unit/og-card-theme.test.ts` as the drift contract.

### UX follow-up batch — DONE (2026-10-19, user-prompted)

1. ✅ **Prod-look:** evidence-panel's visible `[<id>]` debug tags removed (kept `sr-only` so
   the traceability contract and `ui-report.test` id assertions still hold).
2. ✅ **Logo = favicon:** `components/brand-flame.tsx` (inline copy of `app/icon.svg`'s
   flame) replaces the 🔥 emoji in the landing header and footer.
3. ✅ **Scan page:** `app/scan/page.tsx` hosts the workflow; `LiveRoast` gains `autoStart`
   (ref-guarded, runs once for connected arrivals; dev StrictMode may double-invoke once);
   analyze route's signed-out redirects go to `/scan?auth=…`; `AuthNotice` extracted to
   `components/auth-notice.tsx` and used by both pages; e2e + app-boundary tests updated.

### Updates section — DONE (2026-10-20, user-prompted)

1. ✅ `components/newsletter-section.tsx`: a `#updates` section after the FAQ, NAV gains the
   fourth link. Four privacy promises + an honest caption — this prototype never sends the
   address anywhere (no mailing list exists); the confirmation is local state. Wiring a real
   provider (Buttondown/Mailchimp/Resend) needs an API route + key, still open as P2.

### OG card render fix — DONE (2026-10-20, found in the live log)

1. ✅ `/api/og/share` 500 ("failed to pipe response", Satori: `<div>` needs explicit `display`
   with several children). Root cause: the card relied on a `<style>` block, which Satori
   ignores. `components/share-card.tsx` now styles everything inline from `card-theme.ts`
   (contract test still pins the colours), and the route has no stylesheet. The avatar
   declares width/height so Satori never measures a remote image.
2. ✅ `tests/unit/og-share-card.test.ts` reads the PNG bytes (status alone was what previously
   hid the bug); `vitest.config.ts` gained the `@/components` alias so route tests can import
   app code the way tsconfig does.

### Share card redesign + overlay preview — DONE (2026-10-20, user-prompted)

1. ✅ `ShareCard` is now a poster (cream/ink/vermilion, stamp, score chip, blobs, CTA) while
   staying Satori-safe; `share-card.tsx` is still the single artwork for the PNG, the public
   share page and the modal preview.
2. ✅ `ShareModal` became a client island: translucent scrim + dialog, scaled live preview,
   **Download** and **Copy link** (clipboard with "Copied!" feedback + non-secure-context
   fallback), closable by ×, scrim click and Escape; focus lands on close and returns to the
   trigger. `app-boundary` now pins three client components.
3. Tests: `tests/unit/og-share-card.test.ts` still renders real PNG bytes with the new artwork;
   `og-card-theme.test.ts` extended for the three new tokens.
4. ✅ Follow-up from the first PNG sighting: the fixed `maxHeight: 150` clipped the report's
   long headline mid-sentence, so the size now adapts to length (30–44px) and nothing is
   clipped; the score chip baseline-aligns; and the preview shows the real profile because the
   analyze route now returns `name`/`picture` and they flow through to `ShareModal`.

### Short-by-default report — DONE (2026-10-20, user-prompted)

1. ✅ Default view: provenance line, headline, score gauge, archetype, first 4 roast lines, red
   flags, share CTA. Folded: remaining roast lines, side notes, the entire evidence panel
   (summary carries the fact count), and the source table was already folded. Three redundant
   meta lines above the headline were deleted. Closed `<details>` keep their content in the DOM,
   so citations and id assertions still pass.

> Execution record: three parallel agents + integrator; cross-contract seam (analyze-test
> rotation assertion) resolved by flipping it to assert address reuse; one
> `exactOptionalPropertyTypes` fix in the new test helper. Full test/e2e evidence in the
> status list above. The OG card's real render is now covered by `tests/unit/og-share-card.test.ts`
> (PNG bytes, not just status); a human-eye look at the produced card is still pending.

### P2 — Should fix soon

1. **Attach the OG PNG to the share page** — `/share/[id]` has no `og:image`/`twitter:image`
   metadata; add `generateMetadata` pointing at `/api/og/share?shareId=…`.
2. ~~**ShareModal "Someone"**~~ — resolved 2026-10-20: the analyze route returns the session
   name/picture and both report entry points pass them through.
3. **Cache headers on the OG PNG** — deterministic per shareId; add `Cache-Control`
   (`s-maxage`) so unfurls don't re-render it every time.
4. **Load real fonts in the OG card** — `next/og` needs explicit font buffers; the P2
   counterpart of the P1.5 shortcut. (Dark variant is permanently off the table: light-only.)
5. **Deduplicate NAV data** — `app/page.tsx` defines the only NAV array now (drawer deleted), but
   `app/scan/page.tsx` hand-writes its one link; export one shared constant when a second page
   needs the full nav.
6. **Share copy honesty** — the share modal should carry one sentence about card lifetime
   (~24h, dies on restart) to match the store's real semantics.
7. **Avatar fetch resilience for the OG card** — Satori fetches the Google photo to embed it; a
   dead/unreachable URL fails the render. Add a retry without the picture (read the ImageResponse
   body inside the route so the failure is catchable).
7. **Hygiene:** README.md (none exists); gitignore `tsconfig.tsbuildinfo` + `test-results/`;
   stale PLAN.md reconciliation-vs-copy drift finally resolved by pointing forward-thinking
   readers at this file.

### P3 — Nice to have (later)

1. Skip stale-expired entries when the share store decides the cap (minor).
2. Revisit in-process caches only if a second instance or restart-resilient links become a
   real requirement (recorded non-goal today).

---

## Future plans (ideas, unprioritised — nothing is promised)

1. **Leaderboard-style "roast my friends"** — currently an explicit non-goal (fairness,
   consent, quota); revisit only after re-reading the quota maths below.
2. **Richer archetype nuance** — blended archetypes from runner-up fit; the data already
   computes `archetypeRunnersUp` (the UI shows "Close calls" only).
3. **Share gallery / history** — per-user list of past shared cards once a durable share
   backend (P3.2) exists.
4. **Internationalisation of the roast voice** — templates + banned-word lists are English;
   a locale switch needs both plus timezone-aware copy. Untouched for now.
5. **Account-data download/delete** — "delete my report" self-service. Trivial today (memory
   store) but should grow if the store ever becomes persistent.

## Explicit non-goals (please don't add without revisiting)

## Publish checklist (deployment + Google Cloud status, 2026-10-19)

Written when the user asked to publish the project and move the Google Cloud Console app out
of Testing. Nothing here was executed yet — every item is a button/env-config step on the
user's side or a deployment task, not code:

1. **Deployment env config:** `GOOGLE_OAUTH_CLIENT_ID/SECRET`, `AUTH_SECRET`,
   `GOOGLE_OAUTH_REDIRECT_URI` (must equal the live domain's callback URI exactly), and the
   origin share URLs are built from (`BASE_URL` → `authOrigin()`). `GEMINI_API_KEY` stays
   optional — absent means the template roast runs and the report says so honestly.
2. **Register the live redirect URI** in Google Cloud Console → the OAuth client (the
   `localhost:3000` default only applies when `GOOGLE_OAUTH_REDIRECT_URI` is unset).
3. **Consent screen: stay in Testing (recommended).** `youtube.readonly` is a RESTRICTED
   scope. Flipping to "In production" without verification does not unlock the public:
   Google enforces restricted-scope rules on unverified apps (unverified-app blocking /
   ~100-user cap), and full verification requires brand verification (owned domain +
   homepage + privacy policy), a demonstration video, and an annual paid security
   assessment from a Google-empanelled assessor. Staying in Testing keeps test-user-only
   access (Audience → Test users, ≤100) and 7-day refresh-token expiry — the app already
   handles the weekly re-auth via its `reconnect-required` flow + notice banner.
4. **If production is wanted later:** dedicated privacy-policy page + homepage description
   (the footer has honest data copy but no standalone policy page), domain ownership
   verification via Search Console, then the verification journey above.

## Explicit non-goals (please don't add without revisiting)

- No database, Redis, BullMQ, or job queue (in-memory caches are deliberate; DATABASE_URL
  stays documented-but-unused until a durable-store decision).
- No full public launch yet (consent screen in Testing: ≤100 test users; see the publish
  checklist above for what moving to production actually costs).
- No claims about watch history / time spent (API-wise impossible; brand promise).
- No `search.list` usage (policy).
- No per-subscription category resolution (channel divergence instead; intentional).
- No dark theme — removed by user decision on 2026-10-19; see Design.md.

## Constraints to keep in mind for any plan

- **Quota maths:** ~12 YouTube API units/report ⇒ ~830 reports/day at the 10k default quota.
  Anything that scans more eats that budget first.
- **Test users:** the Google Cloud project only accepts maintainer-added test users — copy
  already says so in three places; keep it true in any new sign-in copy.
- **Determinism is a product feature:** analysis must stay pure (static tests enforce no
  I/O/clock/randomness in `src/lib/analysis/**`). Don't "improve" it with env reads.
- **Honesty contract:** any new UI copy must keep the banned-language rules
  (`CONSUMPTION_LANGUAGE`, clinical/protected lists) — they are enforced in the generator too.
