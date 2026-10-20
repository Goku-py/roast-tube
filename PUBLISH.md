# Publish plan — RoastTube

Decisions taken on 20 Oct 2026:

| Question | Answer |
|---|---|
| Host | Vercel |
| Domain | `https://roast-tube-vert.vercel.app` (live on Vercel; a custom domain is still needed for Google verification) |
| Upstash region | Mumbai (`ap-south-1`) |
| Upstash credentials | kept in `.env.local` for a local smoke test, then Vercel |
| Google OAuth | **Go to production** (restricted-scope verification + CASA) |
| Consent-screen name | RoastTube |
| Privacy contact | `PRIVACY_CONTACT_EMAIL=propratik087@gmail.com` until an inbox on your own domain exists |
| Privacy facts | read-only YouTube, 24h share card, session cookie only |
| Legal pages | `/privacy` only |
| Code work | all publish blockers implemented now |
| Share lifetime | 24 hours |
| Share indexing | `noindex` |
| Newsletter | stays an honest stub |
| Analytics | none — Vercel Web Analytics is not available on this plan; no script is shipped |
| Rate limit | 6 scans / 10 min / account, via Upstash |
| AI roast | Gemini enabled in production, template fallback |

## 0. Current state (20 Oct 2026)

- **Live:** <https://roast-tube-vert.vercel.app> — `/`, `/scan`, `/privacy`, `/robots.txt`, `/sitemap.xml` all respond; unknown paths 404.
- **Environment:** `BASE_URL`, `GOOGLE_OAUTH_REDIRECT_URI` and `PRIVACY_CONTACT_EMAIL` are set in Vercel; canonical, `og:url`, `robots.txt` and the sitemap render `https://roast-tube-vert.vercel.app`, and sign-in returns to the deployment. The Upstash pair is configured too — confirm with the private-window share test.
- **Search Console:** the `google-site-verification` token is in `app/layout.tsx`, so the URL-prefix property for `https://roast-tube-vert.vercel.app/` can be verified and `sitemap.xml` submitted.
- **Analytics:** not available on this plan. The Vercel script and the privacy mention were removed; no analytics data is collected.
- **Google verification is still blocked on this host.** `roast-tube-vert.vercel.app` cannot be verified as an authorized domain, so brand verification cannot pass. Options: stay in **Testing** (≤100 users, works today), or buy a domain you own, point it at this Vercel project, then follow sections 4–5 below.
- **Branding logo:** `docs/oauth-logo.png` — 120×120 PNG of the flame mark, ready to upload to Google Cloud.

## 1. Already done in the code

