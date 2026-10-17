# RoastTube — Implementation Plan

**Status: Phases 1 through 4A are built. Phase 5 (real YouTube ingestion) is specified and not started.**
The executable Phase 5 plan is `PHASE-5-IMPLEMENTATION-PLAN.md`; the Phase 4A resumption checklist is
`PHASE-4A-CHECKLIST.md`. This file remains the specification of record.

Decisions locked by the user: **architecture/plan only**, and **Gemini API key available, no Google OAuth client yet**.
The "no OAuth client" fact is load-bearing in a way that outlived itself: every layer must stay runnable and
testable without live Google credentials, because the no-credential path is now a shipped product feature
rather than a bootstrap workaround.

## What was actually built — reconciliation

Sections below were written before any code existed. Where the build diverged, the divergence is listed here
and the section is left intact so the original reasoning survives. **Read this table before trusting a
section.**

| § | Was planned | What was built, and why |
|---|---|---|
| §6 | `src/app/`, an `Auth.js` catch-all route, `prisma/` | `app/` at the repository root (Next.js App Router convention) and `src/lib/**` for every piece of logic. **No Prisma, no database, no Auth.js.** |
| §6, §8 | Auth.js with the adapter tables | A hand-rolled OAuth 2.0 flow in `src/lib/auth/**`: PKCE with `S256`, a constant-time state check, and the session sealed into an AES-256-GCM `rt_session` cookie. No adapter tables exist and nothing needs them. |
| §2 | A call to resolve each subscription's category | **Rejected.** Phase 5 computes divergence per *channel* instead — the channel ids are already in the payload, so the signal costs zero extra calls. See `PHASE-5-IMPLEMENTATION-PLAN.md` §0 (D1). |
| §2 | `playlistItems.list` per playlist, ≤5 calls | **Dropped.** It would only have populated two `RawPlaylist` fields that no fixture fills and nothing reads; Phase 5 deletes them (D2). |
| §8 | `POST /api/analyze`, `GET /api/report/[id]`, `GET /api/og`, `POST /api/account/delete` | Only `POST /api/analyze` (a fixture key in, a report out) and the three hand-rolled `app/api/auth/*` routes, plus the server-rendered `app/report/[fixture]/page.tsx`. No share links, no OG image, no account deletion. |
| §9 | "Dark, animated reveal" | A light, card-based design matching `roast-my-resume.com`, chosen by the user. See `app/globals.css`. |
| §7 | Prisma with a `Report` table | **Deferred, as this section already advised.** Phase 5 caches one report per session in process memory instead. |
| §5, §10 | The anti-hallucination and boundary tests | Built as described and extended: a static `process.env` reader allowlist, a client-component allowlist, and an `app/` file allowlist. |
| §13 | Phases 0–5 | Phases 0, 1, 2, 3 and 4A are done. Phase 5 is planned. |
| §12 | Risk #4, the OAuth verification wall | Not retired, but no longer blocking: real credentials now exist and the consent screen stays in Testing mode. |

The honesty claims this project rests on are intact and test-enforced: every factual claim cites a computed
`Evidence` id, the score and archetype are computed server-side before the writer runs and cannot be changed by
it, nothing claims viewing history or time spent, and the demo runs with no OAuth client and no API key.

---

## 0. Scope and non-goals

**Goal:** a portfolio-grade web app that reads a user's *accessible* YouTube signals, computes deterministic
personality metrics, and has Gemini turn those metrics into a cited, funny roast report.

**Non-goals for v1**
- No watch-history or screen-time claims. Not available (see §1). Structurally impossible, not a "TODO".
- No Redis / BullMQ. Analysis is ~15 cheap API calls; it fits in a single request. Add a queue only if
  p95 latency exceeds the host's function timeout.
- No friend-vs-friend comparison in v1. It needs a second consenting subject and a whole authorization story.
- No public launch. v1 runs on Google OAuth consent screen in **Testing** mode with ≤100 test users, which
  sidesteps OAuth verification entirely (§11).

---

## 1. Constraints verified against primary sources

