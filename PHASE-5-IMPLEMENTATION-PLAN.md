# Phase 5 — Real YouTube ingestion

**Status:** not started. Nothing in this repository has ever called the live YouTube API.
**Read first:** `PLAN.md` (specification of record), `PHASE-4A-CHECKLIST.md` (the Phase 4A resumption
checklist — §2's nine assumptions, §3's divergence decision, §4's pagination decision, §6's ordered steps).

**What this phase is:** the one job that has never been written — a `src/lib/youtube/` adapter that turns a
real authenticated session into the `RawActivity` that `src/lib/analysis/` already consumes, plus the route
and page that serve the result.

**What this phase is not:** no database, no share links, no OG image, no account deletion, no queue, no tone
pass, no archetype redesign. The tone pass is a separate, later task.

---

## 0. The four decisions this plan is built on

These were open in `PHASE-4A-CHECKLIST.md` §3 and §4, which state they "must be decided in writing before the
adapter's shape is fixed". They are now decided. **Do not re-litigate them mid-implementation.**

| # | Decision | Locked choice | Consequence |
|---|---|---|---|
| **D1** | The divergence signal, which needs a category per subscribed channel that `subscriptions.list` does not return | **Per-channel divergence**, computed from data already in hand | Zero extra API calls. New metric, so it needs its own thresholds, evidence and tests. The existing category-divergence rule stays but goes dormant on the live path — see §3.4. |
| **D2** | An incomplete read is unrepresentable because `DataSourceStatus` is `ok \| empty \| unavailable` | **Add `'truncated'`** to `DataSourceStatus`, and delete the two dead `RawPlaylist` fields | A contract change touching `types.ts`, `sanitize.ts`, `payload.ts` and `sources-panel.tsx`. |
| **D3** | Where a real report is served, given `/api/analyze` takes a fixture key by design and no database exists | **New route `app/api/analyze/library/route.ts` + new page `app/report/live/page.tsx`**, with a 24h in-process cache | The demo route and page are untouched; the `app/` file allowlist in `tests/unit/app-boundary.test.ts` must be updated in the same change. |
| **D4** | Whether to record real provider responses before writing the adapter | **Yes — step 0 is a throwaway script that dumps real JSON to disk**, and assumptions A1–A9 are settled against those dumps before any adapter code exists | Nothing under `src/` is written until step 0 has run and its output has been read. |

### Why D1 is per-channel and not the previously-approved option 3

`PHASE-4A-CHECKLIST.md` §3 recommended option 3 ("redefine divergence on likable data"). Per-channel
divergence is a strictly better fit and costs nothing:

- Both sides of the comparison are **already in the payload**: `RawSubscription.channelId` and
  `RawLikedVideo.channelId`. Zero extra calls, zero new endpoints, zero quota change.
- It restores the joke the checklist says the category rule exists for — *"you follow 40 coding channels and
  have never liked a single video from 12 of them"* — without needing to know any channel's category.
- It is computable from the **recorded** data in step 0, so its threshold can be calibrated against a real
  account instead of guessed.

The category-divergence rule is *not* deleted (that would churn many fixture expectations). See §3.4 for how
its dormancy is documented honestly rather than silently.

---

## 1. Definition of done

1. `src/lib/youtube/` exists and turns a real access token into a `RawActivity` with no change to the
   *semantics* of `src/lib/analysis/` or `src/lib/ai/` — only the additions in §3.
2. D1–D4 are reflected in code, and each is covered by a named test in §6.
3. A report built from a real account renders at `/report/live` and survives the client-bundle secret scan (§7).
4. `npm run typecheck`, `npm test`, `npm run build` and `npx playwright test` all pass.
5. `PLAN.md` §2's quota table matches what the adapter actually calls (§8).
6. Every row of `PHASE-4A-CHECKLIST.md` §2 is marked validated or explicitly deferred, in writing, in this
   file's §5.

---

## 2. File manifest

Nothing else may be added without a note in this file explaining why.

### New — committed

| File | Purpose |
|---|---|
| `src/lib/youtube/client.ts` | Endpoint constants, the authed GET, the paging loop, the four-way outcome. Reads no env. |
| `src/lib/youtube/sources.ts` | One function per provider source: channel, subscriptions, liked videos, playlists, category names. |
| `src/lib/youtube/adapt.ts` | `collectActivity()` — calls the sources, maps them to `RawActivity`. The adapter's only entry point. |
| `src/lib/report/library.ts` | `runLibraryReport()` + the in-process cache. The live twin of `src/lib/report/demo.ts`. |
| `app/api/analyze/library/route.ts` | `POST` — session in, `ReportPayload` out. First caller of `ensureFreshSession`. |
| `app/report/live/page.tsx` | Server component; renders the same `ReportDashboard` as `/report/[fixture]`. |
| `tests/fixtures/recorded.ts` | The recorded fixture collection, `provenance: 'recorded'`. Separate from `FIXTURES` — see §5.3. |
| `tests/unit/youtube-client.test.ts` | §6.1 |
| `tests/unit/youtube-adapt.test.ts` | §6.2 |
| `tests/unit/analysis-divergence.test.ts` | §6.3 |
| `tests/unit/api-analyze-library.test.ts` | §6.5 |

### New — never committed