- `metadataBase`, title template, canonical, OpenGraph/Twitter tags (`app/layout.tsx`, `app/site.ts`)
- `app/robots.ts` (disallows `/api/`, `/share/`, `/report/`) and `app/sitemap.ts`
- `/privacy` with the three agreed facts, contact and hosting/Gemini disclosure
- `/share/[id]` `generateMetadata`: OG image from the real PNG route, `noindex`
- `/report/live` `noindex`, `/scan` canonical + description
- styled `app/not-found.tsx`
- site-wide 1200×630 `app/opengraph-image.tsx` (the landing page's social preview)
- Upstash share store + 6/10-minute scan limit (fails open if Redis is down)
- README, `.env.example`, stale comments corrected
- 527 unit tests, typecheck, build and 16 e2e passing locally

## 2. What only you can provide

1. **A domain you own** (optional for launch, required for Google verification). The site is live on
   `roast-tube-vert.vercel.app`, and that host cannot be verified in Search Console. Testing mode works
   there; production verification needs a real domain pointed at the Vercel project.
2. **Upstash REST URL + token** — done; set in Vercel.
3. **Google Cloud project access** — owner or editor on the project that holds the OAuth client.
4. **GitHub repo** — done; pushed to `Goku-py/roast-tube`.
5. **A monitored support inbox** — Google shows it to users; use `propratik087@gmail.com` (or a real inbox on a domain you own) as `PRIVACY_CONTACT_EMAIL`.
6. **A logo** — done: `docs/oauth-logo.png` (120×120, under 1 MB).

## 3. Upstash — 15 minutes

1. console.upstash.com → **Create Database**.
2. Name `roasttube`, region **ap-south-1 (Mumbai)**, TLS on, eviction **off** (share keys carry their
   own TTL; eviction would drop live links early).
3. Open the database → **REST API** → copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
4. Put both in `.env.local`, plus a real `BASE_URL=http://localhost:3000` is unnecessary locally.
5. Local smoke test (I can run this once the values are saved):
   - `npm run dev`, sign in, run a scan, copy the share link;
   - stop and restart the dev server;
   - open the link again. It must still render — that proves the Redis path, not the Map fallback.
6. Optional sanity check in the Upstash console: keys named `roasttube:share:*` and
   `roasttube:rate:*`, the share keys with a ~86 400 s TTL.

Free tier is 10 000 commands/day. A scan costs a handful of commands, a share page one `GET`; a
personal site will not approach it.

## 4. Git + Vercel — 30 minutes

1. Confirm `.env.local` is untracked (`git status`) and no secret was ever committed.
2. Push the repo to GitHub.
3. Vercel → **Add New → Project** → import the repo. Framework: Next.js; Node 22; root directory `/`.
4. Add environment variables (Production and Preview):

| Key | Value |
|---|---|
| `BASE_URL` | `https://roast-tube-vert.vercel.app` (no trailing slash, with the scheme) |
| `GOOGLE_OAUTH_CLIENT_ID` | existing client id |
| `GOOGLE_OAUTH_CLIENT_SECRET` | existing secret |
| `GOOGLE_OAUTH_REDIRECT_URI` | `https://roast-tube-vert.vercel.app/api/auth/google/callback` |
| `AUTH_SECRET` | 32+ random characters (new value for production is fine) |
| `UPSTASH_REDIS_REST_URL` | from Upstash |
| `UPSTASH_REDIS_REST_TOKEN` | from Upstash |
| `PRIVACY_CONTACT_EMAIL` | `propratik087@gmail.com` (empty counts as unset) |
| `GEMINI_API_KEY` | production key |
| `GEMINI_MODEL` | optional pinned model id |

5. Function region: **Mumbai (`bom1`)** so functions sit next to Redis. Set it in
   Project → Settings → Functions (default is US East).
6. Deploy once on the `*.vercel.app` URL to confirm the build, then add the custom domain:
   - Vercel → Settings → Domains → add apex + `www`, follow the DNS records it prints;
   - HTTPS is issued automatically;
   - re-deploy after the domain is attached so `BASE_URL`-dependent output (sitemap, canonical,
     share links) is built with the final origin.
7. Google's redirect URI requires the final domain, so do the domain before Phase 5.

## 5. Google — from Testing to production

The important part: **Publish app** is one click, but `youtube.readonly` is a **restricted scope**.
Publishing does not make that scope public by itself. Until verification is approved, users see
Google's unverified-app warning and the app stays subject to the unverified cap. Plan for the
verification to be the slow part and keep the current test users working meanwhile.

### 5.1 OAuth client

Google Cloud → APIs & Services → Credentials → the OAuth 2.0 client:

- Authorized redirect URIs:
  - `https://roast-tube-vert.vercel.app/api/auth/google/callback`
  - `http://localhost:3000/api/auth/google/callback` (keep local development working)
- Authorized JavaScript origins: not needed — this is a server-side flow.

### 5.2 Branding (Google Auth Platform → Branding)

- App name: **RoastTube** (must match the homepage and the demo video)
- Support email: the monitored inbox
- App logo: square PNG
- Homepage: `https://roast-tube-vert.vercel.app`
- Privacy policy: `https://roast-tube-vert.vercel.app/privacy` (must be reachable without signing in)
- Authorized domain: the registrable domain (e.g. `roasttube.com`), verified in Search Console
- Developer contact: your address

### 5.3 Data access

Scopes to declare:

| Scope | Why |
|---|---|
| `openid` | Sign-in identity |
| `.../userinfo.email` | Account identity for the session |
| `.../userinfo.profile` | Name and avatar for the share card |
| `.../auth/youtube.readonly` | Read liked videos, playlists, subscriptions |

Justification you can adapt:

> RoastTube generates a humorous, evidence-backed report from the signed-in user's own YouTube
> library. Read-only access to YouTube is required to count their liked videos, saved playlists and
> subscriptions and to name the channels behind them. The data is used only to compute and display
> that report to the same user; no YouTube data is stored in a database, sold, or shared, and share
> cards contain only a score, a headline, an archetype label, a display name and an avatar URL for
> 24 hours. The app cannot modify the account.

### 5.4 Domain verification

Search Console → add a **Domain** property → DNS TXT record at the registrar. Google's brand review
checks that the authorized domain is yours. Keep the TXT record in place.

### 5.5 Demo video (unlisted YouTube, 2–4 minutes)

Show, in one take, with the real production URL visible:

1. Open `https://roast-tube-vert.vercel.app` and briefly state what the app does.
2. Click **Connect with Google**; show the consent screen with the app name, logo and the YouTube
   read-only scope; grant it.
3. Run the scan; show the report and the evidence panel.
4. Open the share dialog, download the card and copy the link; open the link in a private window.
5. Sign out and show `https://roast-tube-vert.vercel.app/privacy`.
6. Revoke access at `myaccount.google.com/permissions` and show the app asking to reconnect.

Do not cut around the consent screen — reviewers look for it. No music or overlays needed.

### 5.6 Publish and submit

1. Auth Platform → **Audience** → **Publish app**. Status becomes “In production”.
2. Auth Platform → **Verification** (or Data access) → submit for verification with the video link
   and the scope justification.
3. Answer brand-review email promptly. Common rejections: privacy page unreachable or not matching
   the declared scopes; app name differs from the homepage; demo missing the consent screen; domain
   not verified; homepage behind a login.
4. For restricted scopes, Google then requires a **security assessment (CASA)** by an empanelled
   third-party lab. It is paid, annual, and its scope depends on the app's data flows. Budget and
   schedule it deliberately — this is the gate between “works for test users” and “works for
   anyone”.

### 5.7 Until approval

Keep up to 100 test users in **Audience → Test users**; the app's 7-day refresh-token reconnect
banner already handles the Testing-mode token lifetime. Nothing about the code changes when
approval lands.

## 6. Search Console + SEO — launch day

1. Search Console: verify the URL-prefix property (token already in the page), then submit `https://roast-tube-vert.vercel.app/sitemap.xml`.
2. Confirm `https://roast-tube-vert.vercel.app/robots.txt` lists the sitemap and blocks `/share/`, `/report/`, `/api/`.
3. Request indexing for `/` and `/scan`.
4. Unfurl the landing page and a fresh share link in the Facebook Sharing Debugger, opengraph.xyz and the X card validator. Remember share links expire in 24 h, so test with a just-created one.
5. Check the canonical and OG tags in the page source — `BASE_URL` must be the final domain.

## 7. Launch QA checklist

- [ ] Sign-in round-trip on the production domain; cookie is `Secure`, `HttpOnly`, `SameSite=Lax`.
- [ ] Scan completes; report matches the data; evidence panel opens.
- [ ] Share PNG downloads; preview matches the PNG; Copy link copies `https://roast-tube-vert.vercel.app/share/...`.
- [ ] Share link opens in a private window; after 24 h it 404s with the styled page.
- [ ] Seven rapid scans: the 7th gets the “slow down” message, not a provider error.
- [ ] `/privacy`, `/robots.txt`, `/sitemap.xml`, a random URL (404) all render.
- [ ] Mobile viewport: landing, scan, report, share dialog.
- [ ] Gemini failure: temporarily unset the key in a preview deployment; report falls back to the
  template and says so.
- [ ] Upstash down: scans still work, share links 404 (expected, documented behaviour).

## 8. Operations

| Concern | Behaviour |
|---|---|
| Upstash outage | Share writes/reads fail soft: scan succeeds, link may 404. Rate limiter fails open. |
| Gemini outage | Deterministic template roast; report never fails. |
| Secret rotation | `AUTH_SECRET` signs everyone out; OAuth secret rotation needs a Vercel redeploy. |
| Rollback | Vercel → Deployments → Promote a previous build. Redis keys expire on their own. |
| Quotas to watch | YouTube Data API quota, Gemini spend, Upstash command count. |
| Retention | Share keys 24 h; session cookie until expiry/sign-out; no database of users. |

Costs: Vercel Hobby (free for a personal, non-commercial site), Upstash free tier, domain renewal,
Gemini usage, and the annual CASA assessment if production verification is completed. The assessment
is the only potentially significant cost and is quoted by the labs, not by Google.

## 9. Sequence and realistic timing

| When | What |
|---|---|
| Today | Upstash database + `.env.local`; verify with the private-window share test |
| Done | GitHub push, Vercel import, first deploy on `*.vercel.app` |
| Done | `BASE_URL`, OAuth redirect URI and privacy contact in Vercel |
| Day 1 | Verify Search Console, submit sitemap, run the launch QA checklist |
| Immediately after | Start Google brand verification + submit the demo video |
| Weeks–months | Restricted-scope review and CASA; test users keep working throughout |
| After approval | Remove the test-user cap concern; the app is public |

## 10. Still open

- **Domain name** — required before production Google verification can start.
- **Support inbox** — must be monitored.
- **CASA budget** — production verification cannot complete without it; if that is not acceptable,
  the fallback is to stay in Testing with test users, and nothing in the code changes.