| Claim | Verdict | Evidence |
|---|---|---|
| Watch history via API | **Unavailable** | `channels.contentDetails.relatedPlaylists.watchHistory` and `.watchLater` deprecated 2016-08-11 and removed from docs; issue tracker 35172816. Never build on it. |
| Watch time / screen time | **Unavailable** | No endpoint exists in YouTube Data API v3. |
| Liked videos | **Available, but incomplete** | `relatedPlaylists.likes` is current and documented. Known open problem: the returned set can be smaller than the user's real like count (SO 79449064). Treat the list as *a sample YouTube chose to expose*, and say so in the UI. |
| Subscriptions | **Available** | `subscriptions.list?mine=true` with user auth. |
| User playlists | **Available** | `playlists.list?mine=true` + `playlistItems.list`. |
| Video category, duration, views | **Available** | `videos.list(part=snippet,contentDetails,statistics)` → `snippet.categoryId`, `contentDetails.duration`, `statistics.viewCount`, then `videoCategories.list` for names. |
| When the user liked something | **Available** | `playlistItems.list` `snippet.publishedAt` on the likes playlist = time the item was added. This is the source of all time-of-day signal. |
| When the user subscribed | **Available** | `subscriptions.list` `snippet.publishedAt`. `order` has no date mode, so velocity is computed client-side after paging. |

**Consequence for product framing.** Every signal we have is an **intent** signal (saved, liked, subscribed),
not a **consumption** signal. The roast must be about what the user *chose to collect*, never what they *watched*.
This is both an honesty requirement and a better comedic angle — the existing example report
("The Tutorial Hoarder") already sits on this axis, so the spec survives the correction with a copy change.

### Spec corrections

1. **"a playlist full of unfinished tutorials" — unknowable.** We cannot know whether anything was watched,
   let alone finished. Reframe to *collected* / *saved* / *queued*. This applies to the example roast copy too.
2. **"complete watch history"** — already correctly flagged in the spec. Confirmed accurate.
3. **"shareable roast card"** — do not pull in `canvas`, `satori`+resvg, or a screenshot service.
   `next/og` (`ImageResponse`) is built into Next.js and renders a React tree to PNG in a route handler.

---

## 2. Data inventory and quota plan

Default project quota is **10,000 units/day**; list calls cost **1 unit** each, and `search.list` costs **100**
(the only reason a portfolio app ever dies). Quota is per Google Cloud project, not per user.

Per report, with hard caps. **This table is what Phase 5 will actually call** — it replaces the original
estimate of ~18 units, which budgeted a category resolution per subscription and a `playlistItems.list` per
playlist. Both were dropped: the first because divergence is now computed per channel from data already in
hand, the second because nothing consumed its output. See `PHASE-5-IMPLEMENTATION-PLAN.md` §0 and §4.4.

| Call | Units | Cap | Purpose |
|---|---|---|---|
| `channels.list(mine=true)` | 1 | 1 | own channel, get `relatedPlaylists.likes` id |
| `videoCategories.list` | 1 | 1 | categoryId → name map |
| `subscriptions.list(mine=true)` | 1/page | 3 pages (150 subs) | channels + subscribe timestamps |
| `playlistItems.list(likes)` | 1/page | 3 pages (150 items) | liked videos + like timestamps |
| `playlists.list(mine=true)` | 1 | 1 (max 25) | playlist inventory |
| `videos.list` (50 ids per call) | 1 per 50 | ⌈150 / 50⌉ = 3 | category, duration, views, publish date |
| **Total** | **≤ 12 units** | | |

⇒ **~830 reports/day** on default quota. Never call `search.list`. Cache every report for 24h so a page
refresh cannot burn quota or Gemini tokens — Phase 5's cache is in-process and keyed by a hash of the refresh
token, because the `youtube.readonly` scope grants no stable user id to key on. That limit is recorded as a
`shortcut:` in the code rather than glossed over.

**Batching rule:** `videos.list` is called with 50 comma-separated IDs, in one request, not a loop.

**Truncation rule:** a fetch that stops at one of these caps is reported as `truncated`
(`PHASE-5-IMPLEMENTATION-PLAN.md` §3.1), never as a complete collection.

**Failure rule:** a provider refusal — 401, 403 `quotaExceeded`, 429, any 5xx, a timeout — is `unavailable`,
never `empty`. A failed read must never render as "you have nothing".

---