| File | Purpose |
|---|---|
| `scratch/` (whole directory) | Step 0's script and raw dumps. Add `scratch/` to `.gitignore` **in the same commit as the script**. |

### Modified

| File | Change |
|---|---|
| `src/lib/analysis/types.ts` | `'truncated'` status; `divergence` block on `SignalSet`; delete `RawPlaylist.itemVideoIds`/`itemTitles` |
| `src/lib/analysis/metrics.ts` | Compute the `divergence` block; drop the `itemVideoIds` length from the playlist count |
| `src/lib/analysis/contradictions.ts` | New `flag:divergence:dead-subscriptions` rule; comment on the dormancy of the category rule |
| `src/lib/analysis/config.ts` | New thresholds in `RED_FLAG_THRESHOLDS` |
| `src/lib/analysis/sanitize.ts` | Accept `'truncated'` in `coerceSources`; drop the deleted-fields clamp |
| `src/lib/report/payload.ts` | Widen `DemoLabel.provenance` to `'synthetic' \| 'recorded' \| 'live'` |
| `components/report/sources-panel.tsx` | `truncated` tone and label; provenance-aware footer copy |
| `components/report/report-dashboard.tsx` | The hardcoded `Demo · synthetic data` eyebrow must follow `provenance` |
| `tests/unit/app-boundary.test.ts` | Add the two new `app/` files to the allowlist |
| `tests/unit/fixture-contract.test.ts` | Cover the recorded collection |
| `.gitignore` | `scratch/` |

---

## 3. Contract changes, exactly

Do these **before** writing the adapter, so the adapter has something correct to target.

### 3.1 `DataSourceStatus` gains `'truncated'`

`src/lib/analysis/types.ts`:

```ts
export type DataSourceStatus = 'ok' | 'empty' | 'unavailable' | 'truncated';
```

`'truncated'` means: *the read succeeded and then stopped at our page cap. There may be more.* It is never a
substitute for `'unavailable'` (the read failed) and never for `'empty'` (the read succeeded and there was
nothing).

Then, in `src/lib/analysis/sanitize.ts`, `coerceSources` already whitelists the statuses; add `'truncated'` to
that whitelist. Do **not** let the existing `status: 'ok'` fallback swallow it — that would erase the one
signal this decision exists to carry.

`components/report/sources-panel.tsx` renders `source.status` raw. Add `'truncated'` to its `STATUS_TONE` map
and give it a display label of `partial` — the bare word "truncated" is not something a visitor should have to
decode.

### 3.2 `RawPlaylist` loses its two dead fields

`itemVideoIds` and `itemTitles` are documented "first page … if fetched", are populated by no fixture, and are
read by nothing except a defensive clamp. This phase does not fetch per-playlist items (see §4.6), so they
would stay permanently empty. Delete both, and in `sanitize.ts` reduce the count clamp to the declared
`itemCount` alone.

Update `tests/unit/fixture-contract.test.ts` in the same commit — it is the test that currently asserts the
clamp.

### 3.3 `SignalSet` gains a `divergence` block

`src/lib/analysis/types.ts`, added to `SignalSet`:

```ts
divergence: {
  /** Subscriptions with no liked video from that channel anywhere in the read. */
  deadSubscriptionCount: number;
  /** deadSubscriptionCount / counts.subscriptions. 0 when there are no subscriptions. */
  deadSubscriptionShare: number;
  /** Liked videos whose channel is not subscribed to. The mirror image, for contrast. */
  likedButNotSubscribedCount: number;
  /** Denominators actually used, so a share can never be quoted against the wrong total. */
  subscriptionDenominator: number;
  likedChannelDenominator: number;
};
```

**Do not add channel titles to this block.** `SignalSet` is the model's input and the evidence panel's source,
and channel titles are raw provider records that identify the user's account. The metric is therefore counts
only, and every evidence label built from it must be a sentence about a number — never a list of channels.

`EvidenceKind` already contains `'divergence'`; reuse it. The evidence id slug is
`divergence-dead-subscriptions`.

### 3.4 The category-divergence rule goes dormant, on purpose and in print

`contradictions.ts` computes divergence per *category*, which requires `RawSubscription.categoryId`. On the
live path that field is always `null` (this phase does not resolve it — that was the rejected D1 option), so
that rule fires only on synthetic fixtures from here on.

Do not delete it: deleting it would churn a large number of existing fixtures and assertions for no behavioural
gain. Instead put a `shortcut:` comment at the rule stating the limit and the upgrade trigger:

```ts
// shortcut: this flag can only fire when RawSubscription.categoryId is populated, which the live
// adapter never does — it is reachable from fixtures only until subscription categories are resolved.
```

Dropping a rule quietly would be the dishonest option; a labelled dormant rule is not.

---

## 4. The adapter — `src/lib/youtube/{client,sources,adapt}.ts`

Three files, not nine. Each has exactly one job: talk to the provider / name the sources / assemble the
contract. **No module under `src/lib/youtube/` may read `process.env`** — the access token arrives as an
argument. That keeps the exactly-two-readers rule in `tests/unit/ai-boundary.test.ts` true.

### 4.1 `client.ts` — the four-way outcome

