# RoastTube — Implementation Plan

Status: plan only. No code written. This is the only file created.

Decisions locked by the user: **architecture/plan only**, and **Gemini API key available, no Google OAuth client yet**.
The "no OAuth client" fact is load-bearing: every layer must be runnable and testable without live Google credentials.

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

Per report, with hard caps:

| Call | Units | Cap | Purpose |
|---|---|---|---|
| `channels.list(mine=true)` | 1 | 1 | own channel, get `relatedPlaylists.likes` id |
| `videoCategories.list` | 1 | 1 | categoryId → name map |
| `subscriptions.list(mine=true)` | 1 | 3 pages (150 subs) | channels + subscribe timestamps |
| `playlistItems.list(likes)` | 1 | 3 pages (150 items) | liked videos + like timestamps |
| `playlists.list(mine=true)` | 1 | 1 (max 25) | playlist inventory |
| `playlistItems.list(playlist)` | 1 | 1 page × ≤5 playlists | playlist contents |
| `videos.list` (50 ids per call) | 1 | ⌈≤350 / 50⌉ = 7 | category, duration, views, publish date |
| **Total** | ~**18 units** | | |

⇒ ~**550 reports/day** on default quota. Never call `search.list`. Cache every report for 24h keyed by
`userId + hash(normalized signals)` so a page refresh cannot burn quota or Gemini tokens.

**Batching rule:** `videos.list` is called with 50 comma-separated IDs, in one request, not a loop.

---

## 3. Deterministic signal extraction (no AI in this layer)

`src/lib/analysis/**` is pure: no network, no DB, no Gemini, fully unit-testable with JSON fixtures.

Raw inputs → `SignalSet`:

- **Category mix** — share of liked videos per `categoryId` name (Gaming, Music, Education, Comedy, …).
- **Title keyword buckets** — normalized token frequency over video titles + channel names, matched against a
  hand-curated lexicon: `tutorial`, `react/ranked/esports`, `meme/shitpost`, `conspiracy/doc`, `finance/crypto`,
  `self-improvement/motivation`, `asmr/lofi`, `news/politics`. Deterministic regex, no embeddings, no LLM.
- **Intent-vs-consumption divergence** — subscribe share vs like share per category. The gap *is* the joke:
  "subscribed to 40 coding channels, liked 0 coding videos." This is the highest-value signal in the dataset.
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

`assertNoBannedPhrases()` runs as a unit test over (a) the prompt template and (b) recorded model outputs.

**Single source of truth for output shape:** the Zod schema is authoritative; the Gemini `responseSchema` is
derived from it (`zod-to-json-schema`) and the response is Zod-parsed anyway. Structured output
(`responseMimeType: application/json`) plus one repair retry, then template fallback.

**Graceful degradation:** `renderTemplateRoast(analysis)` produces a complete, honest, deterministic report with
zero AI calls. It is the E2E fixture, the offline dev path, and the fallback when Gemini's free tier rate-limits.

---

## 6. Module layout

Boundary rule that makes the guarantee checkable: **`analysis/` must never import `ai/`.**
`ai/` accepts `AnalysisResult` and returns validated text fields only.

```
src/
  app/
    page.tsx                          landing + "Connect YouTube"
    report/[id]/page.tsx              report reveal (server component)
    api/auth/[...nextauth]/route.ts   Auth.js
    api/analyze/route.ts              pipeline entry
    api/report/[id]/route.ts          cached report
    api/og/route.tsx                  share card via next/og ImageResponse
  auth.ts                             Auth.js config + scopes + token refresh + invalid_grant handling
  lib/
    youtube/
      client.ts                       authed fetch, refresh, quota accounting, retry/backoff
      activity.ts                     subscriptions / likes / playlists -> RawActivity
      videos.ts                       batched videos.list hydration
      quota.ts                        per-day counter
    analysis/                         PURE. no net, no db, no ai
      types.ts  normalize.ts  keywords.ts  categories.ts
      score.ts  archetypes.ts  contradictions.ts  index.ts
    ai/
      gemini.ts                       server-only client
      roast-schema.ts                 Zod schema + derived JSON schema
      prompt.ts                       prompt built from AnalysisResult only
      generate.ts                     call -> validate -> repair -> fallback
      template.ts                     deterministic fallback roast
    privacy/
      delete-user.ts  revoke.ts
  components/report/*                 gauge, archetype card, red flags, share button
prisma/schema.prisma
tests/{unit,contract,e2e}/
```

---

## 7. Data model (Prisma / Postgres)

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

| Route | Notes |
|---|---|
| `POST /api/analyze` | requires session; runs pipeline; 24h cache by `inputHash`; per-user rate limit |
| `GET /api/report/[id]` | public read for share links; returns only the sanitized report, never tokens or raw activity |
| `GET /api/og?r=[id]` | `ImageResponse` share card |
| `POST /api/account/delete` | deletes user + cascade + revokes Google token |
| Auth.js `/api/auth/*` | scopes: `openid email profile` + `https://www.googleapis.com/auth/youtube.readonly`; `access_type=offline`, `prompt=consent` |