## 3. Deterministic signal extraction (no AI in this layer)

`src/lib/analysis/**` is pure: no network, no DB, no Gemini, fully unit-testable with JSON fixtures.

Raw inputs → `SignalSet`:

- **Category mix** — share of liked videos per `categoryId` name (Gaming, Music, Education, Comedy, …).
- **Title keyword buckets** — normalized token frequency over video titles + channel names, matched against a
  hand-curated lexicon: `tutorial`, `react/ranked/esports`, `meme/shitpost`, `conspiracy/doc`, `finance/crypto`,
  `self-improvement/motivation`, `asmr/lofi`, `news/politics`. Deterministic regex, no embeddings, no LLM.
- **Intent-vs-consumption divergence** — the highest-value signal in the dataset, and the one whose *form*
  changed. As built, `CategorySignal.divergence` compares subscribe share against like share per category,
  which needs a category per subscribed channel — and `subscriptions.list` returns none, so that rule can only
  fire on synthetic fixtures. **Phase 5 therefore adds a per-channel divergence**: `RawSubscription.channelId`
  and `RawLikedVideo.channelId` are both already in the payload, so "you follow 40 channels and have never
  liked a single video from 12 of them" is computable with **zero extra API calls**. The category rule is kept
  for the fixtures and labelled dormant in code rather than deleted quietly. See
  `PHASE-5-IMPLEMENTATION-PLAN.md` §0 (D1) and §3.4.
- **Like hour-of-day histogram** — from likes `snippet.publishedAt` in the user's timezone.
  This is what makes "The 2 AM Conspiracy Detective" a *derived* archetype instead of a random one.
- **Short-form share** — `contentDetails.duration < PT1M` (Shorts) as a fraction of likes.
- **Obscurity** — median `viewCount` of liked videos; separates "mainstream normie" from "likes videos with 400 views".
- **Recency lag** — video `publishedAt` vs like time. "You liked a 9-year-old video at 3 AM."
- **Subscription velocity** — max subscriptions in any 24h and 7d window.
- **Concentration** — top channel's share of likes; Herfindahl index if a single number is convenient.
- **Collection volume** — playlists, items, distinct channels.

Everything above is derived from fields we verified exist. Anything not derivable is not a signal.

---

## 4. Scoring and archetypes (deterministic, in-repo, tested)

**Brain-Rot Score (0–100).** Weighted sum of normalized components:

```
shortFormShare, lateNightLikeShare, memeShare, subscriptionVelocity, categoryConcentration,
obscurityPenalty, collectionVolume
```

Each component is clamped to `[0,1]`, weights live in one exported constant object, final score is clamped and
rounded. Documented as entertainment, not a measurement, with a visible "how this was calculated" breakdown of
the contributing components — that transparency is itself a portfolio talking point.

**Archetype.** A fixed frozen enum (`The Tutorial Hoarder`, `The Ranked-Game Menace`,
`The Productivity Procrastinator`, `The 2 AM Conspiracy Detective`, `The Meme Curator`, …). The **backend
selects** the archetype by scoring rules over the `SignalSet` and returns the top match plus runners-up.
Gemini never chooses an archetype, never invents one.

**Red flags / contradictions.** Each is a rule that fires on a concrete pattern and emits an `Evidence` record.
No rule, no red flag. Same for every other claim in the report.

---

## 5. The anti-hallucination contract

This is the differentiator from "send the history to an LLM". It is enforced in three places, not by asking
the model nicely in a prompt.

**1. The model never sees raw YouTube data.** It receives only `AnalysisResult`: computed metrics,
selected archetype, and a list of `Evidence` records with stable ids.

```ts
type Evidence = {
  id: string            // "cat-education-38pct", "like-hour-02"
  kind: 'category' | 'keyword' | 'timing' | 'velocity' | 'divergence' | 'volume'
  label: string         // short human-readable fact
  value: string | number
}
```

**2. The model must cite.** Every roast line, red flag, and one-liner in the output schema carries a non-empty
`evidenceIds: string[]`. A post-validator drops any item citing an id that is not in the supplied set, and
substitutes a deterministic template line if that leaves the section empty. So fabrication is *structurally*
unable to reach the UI.

