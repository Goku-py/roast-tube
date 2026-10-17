# Phase 4A resumption checklist

**Status:** Phase 4 preparation complete. Phase 4A (real YouTube ingestion) is **blocked**, waiting on a
Google Cloud project with the YouTube Data API v3 enabled.

**Nothing in this repository has ever called the live YouTube API.** No live Gemini call has been made
either. Every claim below that says "verified" was verified against this repository's own contracts,
fixtures and tests — never against a provider response. Where that distinction matters, it says so.

**Added since the first draft of this checklist:** a hand-rolled Google OAuth 2.0 flow
(`src/lib/auth/`) with YouTube read-only scopes, and a session stored in an AES-256-GCM sealed
httpOnly cookie. **It has never been run against live Google**: no `GOOGLE_OAUTH_CLIENT_ID`,
`GOOGLE_OAUTH_CLIENT_SECRET` or `AUTH_SECRET` exists in this environment, no live call was made, and
no fabricated success exists in the tests — every one of them injects a fake `fetch`. See §8.

Read `PLAN.md` for the specification. That file is the source of truth and was not modified; §2 (quota)
and §11 (privacy) are the sections Phase 4A is most likely to contradict.

---

## 1. Do this first

There is no `youtube/` layer yet: `src/lib/youtube/` does not exist. Everything downstream of it is
already written, total, and tested against the `RawActivity` contract in `src/lib/analysis/types.ts`.

So Phase 4A is one bounded job: **write the adapter from `youtube/v3` responses to `RawActivity`, and
record real responses as fixtures.** Nothing in `src/lib/analysis/` or `src/lib/ai/` should need to
change. If it does, that is a defect to demonstrate with a failing test first — not a refactor.

The adapter must not read the clock, the environment, or the network outside its own fetch calls, and
must not be imported by anything under `src/lib/analysis/` (a static test enforces the direction).

---

## 2. Assumptions that only a real response can settle

Each row is a decision currently resting on a hand-written fixture. `types.ts` line numbers are where the
assumption is encoded. "If wrong" is what actually breaks — not a restatement of the assumption.

| # | Assumption | Encoded at | Validate with | If wrong |
|---|---|---|---|---|
| A1 | On the likes playlist, `playlistItems.list` → `snippet.publishedAt` is **when the user liked** the video | `types.ts:53` | One live call; compare against a like you know the date of | `likedAt` is wrong, so the like-hour histogram, the late-night flag and the recency lag all shift together |
| A2 | `videos.list` → `contentDetails.duration` parses ISO-8601 into seconds | `types.ts:55` | Live call including a livestream (returns `P0D`) and a video over an hour | `durationSeconds` null → `invalid-duration`; short-form share silently wrong |
| A3 | `statistics.viewCount` / `likeCount` arrive as **strings**, and are *absent* rather than `"0"` when hidden | `types.ts:57-59`, `sanitize.coerceNumeric` | Live call on a video with hidden like count | A hidden count read as `0` fabricates obscurity. The code refuses empty strings, but the *field mapping* is untested |
| A4 | `channels.list` → `statistics.subscriberCount`, with `hiddenSubscriberCount: true` meaning `null` | `types.ts:40` | Live call on a channel that hides subscribers | The report header prints a wrong subscriber number |
| A5 | `videoCategories.list` ids resolve for the requested region and are stable | `types.ts:89` | Live call for the target region; compare ids to the fixtures' `CATEGORY_NAMES` | Names degrade to `Category 42`; category red flags quote raw ids |
| A6 | `subscriptions.list` → `snippet.publishedAt` is **when the user subscribed** | `types.ts:71` | Live call | The subscription-velocity burst flag lands on the wrong window |
| A7 | Three pages of the likes playlist is enough, and there is no total to compare against | PLAN §2; warning `likes-may-be-incomplete` | Live call on a heavy account; count what actually comes back | Report under-counts likes. The warning already tells the user, so this degrades honestly |
| A8 | Every provider timestamp carries a UTC offset | `sanitize.parseDateMs` rejects offset-less date-times | Confirm live shapes are RFC3339 ending in `Z` | Every date is dropped → `invalid-*-date` warnings. Guarded in code, but only the adversarial fixtures exercise the guard |
| A9 | Provider failures map to `status: 'unavailable'` — 403 `quotaExceeded`, 401, 429, 5xx | `types.ts:24` has only `ok \| empty \| unavailable` | One call with a bad token, one with exhausted quota | **A failed source reads as `empty`**: the report says "you have nothing" instead of "we could not read it" |

A3, A8 and A9 are the three where a wrong assumption produces a *confident* wrong report rather than a
degraded one. Give those the first live calls.

**Settled.** A1–A9 were measured against real provider responses on 2026-10-17 and recorded in
`PHASE-5-IMPLEMENTATION-PLAN.md` §5.2, with the two defects the recording exposed in §5.2a and the two
decisions they forced in §5.2b. A2's `P0D` case and A4's hidden-subscriber case are still unverified against
real data: the recorded account contained neither.

---