`youtube.readonly` is the correct single scope: it covers subscriptions, likes and playlists reads, and grants
nothing writable. Do not request `youtube.force-ssl` or `youtube`.

Error handling that matters: Google revokes refresh tokens carrying a YouTube scope when the user changes their
password. Treat `invalid_grant` as **"reconnect required"** in the UI, never as a retryable error.

---

## 9. UI

Dark, animated reveal on `report/[id]` — score gauge, archetype card, roast, red flags, runner-up archetypes,
share button. Sources panel listing which endpoints returned data and how many items each contributed, plus the
plain statement that this is a sample of what the API exposed. Treat the sources panel as a feature, not a
disclaimer: it is the visible proof that the roast is evidence-based.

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

The mock-first E2E is not a nice-to-have: it is the only way this project is testable until the Google Cloud
project exists, and it is what keeps CI deterministic afterwards.

---

## 11. Privacy, security, legal

- Request the minimum scope; never store raw activity beyond what `Report` needs.
- Encryption at rest comes from managed Postgres; do not cache access tokens anywhere but the adapter tables.
- `POST /api/account/delete` cascade-deletes and revokes the Google grant.
- OAuth consent screen, even in Testing, requires a privacy policy URL and a homepage URL — a GitHub Pages
  page is sufficient.
- **Verification:** all YouTube scopes are classified sensitive by Google, and read-only is included. A public
  app needs OAuth verification (branding, demo video, privacy review, multi-week turnaround), and server-side
  storage of user data can pull in an annual security assessment. **Do not attempt this for a portfolio.** Keep
  the consent screen in Testing with ≤100 test users and say so in the README. Confirm the exact published
  classification for `youtube.readonly` in Cloud Console before writing any launch docs.
- Gemini: server-side only, key never in the client bundle, no user PII in prompts beyond aggregated metrics.
- Roast safety: habits only, no protected attributes, no clinical language. Exercise: roast your own account
  first and read the output before shipping.

---

## 12. Risk register

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| 1 | Likes list is incomplete / inconsistent | High (product credibility) | Report the item count actually received; phrase as "of the N likes YouTube exposed"; never imply completeness |
| 2 | Model fabricates evidence | High | §5 three-layer contract; drop-without-evidence post-validator |
| 3 | Prompt drifts into watch-time language | Medium | frozen prompt template + banned-phrase test |
| 4 | OAuth verification wall | Medium | Testing mode, ≤100 test users, no public launch |
| 5 | Gemini free-tier rate limits | Medium | 24h cache, template fallback, one retry |
| 6 | Quota exhaustion | Low | 18 units/report, cache, never `search.list` |
| 7 | Refresh token revoked on password change | Low | surface as reconnect prompt |
| 8 | Roast crosses into cruelty | Medium | habits-only instruction, human review of own output |

---

## 13. Roadmap

- **Phase 0 — credential spike (unblocks everything).** Create the Google Cloud project, enable YouTube Data API
  v3, OAuth consent screen in Testing with yourself as a test user, Web OAuth client. Record real API responses
  as fixtures. Until this exists, hand-author fixtures matching the documented response shapes and build against
  those.
- **Phase 1 — measurement.** `analysis/` end to end with fixtures: normalize → signals → score → archetypes →
  contradictions. Full unit tests. No UI, no AI. This is the part that must be right.
- **Phase 2 — AI layer.** Zod roast schema, prompt from `AnalysisResult`, validator, template fallback,
  boundary tests.
- **Phase 3 — app.** Auth.js + Google, `/api/analyze`, report page, animated reveal, share card, sources panel.
  Add Postgres + `Report` here for share links.
- **Phase 4 — production hygiene.** Rate limiting, 24h cache, quota accounting, account deletion, error states,
  E2E suite.
- **Phase 5 — growth.** Intensity levels, then consented comparisons, then recurring re-roasts.

Each phase is independently demoable. Phases 1 and 2 run with zero network access, so the riskiest work is also
the most testable.

---

## 14. Immediate next steps

1. Do the Phase 0 spike, or explicitly accept hand-authored fixtures for now.
2. Lock the `SignalSet` and `Evidence` types — every later layer depends on them.
3. Write the scoring weights and archetype rules as a short spec, since those encode the product's taste.
4. Build `analysis/` with tests before any UI exists.

## 15. Open questions for the user

1. Run the Phase 0 spike now, or build against hand-authored fixtures first?
2. Free-tier Gemini only, or is paid acceptable? This sets how aggressively to cache and degrade.
3. Is Postgres wanted in v1, or defer to Phase 3 with JWT-only sessions?
4. Target: run locally for demos, or deploy to Vercel? Vercel changes the OG-image and timeout story slightly.