```ts
export type YouTubeFetch = typeof fetch;

/** The one shape every provider call resolves to. Never throws. */
export type ClientOutcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'empty' }
  | { kind: 'unavailable'; reason: string }
  | { kind: 'truncated'; value: T };

/** Pages combined, with the cap's effect carried in the kind. */
export type PagedOutcome<T> =
  | { kind: 'ok' | 'truncated'; items: T[] }
  | { kind: 'empty' }
  | { kind: 'unavailable'; reason: string };

export function createYouTubeClient(
  accessToken: string,
  options?: { fetch?: YouTubeFetch; timeoutMs?: number },
): {
  get<T>(path: string, params: Record<string, string>): Promise<ClientOutcome<T>>;
  listAll<T>(path: string, params: Record<string, string>, maxPages: number): Promise<PagedOutcome<T>>;
};
```

Requirements this file must satisfy, each one an explicit test in §6.1:

- **A provider failure is never `empty`.** 401, 403 (including `quotaExceeded`), 429, any 5xx, a thrown fetch
  and a timeout all map to `'unavailable'`. This is `PHASE-4A-CHECKLIST.md` A9, and it is the assumption whose
  failure makes the report say *"you have nothing"* when it means *"we could not read it"*.
- **A success with an empty `items` array is `'empty'`**, and its `itemCount` is 0.
- **`reason` is never a credential.** Carry the status and Google's own error code — never the token, never a
  request header, never a response body.
- `AbortSignal.timeout(timeoutMs)` on every call, `cache: 'no-store'`, and `Authorization: Bearer <token>`.
- **`listAll` marks `'truncated'`** when a `nextPageToken` is still present after `maxPages` pages. It does not
  follow the token past the cap and it does not pretend the cap is the end of the collection.

### 4.2 `sources.ts` — one function per source

```ts
export async function fetchChannel(client): Promise<{ channel: RawChannel | null; likesPlaylistId: string | null; status: DataSourceStatus; itemCount: number }>;
export async function fetchSubscriptions(client): Promise<{ items: RawSubscription[]; status: DataSourceStatus; itemCount: number }>;
export async function fetchLikedVideos(client, likesPlaylistId: string): Promise<{ items: RawLikedVideo[]; status: DataSourceStatus; itemCount: number }>;
export async function fetchPlaylists(client): Promise<{ items: RawPlaylist[]; status: DataSourceStatus; itemCount: number }>;
export async function fetchCategoryNames(client): Promise<{ names: Record<string, string>; status: DataSourceStatus; itemCount: number }>;
```

Field mapping rules, each one a test in §6.2:

| Field | Source | Rule |
|---|---|---|
| `RawChannel.subscriberCount` | `statistics.subscriberCount` | `hiddenSubscriberCount: true` → `null`, never `0` (A4). A string that is absent is `null`. |
| `likesPlaylistId` | `contentDetails.relatedPlaylists.likes` | The dependency that forces channels to go first. |
| `RawSubscription.categoryId` | — | **Always `null`.** Documented in `types.ts`; this phase does not resolve it. |
| `RawSubscription.subscribedAt` | `snippet.publishedAt` | A6 — validated in step 0, not assumed. |
| `RawLikedVideo.likedAt` | `playlistItems.list` → `snippet.publishedAt` | A1 — validated in step 0, not assumed. |
| `RawLikedVideo.videoPublishedAt` | `videos.list` → `snippet.publishedAt` | |
| `RawLikedVideo.categoryId` | `videos.list` → `snippet.categoryId` | `null` when the id does not resolve against the category map. |
| `RawLikedVideo.durationSeconds` | `contentDetails.duration` | ISO-8601 → seconds. `P0D` (a live stream) → `null`, **not** 0 (A2). |
| `RawLikedVideo.viewCount` / `likeCount` | `statistics.*` | Absent → `null`. **Never coerce to 0** — a hidden count read as 0 fabricates an obscurity finding (A3). |
| `RawPlaylist.itemCount` | `contentDetails.itemCount` | From `playlists.list` alone. No pagination needed. |
| `categoryNames` | `videoCategories.list` | `id → snippet.title`. Unresolved ids degrade to `Category <id>` (A5). |
| `fetchedAt` | injected clock | A UTC ISO string. |

### 4.3 `adapt.ts` — the single entry point

```ts
export async function collectActivity(params: {
  accessToken: string;
  fetch?: YouTubeFetch;
  now?: () => number;
}): Promise<RawActivity>;
```

- Calls `fetchChannel` **first** (nothing else can start without the likes playlist id), then runs
  `fetchSubscriptions`, `fetchLikedVideos`, `fetchPlaylists` and `fetchCategoryNames` concurrently.
- **Never throws.** A source that failed contributes an empty array plus `status: 'unavailable'` in
  `sources`. The caller decides what to do about that; `collectActivity` only reports it.
- Every `DataSourceReport` in `sources` carries the status its own outcome produced, including `'truncated'`.
- `fetchedAt` comes from `now()`, so the whole module stays testable without stubbing a clock.

### 4.4 Call and page budget