**3. Claims policy, enforced by test.** Banned everywhere in prompts and outputs:

- any reference to *watching*, *watching time*, *finished/completed*, *binge*, *screen time*, *how long*
- any video, channel, category or number absent from the `Evidence` set
- clinical framing (*addiction*, *disorder*, *diagnosis*)
- jokes about protected attributes, appearance, or anything other than *habits in the data*

**Built.** `assertNoBannedPhrases(text, label)` lives in `src/lib/ai/prompt.ts` and is asserted from three test
files — over the built prompt, over the repair prompt, and over every line the deterministic template can
produce, which is what stops the fallback path from being the one hole in the policy.

**Single source of truth for output shape:** the Zod schema is authoritative; the Gemini `responseSchema` is
derived from it with Zod 4's own `z.toJSONSchema` (not the `zod-to-json-schema` package the first draft named)
and the response is Zod-parsed anyway. Structured output
(`responseMimeType: application/json`) plus one repair retry, then template fallback.

**Graceful degradation:** `renderTemplateRoast(analysis)` produces a complete, honest, deterministic report with
zero AI calls. It is the E2E fixture, the offline dev path, and the fallback when Gemini's free tier rate-limits.

---

## 6. Module layout

Boundary rule that makes the guarantee checkable: **`analysis/` must never import `ai/`.**
`ai/` accepts `AnalysisResult` and returns validated text fields only. A static test in
`tests/unit/boundary.test.ts` enforces both directions, along with "`analysis/` imports nothing but its own
siblings" and "`analysis/` reads no ambient clock, no randomness, no I/O and no DOM".

**This is the layout as built**, not as planned:

```
app/                                  pages and route handlers only; no logic
  layout.tsx                          DM Sans via next/font, skip link, metadata
  page.tsx                            landing page; the only consumer of the session cookie
  globals.css                         the whole design system (Tailwind v4 @theme tokens)
  report/[fixture]/page.tsx           report reveal (server component)
  api/analyze/route.ts                demo pipeline entry: a fixture key in, a report out
  api/auth/google/route.ts            authorize redirect
  api/auth/google/callback/route.ts   state check + code exchange + session cookie
  api/auth/signout/route.ts           revoke the grant, always clear the cookie
components/
  demo-action.tsx                     the ONLY 'use client' file in the repository
  report/{report-dashboard,score-gauge,evidence-panel,sources-panel}.tsx
src/lib/
  youtube/                            NOT YET WRITTEN — this is Phase 5, see
                                      PHASE-5-IMPLEMENTATION-PLAN.md §2 and §4
  analysis/                           PURE. no net, no db, no ai, no clock
    types.ts  sanitize.ts  metrics.ts  keywords.ts  evidence.ts
    scoring.ts  contradictions.ts  config.ts  util.ts  index.ts
  ai/
    gemini.ts                         server-only client; the only reader of GEMINI_API_KEY
    roast-schema.ts                   Zod schema + derived JSON schema
    prompt.ts                         prompt built from AnalysisResult only
    generate.ts                       call -> validate -> repair -> template fallback
    template.ts                       deterministic fallback roast
  auth/                               hand-rolled, not Auth.js
    config.ts                         the only environment reader in the auth layer
    oauth.ts                          PKCE, state, the authorize URL, both token calls
    session.ts                        AES-256-GCM sealed cookie; open/serialize/refresh decisions
    session-lifecycle.ts              ensureFreshSession, revokeGrant, endSession
  report/
    demo.ts                           the synthetic demo libraries + runDemoReport
    payload.ts                        the one shape the browser is allowed to see
tests/
  unit/                               one file per module, plus the static boundary checks
  fixtures/                           synthetic.ts, adversarial.ts, ai.ts
e2e/                                  demo.spec.ts, accessibility.spec.ts
```

Two notes that matter when adding files:

- `src/lib/report/demo.ts` imports the fixtures from `tests/fixtures/**`. That is deliberate — the demo *is*
  the test suite's synthetic data — but it means `tests/` is part of the build graph, so a fixture that stops
  typechecking breaks the app.
- Anything added under `app/` or `components/` must be added to the allowlist in
  `tests/unit/app-boundary.test.ts` in the same change. Adding a file there is allowed; doing it silently is not.

