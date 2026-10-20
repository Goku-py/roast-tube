# RoastTube

![RoastTube landing page: "Your YouTube taste has opinions. Let's hear them."](./docs/landing.png)

A deterministic roast of your own YouTube library. Sign in with read-only access, and the app reads
what you actually liked, saved and subscribed to — then scores it, writes a short roast, and cites
the evidence behind every claim. Nothing is invented; viewing history and time spent are never
claimed, because YouTube does not expose them.

**Live:** https://roast-tube-vert.vercel.app. **Publish plan:** [PUBLISH.md](./PUBLISH.md).

## Stack

- Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4
- Google OAuth 2.0 (PKCE, encrypted httpOnly session cookie) + YouTube Data API, read-only
- Upstash Redis for 24-hour share links and the scan rate limit (REST, no client dependency)
- Google Gemini for roast prose when `GEMINI_API_KEY` is set; a deterministic template otherwise
- Vitest (unit) · Playwright (e2e)

## Local setup

Requires Node 20+.

```bash
npm install
cp .env.example .env.local     # Windows: Copy-Item .env.example .env.local
# fill in the Google credentials + AUTH_SECRET, then:
npm run dev
```

Without Google credentials the site still renders; `/scan` says sign-in is not configured and sends
nothing to Google. Without Upstash credentials share links live in the process's memory — fine for
development, broken in production.

### Environment

| Variable | Required | Purpose |
|---|---|---|
| `BASE_URL` | production | Public origin, e.g. `https://roasttube.example`. Share links and the OAuth fallback use it; unset means `http://localhost:3000`. |
| `GOOGLE_OAUTH_CLIENT_ID` | yes | OAuth client from Google Cloud. |
| `GOOGLE_OAUTH_CLIENT_SECRET` | yes | OAuth client secret. |
| `GOOGLE_OAUTH_REDIRECT_URI` | production | Must match the console exactly, e.g. `https://domain/api/auth/google/callback`. |
| `AUTH_SECRET` | yes | 32+ random characters; seals the session cookie. Rotating it signs everyone out. |
| `UPSTASH_REDIS_REST_URL` | production | Share links + rate limit. |
| `UPSTASH_REDIS_REST_TOKEN` | production | Upstash REST token. |
| `PRIVACY_CONTACT_EMAIL` | recommended | Shown on `/privacy`; falls back to `privacy@<BASE_URL host>`. |
| `GEMINI_API_KEY` | optional | AI-written roast; template fallback when absent. |
| `GEMINI_MODEL` | optional | Pin a model id; the report records which model wrote it. |

All variables are server-only. There is no `NEXT_PUBLIC_` variable and boundary tests fail if one
appears.

## Scripts

```bash
npm run dev        # dev server
npm run typecheck  # tsc --noEmit
npm run test       # Vitest
npm run build      # production build
npm start          # serve the production build
npx playwright test  # e2e; build first, the config runs `next start`
```

## Routes

| Route | What it is |
|---|---|
| `/` | Landing page: what the app does and what it refuses to claim. |
| `/scan` | Connect with Google, run the scan, render the short report inline. |
| `/report/live` | Server-rendered report for the current session (no JavaScript required). |
| `/share/[shareId]` | Public card page for a 24-hour share; `noindex`, OG image included. |
| `/privacy` | What is read, stored and for how long. |
| `/api/analyze/library` | POST: reads the session's library, returns the report + share link. |
| `/api/share` | POST: stores a share card projection. |
| `/api/og/share` | PNG render of a share card (640×840). |
| `/api/auth/*` | Google sign-in, callback and sign-out. |

Share links are capped at 200 and expire after 24 hours. Scans are limited to 6 per account per
10 minutes; a finished report is cached for 24 hours, so repeat visits cost no provider call.

## Tests

- `tests/unit/` — analysis engine, report payload, auth/session, AI boundary, share store (including
  the Upstash REST path against a fake Redis), OG rendering to real PNG bytes.
- `e2e/` — the primary flow against the production build, desktop and mobile, plus an accessibility
  pass.

## Deploy

Vercel is the assumed target; the full sequence — Upstash, env vars, domain, Google OAuth
verification and post-launch checks — lives in [PUBLISH.md](./PUBLISH.md).