| Call | Units | Cap | Source status can be |
|---|---|---|---|
| `channels.list(mine=true)` | 1 | 1 | ok / empty / unavailable |
| `videoCategories.list` | 1 | 1 | ok / unavailable |
| `subscriptions.list(mine=true)` | 1/page | 3 pages (150) | ok / empty / unavailable / **truncated** |
| `playlistItems.list(likes)` | 1/page | 3 pages (150) | ok / empty / unavailable / **truncated** |
| `playlists.list(mine=true)` | 1 | 1 (max 25) | ok / empty / unavailable |
| `videos.list` (50 ids per call) | 1 per 50 | ⌈150/50⌉ = 3 | ok / unavailable |
| **Total** | **≤ 12** | | |

`videos.list` is called with up to 50 comma-separated ids **in one request**, never in a loop over ids.

12 units against 10,000/day is ~830 reports/day. **`search.list` is never called** — it costs 100 units and
buys nothing this phase needs.

### 4.5 What is deliberately not fetched

- **`playlistItems.list` per playlist.** `Plan` §2 budgeted ≤5 of these; this phase drops them. Their output
  would only populate the two fields D2 deletes, and `RawPlaylist.itemCount` already comes from
  `playlists.list`. Dropping them removes up to 5 units and 5 round trips for zero product change.
- **A category per subscribed channel.** Rejected in D1: ~150 extra calls and latency well past budget.

### 4.6 Regression rule

If any of this requires a change to the *meaning* of `src/lib/analysis/` or `src/lib/ai/` beyond §3, stop and
demonstrate it with a failing test first. The adapter targets an existing total contract; it does not get to
move it.

---

## 5. Step 0 — record real responses first (D4)

Nothing under `src/` is written until this has run and its output has been read.

### 5.1 The script

Create `scratch/record-youtube.mjs`. Add `scratch/` to `.gitignore` in the same commit.

Run it as:

```
node --env-file=.env.local scratch/record-youtube.mjs
```

It must:

1. Refuse to start if port 3000 is already in use, so it can never silently sit behind a running dev server.
2. Start a `node:http` server on port 3000 that answers **exactly** `GET /api/auth/google/callback`. This is
   deliberate: `GOOGLE_OAUTH_REDIRECT_URI` is already registered as
   `http://localhost:3000/api/auth/google/callback`, and Google requires a byte-for-byte match. Registering a
   second redirect URI is the user's work; reusing the registered one is not.
3. Print an authorize URL built the same way `src/lib/auth/oauth.ts` builds it — PKCE `S256`,
   `access_type=offline`, `prompt=consent`, `scope=https://www.googleapis.com/auth/youtube.readonly` — then
   wait for the browser redirect.
4. Exchange the code at `https://oauth2.googleapis.com/token`, print the granted scope, and **not** print the
   tokens.
5. Call each endpoint below and write the raw JSON to `scratch/dumps/<name>.json`:

   | Dump | Call |
   |---|---|
   | `channels.json` | `channels.list?part=snippet,contentDetails,statistics&mine=true` |
   | `video-categories.json` | `videoCategories.list?part=snippet&regionCode=<your region>` |
   | `subscriptions-p1.json`, `-p2`, `-p3` | `subscriptions.list?part=snippet&mine=true&maxResults=50&pageToken=…` |
   | `likes-p1.json`, `-p2`, `-p3` | `playlistItems.list?part=snippet&playlistId=<likes id>&maxResults=50&pageToken=…` |
   | `playlists.json` | `playlists.list?part=snippet,contentDetails&mine=true&maxResults=25` |
   | `videos-1.json` … | `videos.list?part=snippet,contentDetails,statistics&id=<≤50 ids>` |
   | `bad-token.json` | `channels.list?mine=true` with a deliberately invalid token |

6. Also record, into `scratch/dumps/notes.md`: the item count each call returned, whether a `nextPageToken`
   survived three pages, and the exact HTTP status and `error.errors[0].reason` from `bad-token.json`.

### 5.2 Settle A1–A9 against the dumps before writing any adapter code

Fill in this table in `scratch/dumps/notes.md`, and copy the answers into §5.3 of *this* file.

**Filled in from a live recording made 2026-10-17.** Every row below is measured, not inferred; the two rows
that did *not* come back clean are called out in §5.2a.

**This table is where `PHASE-4A-CHECKLIST.md` §2's nine rows are settled** (plan §11 step 12). That checklist
is the pre-Phase-4A record of what was assumed; it is left as it was written, and its rows resolve here — A2's
`P0D` case and A4's hidden-subscriber case remain **unverified against real data** because the recorded account
contained neither, and both are marked as such above rather than settled.