---

## 7. Data model (Prisma / Postgres)

**Status: nothing in this section exists.** There is no `prisma/` directory, no schema and no database. All of
it is kept as the plan for when persistence earns its place. The advice below was followed rather than
overridden: v1 uses the sealed session cookie and no persistence. Phase 5 therefore caches a report in process
memory rather than in a `Report` table.

- `User`, `Account`, `Session`, `VerificationToken` — Auth.js adapter tables.
- `Report` — `id`, `userId`, `createdAt`, `brainRotScore`, `archetype`, `metricsJson`, `roastJson`,
  `dataSourcesJson` (which endpoints returned data, how many of each), `inputHash`, `geminiModel`,
  `promptVersion`, `status`.

`promptVersion` + `inputHash` are what make results reproducible and let you diff prompt changes — a small
thing that reads as senior in a portfolio review.

**Defer the DB.** v1 can use JWT sessions and no persistence: analyze, render, done. Postgres earns its place
only when share links need server-side reports (Phase 3). If you do add it in v1, `Report` is the only table
you actually need beyond Auth.js.

---

## 8. API surface

**As built, and as Phase 5 extends it.** The originally-planned routes are kept in the table struck through,
so it is visible what does not exist.

| Route | Notes |
|---|---|
| `POST /api/analyze` | **built.** Demo path only: accepts a bare fixture key, no session, no YouTube, no database. Input is a `z.strictObject`, so it cannot be widened by accident. |
| `POST /api/analyze/library` | **Phase 5.** The live path: session in, `ReportPayload` out, 24h in-process cache, and the first caller of `ensureFreshSession`. |
| `GET /api/auth/google` | **built.** Authorize redirect; 503 plus an explanation, and no redirect at all, when no credentials are configured. |
| `GET /api/auth/google/callback` | **built.** Constant-time state check, PKCE code exchange, sealed session cookie, or a redirect carrying an explicit `auth` error indicator. |
| `POST /api/auth/signout` | **built.** Revokes the grant and clears the cookie on every path, so a provider outage cannot strand a user. |
| ~~`GET /api/report/[id]`~~ | not built. Share links need persistence, which was deferred. |
| ~~`GET /api/og?r=[id]`~~ | not built. |
| ~~`POST /api/account/delete`~~ | not built. |
| ~~Auth.js `/api/auth/[...nextauth]`~~ | not built, and not wanted: the flow is hand-rolled in `src/lib/auth/**`. |

**Scope correction.** The original table asked for `openid email profile` plus
`https://www.googleapis.com/auth/youtube.readonly`. What was built requests **`youtube.readonly` alone**, which
is the minimum that covers subscriptions, likes and playlists reads and grants nothing writable. One consequence
is load-bearing and Phase 5 has to live with it: without `openid` there is no stable user identifier, so nothing
can be keyed per user — which is why the live cache is keyed by a hash of the refresh token instead.

`youtube.readonly` is the correct single scope. Do not request `youtube.force-ssl` or `youtube`.

Error handling that matters: Google revokes refresh tokens carrying a YouTube scope when the user changes their
password. Treat `invalid_grant` as **"reconnect required"** in the UI, never as a retryable error.
`ensureFreshSession` already models this as its own outcome, distinct from a transient provider failure.

---

## 9. UI

**Built, with the palette changed by the user's instruction.** The report is a light, card-based case file
matching `roast-my-resume.com` — score gauge, archetype card, roast lines, red flags, runner-up archetypes, and
a sources panel. The dark animated reveal described in the original draft was dropped in favour of that
reference. The structure the draft called for survived the repaint:

- The sources panel lists which endpoints returned data and how many items each contributed, and states plainly
  that this is a sample of what the API exposed. Treat it as a feature, not a disclaimer: it is the visible
  proof that the roast is evidence-based.
- It already has a "What this report cannot say" block, which is where the no-watch-history claim lives in the
  UI rather than only in the docs.
- Phase 5 adds one column value to that panel: `truncated`, displayed as `partial`, so a capped read is visibly
  capped. See `PHASE-5-IMPLEMENTATION-PLAN.md` §3.1.

