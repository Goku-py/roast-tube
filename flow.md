# flow.md — how RoastTube works, start to finish

> Written for both audiences: read the plain-English story first; the technical map follows
> after it. Last updated: 2026-10-19.

---

## Part 1 — The plain-English story

### What RoastTube is

You connect your own YouTube account. The site reads the things you **collected** — videos you
liked, videos in your public "Liked videos" list, your saved playlists, and the channels you
subscribed to — counts them, turns the counts into one score and one label, and writes it up as
a funny roast. Every sentence in the roast must point at a piece of counted evidence; if a
sentence can't cite one, it gets thrown away before you ever see it.

Two honest promises the whole product stands on:

1. **It never claims what it cannot see.** YouTube does not give anyone your viewing history or
   watch time (Google removed that years ago), so RoastTube never says "you binge…" or "you
   watched…". It only reports what you deliberately collected.
2. **The number is computed, not written.** The score and label are calculated first. The
   writing engine receives the finished number and has no power to change it.

### The people and machines involved

- **You (the browser):** the landing page, the scan page, your report card.
- **The RoastTube server:** does all the real work. It reads your library, counts it, computes
  the score, and writes the roast. Your browser never touches Google or the AI directly.
- **Google's YouTube API:** where the library data comes from. RoastTube asks for *read-only*
  access and nothing more.
- **Google sign-in:** proves who you are and hands RoastTube that read-only permission.
- **The writing engine (Google Gemini):** turns the computed evidence into prose. It is
  cattle-prodded constantly: lines that invent facts, name a number that wasn't computed, speak
  like a doctor, or claim things about viewing are deleted. If writing fails entirely, a fixed
  template writes the roast from the same numbers — you still get a report.
- **The share store (in server memory):** keeps shared report cards for 24 hours so a link you
  send to a friend opens the same card.

### The journey, step by step

1. **You land on the homepage.** No account, no reading of anything. The page explains what
   gets counted (six signals: category mix, title vocabulary, durations, short-form share,
   subscription velocity, recency), shows the score bands (0–33 Mild / 34–66 Notable /
   67–100 Severe), and answers sceptical questions in a FAQ.
2. **You click "Roast my YouTube".** The browser opens **the scan page (`/scan`)** — its own
   page, not a section of the landing page. If you're not connected yet, the scan page shows
   a "Connect with Google to scan" button instead of a scan button; nothing is read at this
   point. If you arrive already connected, the scan starts itself.