| # | Assumption to confirm from the dump | Confirmed? |
|---|---|---|
| A1 | On the likes playlist, `snippet.publishedAt` is *when the user liked*, not when the video was published. Check against a like whose date you remember. | **Confirmed as "not the publish time", with a 10% defect.** 0 of 148 pairs matched the video's publish time and the spread ran to ~14 years, so it is a like-shaped timestamp. **But 15 of 148 landed up to 19.27 h *before* the video was published** — impossible for a like. See §5.2a. |
| A2 | `contentDetails.duration` is ISO-8601 and parses; a livestream returns `P0D`; a long video returns hours. | **Partly.** 148 of 148 matched the ISO-8601 pattern and parsed; **18 were an hour or longer** (e.g. `PT1H20M19S`, `PT7H50M13S`). **`P0D` is NOT confirmed** — this account's likes contain no livestream (`liveBroadcastContent: none` on all 148, `p0dCount: 0`). Keep the `P0D` → `null` rule, but mark it untested against real data. |
| A3 | `statistics.viewCount`/`likeCount` are **strings**, and are **absent** rather than `"0"` when hidden. | **Confirmed.** `viewCount` was a string 148/148, `likeCount` a string 147/148. **One item omitted `likeCount` entirely rather than sending `"0"`** — the absence case is real and observed. `viewCount` was never absent (0 of 148). |
| A4 | `statistics.subscriberCount` plus `hiddenSubscriberCount: true` on a channel that hides them. | **Half confirmed.** `subscriberCount` **is a string** (`"19"`). `hiddenSubscriberCount` was `false`, so the hidden → `null` path is still unobserved against real data. |
| A5 | `videoCategories.list` ids resolve for your region and match the ids your liked videos report. | **Confirmed.** `snippet.country: IN` resolved 31 categories for regionCode `IN`; the liked videos carried 9 distinct ids (1, 10, 20, 22, 23, 24, 25, 27, 28) and **none was unresolved**. |
| A6 | `subscriptions.list` → `snippet.publishedAt` is *when the user subscribed*. | **Confirmed.** 150 items, all ending in `Z`, zero offsets, spanning 2024-04 to 2026-09. `subscriptions.list` carries no category id, exactly as assumed. |
| A7 | How many likes a heavy account actually returns in three pages, and whether a `nextPageToken` remains. | **Confirmed, and worse than assumed.** Likes: exactly 150 with a `nextPageToken` still remaining. Subscriptions: exactly 150 with a `nextPageToken` still remaining. **Both collections truncate at the cap on an ordinary account**, so `'truncated'` (D2) is the normal case, not the exception. |
| A8 | Every timestamp carries a UTC offset and ends in `Z`. | **Confirmed.** `channels`, `subscriptions`, `playlistItems` and `videos` all reported `allEndWithZ: true` with 0 offsetless values, across 446 timestamps. |
| A9 | `bad-token.json` returns a status and reason that the client maps to `'unavailable'` — **not** to `'empty'`. | **Confirmed.** HTTP **401**; the reason is at **`error.errors[0].reason` = `"authError"`** with `error.status = "UNAUTHENTICATED"` and `error.code = 401`. The reason is nested **under `error`**, which is the exact path the first probe got wrong — the live client must decide on **HTTP status** and read the reason from `error.errors[0].reason`. |

### 5.2a The two defects the recording exposed

**1. A1's 10% tail is physically impossible, and nothing in the current design would notice.**

15 of 148 liked videos carried a `likedAt` **earlier than the video's own publication**, by 0.89 h to 19.27 h,
with `liveBroadcastContent: none` on all of them (so premieres and livestreams are not the explanation, and the
affected videos skew long — `PT3H18M15S`, `PT7H50M13S`, `PT7H30M30S`). The field is still overwhelmingly
like-shaped: 133 pairs were *after* publication with gaps ranging to ~14 years, and **zero** were exactly equal,
which rules out "it is just the publish time".

Consequence if used blindly: `likedAt` feeds `likeHours`, `lateNightShare` and `recencyLag`. A 19-hour error can
move a like into or out of the 00:00–05:00 late-night window, and can make `recencyLag` **negative** — "liked a
video before it existed". The honest fix, pending sign-off (§5.2b), is to accept the field but **refuse to let an
impossible value pass silently**: keep the item, and count it in a warning so the report can say how many
timestamps preceded publication rather than quietly folding them in.

**2. `videos.list` silently omits ids it cannot serve, and `RawLikedVideo` cannot represent the result.**

150 ids were requested in 3 batched calls, all HTTP 200, and **148 items came back** — two ids (`Hj0k5EcjbXw`,
`iayfb2SGR6g`) were dropped by the provider with no error at all. `RawLikedVideo.videoPublishedAt`,
`title`, `channelId` and `channelTitle` are all required, so an unhydrated like **cannot be expressed in the
current contract**, and a naive adapter would either crash or fabricate a value. The pending decision (§5.2b) is
to drop them and report the count.

**Smaller notes, recorded for accuracy.** The first probe run reported `overAnHourCount: 0`; the true figure is
**18**, so that probe metric was wrong (it never affected the adapter). The account is small — 19 subscribers,
150 subscriptions, 150 likes, 10 playlists — and its likes span minutes-old uploads to a 14-year-old back
catalogue, so the recency and obscurity signals will have real spread to work with.

### 5.2b Decisions this recording required — both approved and locked

| # | Decision | Locked choice |
|---|---|---|
| R1 | What to do when `likedAt` precedes the video's publication | **Keep the item, add the `like-before-publish` warning code, and count it.** Never silently accept an impossible timestamp; never drop a like for it; never fabricate a clamped value. |
| R2 | What to do when `videos.list` does not return a requested id | **Drop the like from `likedVideos` and report the dropped count** via the `likes-missing-metadata` warning code. `RawLikedVideo.videoPublishedAt` stays **required** — making it nullable would ripple through `metrics.ts` for 1.3% of items. |

A3, A8 and A9 are the three where a wrong answer produces a *confident* wrong report rather than a degraded
one. They get the first live calls and a written answer, not an inference.

### 5.3 From dumps to fixtures — and the privacy rule