Two constraints a further restyle must respect, both test-enforced: exactly one client component exists
(`components/demo-action.tsx`), and no file under `app/` or `components/` may set `innerHTML` or use
`dangerouslySetInnerHTML`. Interactive affordances therefore use native `<details>` rather than a JS toggle.

---

## 10. Testing strategy

- **Unit (Vitest, heavy):** all of `analysis/` against recorded JSON fixtures. Assertions on scores and
  archetype selection. Property test: score ∈ [0,100] for adversarial fixtures (empty likes, 5000 subs,
  single category, all-Shorts).
- **Contract:** Zod parses recorded real API responses and recorded Gemini responses; schema rejects malformed.
- **AI boundary:** mock Gemini; feed output citing a fabricated `evidenceId`; assert the item is dropped.
- **Banned-phrase test:** no watch/consumption language in prompt template or recorded outputs.
- **E2E (Playwright):** intercept Google OAuth and the YouTube endpoints with fixtures (MSW or route
  interception) and run the full flow with the template-roast fallback enabled. **CI never touches live YouTube
  or live Gemini.**

The mock-first E2E is not a nice-to-have: it is what keeps CI deterministic, and it is now also what keeps the
live path from quietly becoming the only tested one. **No test in this repository has ever made a live YouTube
or Gemini call, and none should.** The E2E suite additionally asserts that nothing leaves the origin, which is
why the `/` page must never load a font from a CDN.

---

## 11. Privacy, security, legal

**Status:** partially built, and one rule below is now load-bearing in a new way. Phase 5 records real provider
responses to settle its assumptions, and **a raw dump is the user's own account data** — it must stay out of
git, and the committed fixture derived from it must be shape-only, with human-readable strings substituted and
the substitution documented. See `PHASE-5-IMPLEMENTATION-PLAN.md` §5.3.

- Request the minimum scope; never store raw activity beyond what `Report` needs. **Built as
  `youtube.readonly` alone** — no `openid`, no profile, nothing writable.
- Encryption at rest comes from managed Postgres; do not cache access tokens anywhere but the adapter tables.
  **Neither exists.** There is no database, and the token lives only inside the AES-256-GCM sealed session
  cookie, which is httpOnly, SameSite=Lax, server-only, and never returned to a client or written to a log.
- `POST /api/account/delete` cascade-deletes and revokes the Google grant. **Not built.** What exists is
  `POST /api/auth/signout`, which revokes the grant at Google and always clears the cookie — including when the
  revocation fails, so a provider outage cannot strand a signed-in user.
- OAuth consent screen, even in Testing, requires a privacy policy URL and a homepage URL — a GitHub Pages
  page is sufficient.
- **Verification:** all YouTube scopes are classified sensitive by Google, and read-only is included. A public
  app needs OAuth verification (branding, demo video, privacy review, multi-week turnaround), and server-side
  storage of user data can pull in an annual security assessment. **Do not attempt this for a portfolio.** Keep
  the consent screen in Testing with ≤100 test users and say so in the README. **This is in force now:** real
  credentials exist, so any Google account that is not on the test-user list hits "Access blocked" — expected,
  not a bug.
- Gemini: server-side only, key never in the client bundle, no user PII in prompts beyond aggregated metrics.
  **In force and test-enforced:** the client-bundle secret scan is a Phase 5 gate, and the prompt is built from
  `AnalysisResult` only — the model never sees a raw provider record.
- Roast safety: habits only, no protected attributes, no clinical language. Exercise: roast your own account
  first and read the output before shipping. **Still outstanding**, and Phase 5 is the first phase where it is
  possible to do at all.

---

## 12. Risk register

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| 1 | Likes list is incomplete / inconsistent | High (product credibility) | Report the item count actually received; phrase as "of the N likes YouTube exposed"; never imply completeness |
| 2 | Model fabricates evidence | High | §5 three-layer contract; drop-without-evidence post-validator |
| 3 | Prompt drifts into watch-time language | Medium | frozen prompt template + banned-phrase test |
| 4 | OAuth verification wall | Medium | Testing mode, ≤100 test users, no public launch |
| 5 | Gemini free-tier rate limits | Medium | 24h cache, template fallback, one retry |
| 6 | Quota exhaustion | Low | ≤ 12 units/report (§2), cache, never `search.list` |
| 7 | Refresh token revoked on password change | Low | surface as reconnect prompt |
| 8 | Roast crosses into cruelty | Medium | habits-only instruction, human review of own output |