## 3. Blocker: subscription categories versus the quota budget

`RawSubscription.categoryId` documents itself as "resolved *upstream* by the youtube/ layer from the
channel's recent uploads" (`types.ts:65-70`) — because `subscriptions.list` returns no category.

**PLAN §2's quota table budgets no call for that.** Its ~18 units cover `channels.list`,
`videoCategories.list`, `subscriptions.list`, `playlistItems.list` (likes), `playlists.list`,
`playlistItems.list` (per playlist) and `videos.list`. Resolving a category per subscribed channel means
at least one extra call per distinct channel — for a 150-subscription account, 150+ calls instead of 3,
and `search.list` (100 units each) is explicitly off the table.

This is not merely a quota concern, it changes output. Null subscription categories land in the
`UNCATEGORISED_ID` bucket (`metrics.ts:52-56`), and the divergence rule **skips that bucket outright**
(`contradictions.ts:36`: `if (category.categoryId === null || totalLikes === 0) continue;`).

Consequence: **fixture A's headline red flag cannot be reproduced from real data under the current
quota plan.** "The Productivity Procrastinator" is defined by its Education divergence, and every one of
its 18 subscriptions carries a real category the budgeted calls never fetch.

Phase 4A must pick one, deliberately:

1. **Resolve categories for subscribed channels** with a cached, batched `videos.list` against each
   channel's uploads playlist. Correct, but multiplies the per-report unit cost and needs the PLAN §2
   budget rewritten.
2. **Accept null subscription categories.** The divergence flag goes quiet for everyone. Fixture A's
   `notes` and the archetype's marketing copy then overstate what a real account can produce.
3. **Redefine divergence on likable data** — e.g. compare the liked categories against the categories of
   videos from subscribed channels that the user *did* like. No extra calls, but it is a different
   metric and needs its own threshold work and tests.

Option 3 is the only one that fits the budget *and* keeps the flag meaningful. It is also a change to the
analysis contract, so per the Phase 4 rules it needs a demonstrated defect and its own tests — treat it
as a separate, explicitly-approved task, not something to slip into the adapter.

---

## 4. Pagination: decide the representation gap before writing the adapter

Three related gaps, all currently unrepresentable:

1. **`DataSourceStatus` is `'ok' | 'empty' | 'unavailable'`** (`types.ts:24`). There is no way for a
   partially-paged fetch to say "I stopped early". `DataSourceReport.itemCount` means *what we got*, not
   *what exists*, and nothing distinguishes the two.
2. **`RawPlaylist.itemVideoIds` is documented "first page ... if fetched"** (`types.ts:79`) and is
   **never populated by any fixture** — every synthetic playlist ships `[]`. The analysis layer never
   reads it either: `metrics.ts:301` sums `playlist.itemCount` (the declared total, from
   `playlists.list`, no pagination needed). So `itemVideoIds` and `itemTitles` are currently dead weight
   in the contract.
3. **Nothing anywhere tracks `nextPageToken`, pages fetched, or a truncation flag.** Pagination is
   entirely the adapter's business, with no channel to report that it gave up.

There is a partial safety net: `sanitize.ts:324` clamps
`itemCount: Math.max(declared, itemVideoIds.length, itemTitles.length)`, so a count can never *shrink* to
the page size. `tests/unit/fixture-contract.test.ts` locks that in.

Decide explicitly: either delete `itemVideoIds`/`itemTitles` from `RawPlaylist`, or define what consumes
them. Adding a `'truncated'` status is the honest option but is a contract change and needs its own
justification. Do not leave the fields half-alive.

---

## 5. Environment, secrets, and boundaries

Verified in this phase:

- `process.env` is read in exactly two places under `src/`: `src/lib/ai/gemini.ts` (the Gemini key) and
  `src/lib/auth/config.ts` (the OAuth credentials, `AUTH_SECRET`, and `NODE_ENV` for the cookie's
  `secure` flag). A test enforces that exact list, so a third reader fails the build, and another
  forbids `NEXT_PUBLIC_` / `VITE_` / `PUBLIC_` prefixes in `src/`.
- `app/` and `components/` contain no `process.env` reads at all: the auth route handlers ask
  `src/lib/auth/config.ts` for a typed config and get `null` when it is absent.
- `GEMINI_API_KEY` is absent in this environment. The no-credential path is covered: all five demo keys
  produce a report with `roast.source === 'template'` (`report-demo.test.ts:86`), and a bogus key
  behaves the same (`ai-generate.test.ts:280,318`). **The demo runs with no OAuth client and no Gemini
  key.** Nothing on the landing page or the report page reaches for a Google account or a YouTube
  endpoint (`e2e/demo.spec.ts:24`).
- The only `AIza`-shaped strings in the repo are deliberate redaction-test values in
  `ai-generate.test.ts:255-260`. Nothing else matches a credential pattern.
- Phase 3's production client-bundle scan found zero server-only identifiers and zero secrets in
  `.next/static`, with `.next/server` as the negative control. Re-run it after the adapter lands.

Changed in this phase:

- **`.gitignore`** previously ignored only `.env` and `.env.local`. Next.js also loads
  `.env.production`, `.env.development` and `.env.test`, so a key placed in any of those would have been
  committed. The patterns are now `.env` + `.env.*` with `!.env.example` restored. (This is not a git
  repository, so nothing was ever committed — the fix is for when it becomes one.)
- **`.env.example`** added: documents `GEMINI_API_KEY` (optional, template fallback) and `GEMINI_MODEL`
  (optional, default pinned), and lists the Phase 4A variables so the gap is visible. Every entry is
  server-only. The four auth variables are now **uncommented**, because real code reads them; the
  comment above them states plainly that the path has never been exercised against live Google.

Still missing for Phase 4A: OAuth client id/secret and redirect URI, an `AUTH_SECRET`, and
`permissions-policy` / CSP decisions for whatever origin the OAuth flow ends up on. All YouTube scopes
are sensitive, so a second Google account cannot connect until the app is verified or the account is on
a test-user list — budget for that, it is a multi-week review.

---

## 6. Ordered steps once the project exists

1. Confirm the API is enabled and quota is 10,000 units/day on the new project. Record the project id
   somewhere durable.
2. Enable the YouTube Data API v3 only. Do not enable anything the app does not call.
3. Configure the OAuth consent screen as *External / Testing* and add your own account as a test user.
   Request the read-only scopes the app needs; all are sensitive, so expect the "unverified app" warning.
4. Write `src/lib/youtube/` — responses in, `RawActivity` out. Round one is a **script, not app code**:
   call each endpoint once, dump the raw JSON to disk under a scratch directory, and read it.
5. Settle A1–A9 against those dumps **before** writing the normalizer. Do not guess and adjust later.
6. Reconcile §3 (subscription categories) and §4 (pagination) — both are design decisions that must be
   made before the adapter's shape is fixed.
7. Turn each dump into a recorded fixture with `provenance: 'recorded'`. The synthetic fixtures stay:
   they are the only ones that cover the sparse and hostile paths, and `synthetic.ts`'s own doc comment
   says to replace them only when real ones exist — not to delete them.
8. Add contract tests that run the recorded fixtures through `analyze` and assert the *specific*
   expectations in each fixture's `notes`. Recorded data replaces the guesswork, not the assertions.
9. Only then wire the adapter behind the existing `/api/analyze` contract. The endpoint's accepted input
   is a fixture key by design; add a real path beside it rather than widening that schema.
10. Re-run the client-bundle scan, and re-check `.gitignore` against whatever OAuth library writes to disk.

---

## 7. Definition of done for Phase 4A

- Every row in §2 is either validated against a real response or explicitly deferred with a reason.
- §§3 and 4 are decided in writing, and the decision is reflected in `types.ts`.
- An adapter exists that turns a real authenticated session into an `AnalysisResult` with no change to
  `src/lib/analysis/` or `src/lib/ai/`.
- Recorded fixtures exist, and `npm test`, `npm run typecheck`, `npm run build` and `npx playwright test`
  all pass with them in place.
- A report generated from a real account survives the client-bundle secret scan.
- `PLAN.md` §2's quota table matches what the adapter actually calls.

---

## 8. Not started, on purpose

No live YouTube or Gemini call. No Postgres, no persistence, no share links, no billing. `PLAN.md` §13
assigns those to later phases, and the Phase 4 brief explicitly excludes implementing speculative flows.

What does exist, added after that section was first written:

- **`src/lib/auth/`** — the hand-rolled OAuth flow. `config.ts` is the only environment reader and
  returns `null` unless `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` and `AUTH_SECRET` are all
  non-empty; `oauth.ts` is PKCE, state, the authorize URL and the two token calls (with an injected
  `fetch`, so tests never reach the network); `session.ts` seals a `Session` into
  `v1.<iv>.<ciphertext+tag>` with AES-256-GCM under an HKDF-SHA256 key, and reads anything tampered,
  truncated or wrongly-keyed as signed out.
- **`app/api/auth/`** — `google` (start; 503 with an explanation and no redirect when unconfigured),
  `google/callback` (constant-time state check, code exchange, session cookie, or a redirect carrying
  an explicit `auth` error indicator), and `signout` (clears the cookie).
- **Tests** — `tests/unit/auth-oauth.test.ts` and `tests/unit/auth-config.test.ts`, 52 tests, all with
  a fake `fetch`. The happy paths are proved against the flow's own contracts only.

**No live call has been made, and no credential exists in this environment.** Nothing here has been
seen by Google, so the registered redirect URI, the consent screen, the scope grant and the token
response shape are all still unverified against the provider. The callback URI to register is
`http://localhost:3000/api/auth/google/callback` in development (override with
`GOOGLE_OAUTH_REDIRECT_URI`, which must match byte for byte in both places).

Also not implemented: no token refresh is scheduled or triggered anywhere (the refresh call exists and
is tested, but nothing calls it yet), the stored token is forgotten on sign-out rather than revoked at
Google, and nothing yet reads the session to fetch YouTube data — that is the adapter in §6 step 4.