**A raw dump is the user's real account data.** It contains their subscriptions, their liked titles and their
channel. It must never be committed, and `tests/fixtures/recorded.ts` must not be a copy of it.

The rule:

- `scratch/dumps/` stays gitignored and is deleted when the phase is done.
- `tests/fixtures/recorded.ts` is a **shape fixture**: the real field names, real types, real nulls, real
  string-vs-number behaviour, and the real `nextPageToken`/`error.errors[0].reason` structure — with every
  human-readable string (video titles, channel titles) replaced by a neutral placeholder.
- Its doc comment states plainly which properties are verbatim from the provider and which were substituted,
  and names the date the recording was made.
- It is a **separate collection** from `FIXTURES` in `tests/fixtures/synthetic.ts`. Do not append to
  `FIXTURES`: `tests/unit/contract.test.ts` asserts every entry there is `provenance: 'synthetic'`, and that
  assertion is load-bearing.
- The synthetic fixtures stay. They are the only ones covering the sparse and hostile paths, and
  `synthetic.ts`'s own doc comment says to replace them only when real ones exist — not to delete them.

---

## 6. Tests to add

Each is required. A test that has not been run is not evidence, so run them as you write them.

### 6.1 `tests/unit/youtube-client.test.ts`
Injected `fetch`, no network, ever. Cover:
- success with items → `ok`, and `itemCount` equals the items returned;
- success with `items: []` → `empty`, `itemCount` 0;
- **401, 403, 403 with `error.errors[0].reason === 'quotaExceeded'`, 429, 500, 503, a thrown fetch and a
  timeout each map to `'unavailable'`** — one assertion per case, and an explicit assertion that none of them
  is `'empty'` (A9);
- an unparsable body → `'unavailable'`, not `'empty'`;
- `listAll` at the cap with a surviving `nextPageToken` → `'truncated'`, and it stops there;
- `listAll` under the cap → `'ok'`;
- no outcome's `reason` contains the access token (assert against a distinctive fake token value).

### 6.2 `tests/unit/youtube-adapt.test.ts`
The recorded fixture shapes through `collectActivity`, with an injected `fetch` and an injected clock. Assert:
- `PT1M30S` → 90; `PT0S` → 0; `P0D` → **`null`** (A2);
- a string `viewCount` becomes a number; an absent `viewCount` stays `null`, never 0 (A3);
- `hiddenSubscriberCount: true` → `subscriberCount: null` (A4);
- an offset-less date-time is rejected (A8);
- every `RawSubscription.categoryId` is `null`;
- `sources` faithfully carries `ok` / `empty` / `unavailable` / `truncated` per source;
- **one whole source unavailable while others succeed still yields a usable `RawActivity`** — the report
  degrades instead of failing;
- `collectActivity` never throws for any of the above.

### 6.3 `tests/unit/analysis-divergence.test.ts`
The new metric, against `analyze()`:
- fires at the threshold and is silent below both the count and the share thresholds;
- `deadSubscriptionShare` is 0, not `NaN`, when there are no subscriptions;
- every fired flag's `evidenceIds` resolve against `analysis.evidence` (the invariant the whole report rests on);
- the evidence label and the flag detail contain **no channel or video title**;
- property check: the counts are consistent with the input for an empty likes list, an all-likes-matched
  subscription list, and a single subscription.

### 6.4 Threshold calibration
Start the new thresholds at `deadSubscriptionShare: 0.5` and `deadSubscriptionCount: 10` in
`RED_FLAG_THRESHOLDS`. Then compute the real value from the step 0 dump and record the observed number in a
comment beside the thresholds. Guessed constants that were never checked against real data are exactly the
kind of thing this phase exists to remove.

### 6.5 `tests/unit/api-analyze-library.test.ts`
The route, with the adapter and the token endpoint mocked:
- no `GOOGLE_OAUTH_CLIENT_ID` → **503**, and nothing is sent anywhere;
- no cookie → 401 / redirect with `?auth=required`;
- an expired session with a **rejected** refresh → `?auth=reconnect-required` (never a retryable error);
- a transient refresh failure → 503, and the session cookie is **not** cleared;
- every source `unavailable` → an error, **not** an empty report;
- a refreshed session → `Set-Cookie` is present on the response;
- a second identical request inside the cache window calls the adapter **once** (assert the call count);
- no response body contains the access token (assert against a distinctive fake token value).

### 6.6 Existing tests to update, not weaken
`tests/unit/fixture-contract.test.ts` (§3.2), `tests/unit/app-boundary.test.ts` (the two new `app/` entries),
and `tests/unit/report-payload.test.ts` if the widened `provenance` union touches its assertions. **No
assertion may be loosened to make a change pass.** If one has to change, say why in the commit message.

---

## 7. The route, the page and the cache

### 7.1 `app/api/analyze/library/route.ts`

`POST`, no request body, `export const runtime = 'nodejs'` (it reaches the Gemini SDK).

Order of operations, and each step's own failure answer:

1. `readAuthConfig()` → `null` ⇒ **503**, with copy that says sign-in is not configured. Never a redirect to
   Google from here.