---

## 13. Roadmap

Each phase is independently demoable. Phases 1 and 2 run with zero network access, so the riskiest work was also
the most testable — which is why they were built first and have held up.

- **Phase 0 — credential spike (unblocks everything).** Create the Google Cloud project, enable YouTube Data API
  v3, OAuth consent screen in Testing with yourself as a test user, Web OAuth client. Record real API responses
  as fixtures. **Done late, and only in part:** the project, the API and the credentials exist as of Phase 4A,
  but the recording step has still never run. That is Phase 5's step 0.
- **Phase 1 — measurement.** `analysis/` end to end with fixtures: normalize → signals → score → archetypes →
  contradictions. Full unit tests. No UI, no AI. **Done:** this is the part that had to be right, and it is the
  part that has not needed to change since.
- **Phase 2 — AI layer.** Zod roast schema, prompt from `AnalysisResult`, validator, template fallback, boundary
  tests. **Done.**
- **Phase 3 — app.** Auth, `/api/analyze`, report page, reveal, sources panel. **Done, with two deliberate
  deviations:** the UI is light rather than dark (the user's design reference), and there is no share card, no
  Postgres and no `Report` table — so the demo path needs neither a session nor a key.
- **Phase 4 — production hygiene.** Rate limiting, 24h cache, quota accounting, account deletion, error states,
  E2E suite. **Partly done.** The E2E suite, the error states and the boundary tests exist. **Phase 4A** — the
  prerequisite for everything else — built real Google OAuth with a sealed session cookie, and then stopped: it
  was blocked on credentials that only arrived afterwards. Rate limiting, quota accounting, account deletion and
  the planned 24h cache are still absent, and the live path now inherits them as Phase 5 work.
- **Phase 5 — real ingestion. Specified, not started.** `src/lib/youtube/` and the live report path. See
  `PHASE-5-IMPLEMENTATION-PLAN.md`, which is the plan of record for it and supersedes this bullet.
- **Phase 6 — growth.** Intensity levels, then consented comparisons, then recurring re-roasts. Untouched, and
  correctly so: none of it is worth building before a real report exists to look at.

---

## 14. Immediate next steps

1. **Run Phase 5 step 0** — the throwaway recording script in `PHASE-5-IMPLEMENTATION-PLAN.md` §5. It dumps real
   provider responses to disk and settles assumptions A1–A9 before any adapter code is written.
2. **Apply the four decisions** recorded in that plan's §0 to the contracts: `'truncated'`, the per-channel
   divergence block, the deletion of the two dead `RawPlaylist` fields, and the live route and page.
3. **Write `src/lib/youtube/`** against the recorded shapes, never against assumptions.
4. **Then read a real report** before touching archetypes, tone or anything downstream of it.

## 15. Open questions for the user

Answered, kept here so the answers are not re-litigated:

1. ~~Run the Phase 0 spike now, or build against hand-authored fixtures first?~~ **Answered:** build against
   hand-authored fixtures first — that decision is what let Phases 1 and 2 be built and tested before any
   credential existed. Phase 5 now runs the recording step for real.
2. ~~Free-tier Gemini only, or is paid acceptable?~~ **Answered:** a real `GEMINI_API_KEY` is set. The
   template fallback stays regardless, because the app must still work with no key at all.
3. ~~Is Postgres wanted in v1, or defer to Phase 3 with JWT-only sessions?~~ **Answered:** deferred, and it never
   arrived. No database at all; Phase 5 caches in process memory and records that limit as a `shortcut:`.
4. ~~Target: run locally for demos, or deploy to Vercel?~~ **Answered:** local, on `http://localhost:3000`. The
   registered OAuth redirect URI is pinned to that origin, so a deployment is a real piece of work rather than a
   push.
5. **Still open:** the tone pass. The product must be brutal and funny enough to hook a visitor, and the current
   surface reads institutional — "case file", "evidence", "under investigation". The discipline stays; the voice
   is what changes. Deliberately sequenced after Phase 5, because it is easier to judge once there is a real
   report to read.