3. **Google sign-in.** Google shows you a permission screen: your name/email/profile plus
   *read-only* YouTube access. A temporary handshake (called PKCE — think "a one-time secret
   that never leaves the browser half") plus a random state value protect the exchange from
   tampering. RoastTube only accepts the sign-in if Google granted exactly the permissions it
   asked for, nothing more.
4. **Back to RoastTube.** The server swaps the access code for tokens, fetches your name and
   profile picture (best effort), and locks everything into an encrypted session cookie on your
   browser. The tokens never appear in your browser, logs, or error messages. If anything in
   this step fails, you're returned to the homepage with a plain-English banner saying what
   happened — and *no* session is created.
5. **You press "Scan my YouTube".** The browser sends one request to the server. The server:
   - unlocks your session cookie and checks the Google tokens still work (refreshing them, or
     telling you to reconnect if Google revoked them);
   - reads your library from the YouTube API — channel, subscriptions, liked videos (via the
     likes playlist), saved playlists, and the human names for categories — paging through
     capped amounts (3 pages each way, 50 items per request) so the scan always terminates;
   - sanitises the data: drops junk rows, counts duplicates and impossible dates instead of
     crashing, keeps "hidden counts" as unknown rather than pretending they're zero.
6. **The analysis.** Six signals are computed: how lopsided your categories are, the words your
   titles repeat, the durations you kept, how much is under-a-minute short-form, how fast you
   picked up subscriptions in bursts, and how stale your library is. These reduce to a score
   0–100 and one of nine archetype labels ("tutorial hoarder", "meme curator", …, or an honest
   "insufficient data" when the library is too thin). Below ~10 items you get the honest
   "not much to go on" report instead of a verdict. Every claim is re-checked: red flags are
   only raised when enough items back them.
7. **The write-up.** The evidence, score and archetype are handed to the writing engine with a
   strict contract. Its output is re-validated line by line: evidence ids must exist, no
   invented numbers, no "you watched/saw" claims, no clinical language. Bad lines are cut and
   replaced from the deterministic template. The dashboard's masthead tells you which engine
   wrote it and how many lines were cut.
8. **A share entry is made.** The finished report card (score, headline, archetype — not your
   raw library) is stored server-side for 24 hours and gets a deterministic link id. The Share
   button opens a translucent overlay: a live preview of the exact card artwork, with **Download**
   (the 640x840 PNG) and **Copy link** underneath. The preview is not a mock — it is the same
   `ShareCard` component the PNG route renders.
9. **Sharing.** Anyone opening your link sees only the card (name, photo, headline, archetype,
   score) — not the full report — plus a button to go get roasted themselves.
10. **Disconnecting.** "Disconnect" ends the session, revokes the Google grant, and clears the
    cookies. Done.

If Google ever gets cut off mid-life (token revoked), the scan tells you to reconnect instead
of pretending; if the whole library read fails, the scan says so — it never renders an empty
report as if it were yours.

---

## Part 2 — The technical map

### 2.1 Routes

| Route | Method | Purpose | Unauthenticated? | Main failure states |
|-------|--------|---------|------------------|---------------------|
| `/` | GET | Landing page (informational: hero, previews, FAQ, newsletter stub at `#updates`). The scan has its own page | `?auth=` notice banners after a failed callback |
| `/scan` | GET | The scan page: connect-or-scan state, live report once run; auto-starts for an already-connected visitor | `?auth=` notice banners; signed-out scan POST redirects back here with `auth=required` | — |
| `/api/auth/google` | GET | Start OAuth: PKCE verifier + state cookies → Google authorize URL (offline + consent) | yes | `503 auth-not-configured` |
| `/api/auth/google/callback` | GET | Exchange code; clear both transient cookies on **every** path; fetch userinfo for name/picture (best effort); seal session cookie | yes | redirect to `/?auth=denied\|reconnect-required\|temporarily-unavailable`; never sets a session on failure |
| `/api/auth/signout` | POST only (GET → 405) | End session: `endSession`, revoke Google grant (best effort), `303` home | — | never blocks sign-out on revoke failures |
| `/api/analyze/library` | POST | The scan. `?timeZone=` (browser's zone) or UTC fallback. Session → fresh tokens → `collectActivity` → `analyze` → `generateRoast` → `buildReportPayload` → share entry (keyed by payload digest — same report keeps the same link). 24h in-process report cache. `no-store`. Returns `{ payload, shareId, shareUrl }` where `shareUrl` is an absolute origin-qualified link built from `authOrigin()` (`BASE_URL`), never request headers. | `307` → `/?auth=required` (treated as "reconnect" by the client via `redirect: 'manual'`) | `503` unconfigured / `502` when every source unavailable / `503` transient token trouble |
| `/api/share` | POST | Creates a share entry from a validated payload. Session identity only (`readSession`, expiry-checked; name/picture never accepted from the body). Body: strict Zod `ReportPayload` (extra fields rejected), 64 KB cap → `413`; store keeps a **card projection only** (score, headline, archetype). Alternative to the scan's auto-created share; used when a caller already holds a finished report. | `503` unconfigured | `401` no valid session / `400` malformed body, missing payload, schema failure / `413` body > 64 KB |
| `/share/[shareId]` | GET | Public card page from the share store; unknown/expired → `notFound()` | yes | — |
| `/api/og/share` | GET | `?shareId=` → 640×840 PNG via `next/og` + `ShareCard` | yes | `400` missing id / `404` unknown-expired |
| `/report/live` | GET | Server-rendered full report (deep link). No share entry, no ShareModal. | Notice card "connect" | Notice cards for unconfigured / reconnect / unavailable all-sources |

### 2.2 Data pipeline (server, in order)

```
session cookie
  → ensureFreshSession()            refresh or reconnect-required / unavailable
  → collectActivity()               channel → subs + likes + playlists + categories (Promise.all)
  → RawActivity                     adapter warnings merged (duplicates, like-before-publish,
                                    missing metadata hidden-count nulls)
  → analyze()                       sanitizeActivity → resolveTimeZone → 6 signals →
                                    score → archetype → evidence → red flags → confidence
  → generateRoast()                 Gemini (pinned model) ↔ template fallback, 2 attempts,
                                    line-level validation & repair
  → buildReportPayload()            strict projection — the ONLY shape the browser sees;
                                    raw titles redacted, flag detail stripped
  → createShare()                   in-memory store, 24h TTL, cap 200, random UUID
  → { payload, shareId }            200, no-store
```

- **Report cache:** keyed by sha256 of the refresh/access token + time zone; 24h, max 50
  entries, in-process only. A cached hit still re-creates the share entry (it exists so a link
  to the running share card works; see plan.md finding 3 about link durability).
- **Share store:** in-process `Map`, 24h TTL, evicts oldest beyond 200. Gone on restart and
  invisible to any second process — a known, commented shortcut.
- **Client (`components/live-roast.tsx`, one of only three `'use client'` files):** state
  machine `idle → scanning → ready | reconnect | error`. `redirect: 'manual'` so a signed-out
  307 is recognised as "reconnect" rather than parsing HTML as a report. Errors render the
  server's own message text (never raw provider strings — routes author their own copy).

### 2.3 Auth internals

- Scopes: `openid email profile youtube.readonly` — `grantedScopeIsWithin` is a superset check
  with canonical matching: extra previously granted scopes (from `include_granted_scopes`) are
  fine, Google's token response reports the shorthand `email`/`profile` names canonically as
  full `userinfo.*` URLs (so matching aliases both forms), and a grant **missing** a requested
  scope is turned away as `scope-rejected` / `requested-scope-missing`, no session created,
  with an honest banner on the landing page.
- PKCE S256 (32-byte verifier), random state, both in httpOnly cookies with 10-minute TTL,
  constant-time comparison, cleared on every callback path.
- Session cookie `rt_session`: AES-256-GCM, HKDF-derived key from `AUTH_SECRET`, payload =
  access/refresh token, expiry, scope, name, picture. `maxAge` 30 days. Tampered cookie = signed
  out (never an error). Concurrent refreshes are guarded (`sealIfNewer`). Refresh 60s skew.
- `BASE_URL` (never request headers) is trusted for origin — defeats host-header spoofing.
- API keys/secrets live only in env (`GOOGLE_OAUTH_*`, `AUTH_SECRET`, `GEMINI_API_KEY`).
  Unconfigured deployments say so plainly instead of failing mid-flow.

### 2.4 Honesty contract (enforced in code, not just copy)

- Consumptive verbs ("watched", "binged", "addicted", clinical terms, protected-attribute
  words) are banned in both AI and template output.
- Model lines must cite existing evidence ids; invented 3+-digit numbers and percentages are
  rejected unless backed by generated evidence.
- Score and archetype are always copied from the analysis result — the writing layer cannot
  express its own.
- Confidence ladder by item count: <10 low (archetype withheld, no red flags), <40 medium, ≥40 high.
- YouTube Data API "hidden counts" stay `null` (unknown), never coerced to `0`.

### 2.5 What is *never* read or stored

- No viewing history or watch time (YouTube doesn't expose it — the copy says so everywhere).
- No video contents are fetched beyond the liked-video hydration; playlists count items, don't
  enumerate contents. `search.list` is banned by policy.
- No database. Sessions are cookies; reports and shares live in process memory.
- Tokens never reach the browser, logs, or error messages (failure reasons are status + Google
  reason codes only).

---

## Part 3 — Known gaps in the current flow (updated 2026-10-19)

The four gaps found in the first audit are **fixed**: no dead `/scan` links; `/api/share` was
rebuilt behind a strict Zod `ReportPayloadSchema` (401 without a valid session, 413 over-size,
card-only storage so the public page never sees roast lines); share links are absolute URLs;
the share store keys entries by payload digest so the same report keeps its link within the
cache window (24h) instead of rotating on every scan.

Remaining known limits of the flow:

1. A share link still lives at most 24h **and** dies if the server restarts (in-memory store,
   a commented `shortcut:`). The copy should keep saying links are roundabout-ephemeral.
2. A rescanned *changed* library mints a new link (the old one stays alive until TTL) — by
   design: same report → same link, new report → new link.
3. The OG PNG renders in the default sans (real `next/og` font loading is a P2 task).