2. Read the `rt_session` cookie (`SESSION_COOKIE_NAME`).
3. **`ensureFreshSession(cookie, config)`** — this is the first caller that module has ever had, which is the
   whole point of it existing. Map its four outcomes:
   - `'signed-out'` ⇒ redirect to `/?auth=required`;
   - `'reconnect-required'` ⇒ redirect to `/?auth=reconnect-required` (the landing page already renders that
     notice);
   - `'unavailable'` ⇒ **503**, leave the cookie alone — a transient provider failure must not sign anyone out;
   - `'ready'` ⇒ carry on, and set `Set-Cookie` when `state.cookie !== null`, using the same construction as
     `app/api/auth/google/callback/route.ts`.
4. `collectActivity` → if **every** source is `'unavailable'`, answer with an error. Do not render a report.
5. `runLibraryReport(activity, timeZone)` — analyze, generate, project.
6. Return with `cache-control: no-store`, exactly as the demo route does.

Every error body must be our own copy. A provider error, a status, or a token must never reach the browser.
The user's timezone comes from the request; when it is absent or invalid, fall back to `UTC` and let the
existing `invalid-time-zone` warning say so.

### 7.2 `src/lib/report/library.ts`

`src/lib/report/demo.ts` is the pattern: one entry point used by both the route and the page, so they cannot
drift on what "a report" means.

```ts
export async function runLibraryReport(
  activity: RawActivity,
  timeZone: string,
  options?: { now?: () => number },
): Promise<ReportPayload>;
```

It passes a label with `provenance: 'live'`, `fixture: 'live'`, and copy that says plainly this is the
visitor's own library as read-only access exposed it.

**The cache:** a module-scope `Map` of `cacheKey → { payload, expiresAt }`, 24h TTL, capped at ~50 entries,
evicted oldest-first. `cacheKey` is `sha256(refreshToken ?? accessToken)` — never the token itself, and never
in the payload.

```ts
// shortcut: keyed on a hash of the refresh token because the scope grants no stable user id
// (youtube.readonly carries no `openid`), so a rotating access token would miss on every refresh.
```

Two `shortcut:` limits to state in comments, because both are real: the cache dies with the process (fine for
a local demo, wrong behind more than one instance), and a rotated refresh token invalidates the entry rather
than refreshing it.

### 7.3 `app/report/live/page.tsx`

A static segment, so it is preferred over `[fixture]` for that path — confirm `live` is not a demo key (it is
not; `demoKeys()` returns fixture names plus `empty-library`).

It mirrors `app/report/[fixture]/page.tsx`: read the cookie, `ensureFreshSession`, `collectActivity`,
`runLibraryReport`, render the same `ReportDashboard`. It awaits `cookies()`, so it is dynamic and cannot be
statically rendered with someone else's data baked in.

Its "signed out" and "reconnect required" states must render honest copy with a link to `/api/auth/google` —
never a report, and never a spinner.

### 7.4 Two component changes

- `sources-panel.tsx`: the footer currently reads `Demo library …` and the provenance word directly. Make the
  wording follow `provenance` so a live report never describes itself as a demo.
- `report-dashboard.tsx`: the eyebrow at the top of the masthead is hardcoded `Demo · synthetic data`. Same
  problem, same fix. Do not touch the comment in that file containing the literal `innerHTML` — a boundary
  test asserts it is still there and that no code uses it.

---

## 8. Verification, in order

Run each of these and read the output. A command that did not run is not a pass.

```
npm run typecheck          # expect exit 0
npm test                   # expect 0 failures; record the new file/test count
npm run build              # expect "Compiled successfully"
npx playwright test        # expect the existing 22 passing, all axe runs clean
```

Then the manual live check, which is the only thing that proves the phase:

1. `npm run dev` (an environment change is never picked up by a production build without a rebuild).
2. Open `/`, click **Connect with Google**, and complete the consent screen.
3. Confirm the landing page shows **Connected**.
4. Open `/report/live` and read the whole report.
5. Refresh it and confirm the second load is served from cache.
6. Sign out, and confirm the grant is revoked and `/report/live` no longer renders a report.

Secret scan, as `PHASE-4A-CHECKLIST.md` §7 requires: grep `.next/static` for the client id, the client secret
and any `AIza` prefix, using `.next/server` as the negative control. Expect zero hits in `static`, hits in
`server`.

### 8.1 `PLAN.md` §2 must then match reality

After step 0, replace §2's quota table with the actual calls in §4.4 of this file. This is part of the
definition of done.

---

## 9. Must not change

These are enforced by existing tests. Each is listed with the thing that would catch a violation, so a
regression is a named failure rather than a surprise.

| Invariant | Enforced by |
|---|---|
| Exactly one `'use client'` file: `components/demo-action.tsx` | `tests/unit/app-boundary.test.ts` |
| `process.env` readers are exactly `['lib/ai/gemini.ts', 'lib/auth/config.ts']` | `tests/unit/ai-boundary.test.ts` |
| No `dangerouslySetInnerHTML`, no `.innerHTML =`, no `outerHTML` outside comments | `tests/unit/app-boundary.test.ts` |
| No `NEXT_PUBLIC_` / `VITE_` / `PUBLIC_` anywhere in `src/`, `app/`, `components/` | `tests/unit/app-boundary.test.ts` |
| No Gemini SDK import in `app/` or `components/`; `/api/analyze` stays on the Node runtime | `tests/unit/app-boundary.test.ts` |
| `analysis/` imports nothing but its own siblings — never `ai/`, never a network client, never auth | `tests/unit/boundary.test.ts` |
| `analysis/` reads no ambient clock, no randomness, no I/O, no DOM | `tests/unit/boundary.test.ts` |
| `POST /api/analyze` accepts a bare fixture key and nothing else | `tests/unit/api-analyze.test.ts` |
| The score and archetype are computed before the writer runs and are never read from the model | `tests/unit/report-demo.test.ts` |
| The demo path works with no OAuth client and no Gemini key | `tests/unit/report-demo.test.ts`, `e2e/demo.spec.ts` |
| The e2e suite makes no off-origin request | `e2e/demo.spec.ts` |
| The sparse and hostile synthetic fixtures stay | `tests/unit/contract.test.ts` |

Three more that are not test-enforced and must be honoured by hand: nothing writes raw provider data to disk
in a committed path; no token, title or provider error appears in a log line; and every factual claim in a live
report still cites an evidence id that exists.

---

## 10. Risks and open items

| # | Risk | Severity | Handling |
|---|---|---|---|
| 1 | The recorded fixture leaks the user's real subscriptions and liked titles into a public repo | **High** | §5.3: dumps stay gitignored; the fixture is shape-only with substituted strings and says so |
| 2 | A failed read renders as "you have nothing" | **High** | A9 mapped to `'unavailable'` with a per-case test; the route refuses to render a report when every source failed |
| 3 | Truncation is read as completeness | Medium | D2's `'truncated'` status, surfaced as `partial` in the sources panel |
| 4 | The single-process cache is wrong behind more than one instance | Medium | Named as a `shortcut:` with its upgrade trigger; this app runs locally |
| 5 | The new divergence threshold is a guess | Medium | §6.4 — calibrated against the step 0 dump and recorded as a comment |
| 6 | **Archetypes have not been revisited.** `productivity-procrastinator` is defined by Education *category* divergence, which the live path cannot produce | Medium | Out of scope on purpose. Live accounts will land on the other archetypes. Revisit only if a live report's archetype reads wrong |
| 7 | Latency exceeds the ~5–6 s budget on a large library | Low | Caps in §4.4; `'truncated'` states it instead of hiding it |
| 8 | Refresh-token rotation on password change | Low | Already handled: surfaced as `?auth=reconnect-required`, never as a retryable error |
| 9 | First live OAuth sign-in is the first time the flow meets Google | Medium | Correct-by-construction plus mocked responses until step 0 runs; step 0 is exactly that test |

### Still unverified after this phase

- Nothing here has been seen by Google until step 0 runs. The registered redirect URI, the consent screen, the
  scope grant and the token response shape are unverified until then.
- Assumption rows A1–A9 are only settled once §5.2 is filled in.

---

## 11. Ordered task list

Work in this order. Each step is independently checkable, and no step may start before the one above it passes.

1. **Branch and baseline.** Record the current commit. Run `npm run typecheck`, `npm test`,
   `npm run build`, `npx playwright test` and note the counts, so a later failure is attributable.
2. **`scratch/record-youtube.mjs` + `.gitignore`.** Run it. Fill in §5.2's table and §5.3 of this file.
   **Read the dumps before writing anything else.**
3. **Contract changes (§3).** `'truncated'`, delete the two `RawPlaylist` fields, add the `SignalSet.divergence`
   block, add the thresholds. Run `npm run typecheck` and `npm test` — expect failures only in the tests §6.6
   says need updating.
4. **`tests/fixtures/recorded.ts`.** Shape-only, per §5.3. Extend `tests/unit/fixture-contract.test.ts`.
5. **The divergence metric.** `metrics.ts` + `contradictions.ts` + `tests/unit/analysis-divergence.test.ts`.
   Calibrate the threshold from the dump (§6.4). Green before continuing — this is the only analysis-layer
   change in the phase.
6. **`src/lib/youtube/client.ts` + `tests/unit/youtube-client.test.ts`.** A9 first.
7. **`src/lib/youtube/sources.ts` + `src/lib/youtube/adapt.ts` + `tests/unit/youtube-adapt.test.ts`.**
8. **`src/lib/report/library.ts`**, including the cache and its two `shortcut:` comments.
9. **`app/api/analyze/library/route.ts` + `tests/unit/api-analyze-library.test.ts`.** The first caller of
   `ensureFreshSession`.
10. **`app/report/live/page.tsx`**, the two component changes, and the `app-boundary` allowlist update in the
    same commit — the allowlist test fails otherwise.
11. **Full verification (§8)**, including the manual live run and the secret scan.
12. **Update `PLAN.md` §2** to match §4.4, and mark `PHASE-4A-CHECKLIST.md` §2's rows settled or deferred in
    §5.2 here.
13. **Commit**, in the steps above rather than one lump, excluding `scratch/` and `.env.local`.

---

## 12. Explicitly deferred

Not in this phase, listed so nobody assumes otherwise: Postgres or any persistence; share links;
`next/og` share cards; `POST /api/account/delete`; a job queue; intensity levels; friend-vs-friend comparison;
recurring re-roasts; resolving a category per subscribed channel; revisiting the archetype rules; and the
**tone pass** on the landing copy and the roast voice, which the user approved separately and which is easier to
judge once a real report exists to read.
