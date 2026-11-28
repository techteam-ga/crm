# Vercel STAGING / UAT deployment — readiness audit and runbook

Date: 2026-10-06 · Status: **audited, NOT deployed.** This is a STAGING / UAT deployment, **not production go-live**. Pending decisions live in `PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md`.

## 1. Architecture (staging only)

```
Browser ──HTTPS──> Vercel (Next.js 16 app, Node.js runtime, region sin1 recommended)
                     │  server-side only: anon key + user session cookie, service-role key (Auth admin, audit, receipt / KYC storage)
                     ▼
               Supabase DEV project (region ap-southeast-1) — Postgres + RLS, Auth, Storage (private buckets)
```

**VERCEL STAGING → SUPABASE DEV.** This is NOT the production architecture: production needs its own Supabase project (with backups), its own Vercel project / environment and a client domain. Consequences of sharing DEV:
- staging, local development and the permanent ZZ-TEST regression fixtures share ONE database; every UAT action writes to DEV;
- anything created during UAT (users, customers, payments, receipts, associates) is permanent DEV data under the append-only rules;
- the gateway flag, settings and roles seen on staging are the DEV values.

## 2. Compatibility audit (read-only, no code changed)

| Check | Result |
|---|---|
| Framework | Next.js 16.3.8, React 19.2.8, `next build` (no custom server, no `output: standalone` needed); Node engine `>=20.19` (Vercel's current Node versions satisfy it) |
| Build | local production build clean; `next build` reads secrets lazily (`src/lib/env.ts`, `src/server/env.ts`), so the build does not need server secrets; `NEXT_PUBLIC_*` must be present at build time (they are inlined) |
| Runtime | all routes and `src/proxy.ts` run on the **Node.js runtime** (Next 16 proxy default; no `runtime = "edge"` anywhere). `node:net` and the Supabase service client are fine there |
| Local filesystem | none at runtime: receipts PDFs (pdf-lib, pure JavaScript, standard fonts) and KYC files go to **Supabase Storage** (private buckets `receipts` 2 MB PDF-only, `kyc-documents` 5 MB PDF / JPEG / PNG; both exist on DEV, both private) and are read through 60-second signed URLs |
| Shell / long-running process / native modules | none (`pdf-lib`, `@supabase/*`, `zod` are pure JS; no `child_process`, no cron, no worker) |
| Hard-coded origins | none in app code. CSRF check compares the `Origin` host with the request `Host`, so any Vercel URL works; `NEXT_PUBLIC_APP_URL` is validated but not used |
| Secrets in client | scan of the built browser bundle: service-role key 0, session secret 0, bootstrap password 0 occurrences; server modules import `server-only` |
| Secrets in repo | 0 occurrences of any real secret value in `src`, `docs`, `tests`, `scripts`, `supabase`, `public` or config; `.env*` is git-ignored |
| Database safety | `npm run build` = `next build` only; no `postinstall` / `prebuild` hooks; the Supabase CLI is not a dependency. **A Vercel build or deployment cannot run migrations, seeds or resets.** Migrations stay an explicit reviewed `supabase db push` |
| Error exposure | API errors are mapped to `{ error: { code, message } }`; unknown errors return a generic 500 (`INTERNAL`); production builds show no stack traces |
| Dev-only routes | `/dev-preview/*`, `/design-system` and `/api/v1/pg/dev/fake` are refused when `NODE_ENV=production`. **Vercel runs every deployment (Preview and Production) with `NODE_ENV=production`, so they are unavailable on Vercel without any code change.** Verified after deployment by the smoke test |
| Fake gateway | `PAYMENT_GATEWAY_ADAPTER=fake` is ignored when `NODE_ENV=production`; with no adapter every online-payment route answers "not configured" and the public webhook returns 503 before touching the database |
| Auth | password login only, entirely server-side (internal e-mail mapping; accounts created pre-confirmed). No magic link, OAuth, e-mail confirmation or password-reset e-mail ⇒ **no Supabase Auth Site URL / Redirect URL is used** |
| Cookies | Supabase session cookies forced `httpOnly`, `sameSite=lax`, `secure` in production; signed inactivity cookie same flags |
| Security headers | production: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`. **No CSP** (production hardening) |

### Deployment blockers
**None in code, configuration or database.** Two prerequisites need YOUR action (not possible from this environment):
1. **The project folder is not a git repository** and the Vercel CLI is not installed / logged in. Deploy either by (a) creating a private Git repository (GitHub / GitLab / Bitbucket), pushing, and importing it in Vercel — recommended; or (b) installing the Vercel CLI and logging in with your account.
2. Entering the environment variables in the Vercel dashboard (names in §3; never paste values into chat).

### Staging-only warnings (documented limitations, not blockers)
- **Shared DEV database** (see §1).
- **Login limiter is per-process** (`InMemoryRateLimiter`): on Vercel each function instance has its own counter, reset on cold start. The database-backed **account lockout** (failed-login counter and lock, from `settings`) still applies across instances and is the effective per-account brute-force control. A shared login limiter remains a **production** requirement.
- **Client IP for audit rows and the login limiter is the LEFTMOST `X-Forwarded-For` entry** (`src/server/auth/request-meta.ts`). Whether Vercel replaces or appends to a client-supplied `X-Forwarded-For` must be **verified on the deployment** (§8 test S-12) — not assumed. If client-supplied values survive, audit IPs and the per-IP login limit are spoofable on staging (production blocker, not a staging blocker).
- **KYC upload size**: the file passes through a Vercel function. Vercel documents a request-body limit of about 4.5 MB for functions, below the app's 5 MB limit, so files between ~4.5 MB and 5 MB will be refused by the platform (HTTP 413) before reaching the app. Verify with S-16; production needs a decision (lower the limit, or direct-to-storage signed uploads — a code change).
- **No CSP**; **`pg_cron` absent** (EMI colours are live-derived; no automatic colour history or Red requests); **PDF prints "INR"** instead of "₹".
- **Vercel Deployment Protection**: Preview deployments (and, depending on the plan's setting, the production URL) can require a Vercel login. Client UAT users have no Vercel account — decide in §5.

## 3. Environment variables (names only — never put values in docs or chat)

| Name | Purpose | Secret | Used by | Staging | Production | Vercel environments | Status |
|---|---|---|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | no (public) | client + server (inlined at build) | **required** (DEV project) | required (PROD project) | Production + Preview | known (from `.env.local`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon / publishable key (RLS-bound) | no (public by design) | client + server (inlined) | **required** (DEV) | required (PROD) | Production + Preview | known |
| `SUPABASE_SERVICE_ROLE_KEY` | Auth admin calls, audit inserts, storage of receipts / KYC | **YES** — mark Sensitive | server only | **required** (DEV) | required (PROD) | Production + Preview | known (do not paste anywhere) |
| `SESSION_SECRET` | HMAC for the signed inactivity cookie, ≥ 32 chars | **YES** — Sensitive | server only (proxy + routes) | **required** — generate a NEW random value for Vercel (e.g. `openssl rand -base64 48`), do not reuse local | required (own value) | Production + Preview | to generate |
| `NEXT_PUBLIC_APP_URL` | validated, not used by any code path | no | — | omit | omit (or set when a feature uses it) | — | intentionally omitted |
| `LOGIN_RATE_LIMIT_MAX` / `LOGIN_RATE_LIMIT_WINDOW_SECONDS` | per-process login throttle (defaults 30 / 60 s) | no | server | optional — omit (defaults) | replace with a shared limiter | — | intentionally omitted |
| `PAYMENT_GATEWAY_ADAPTER` | gateway adapter selection (`fake` is refused in production) | no | server | **omit** (gateway stays "not configured") | set only with the real adapter (3E-E) | — | intentionally omitted |
| `GATEWAY_WEBHOOK_MAX_BYTES`, `GATEWAY_WEBHOOK_RATE_LIMIT`, `GATEWAY_WEBHOOK_GLOBAL_RATE_LIMIT`, `GATEWAY_CALLBACK_RATE_LIMIT`, `GATEWAY_CALLBACK_GLOBAL_RATE_LIMIT`, `GATEWAY_RATE_LIMIT_WINDOW_SECONDS` | operational limits (safe defaults) | no | server | omit (defaults) | review with 3E-E | — | intentionally omitted |
| `GATEWAY_TRUSTED_PROXY_HOPS` | webhook limiter identity (default 1) | no | server | omit (webhook is disabled: 503) | **set only after verification** on Vercel | — | unverified (production blocker) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | reserved for 3E-E (nothing reads them today) | YES (secret / webhook) | server | **do NOT set** | 3E-E, per CD-15 | — | intentionally omitted |
| `BOOTSTRAP_SUPER_ADMIN_USER_ID`, `BOOTSTRAP_SUPER_ADMIN_PASSWORD`, `BOOTSTRAP_SUPER_ADMIN_NAME`, `ALLOW_REMOTE_BOOTSTRAP` | local bootstrap script only | password YES | `scripts/` only | **NEVER set on Vercel** | never | — | intentionally omitted |
| `NEXT_DIST_DIR`, `E2E_MODE` | local Playwright / build dir | no | tests | never | never | — | intentionally omitted |
| `NODE_ENV` | set by Vercel (`production`) | no | everywhere | do not set manually | do not set | automatic | automatic |

**Required immediately (4):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`. Configure them in **Vercel → Project → Settings → Environment Variables**, scoped to Production and Preview of the STAGING project; mark the two secrets **Sensitive**. Copy the two Supabase values from Supabase → Project Settings → API for the DEV project (or your local `.env.local`), never via chat.

## 4. Supabase Auth URL settings

**No change is required.** No auth flow uses the Site URL or Redirect URLs (no magic link, OAuth, sign-up e-mail or reset e-mail; OI-13 keeps password reset Super-Admin-only). Optional hygiene only, NOT done and not needed: setting the Site URL to the staging URL. CSRF same-origin checks use the request's own Host, so no allow-list exists to update. **Re-check this list if forgot-password (OI-13), e-mail or OAuth is ever added.**

## 5. Preview vs Production on Vercel — recommendation

**Recommended: B — a dedicated STAGING Vercel project (e.g. `signature-crm-staging`) whose Vercel "Production" deployment is the stable UAT URL**, with environment variables pointing at the DEV Supabase project and the name / URL clearly saying staging. Reasons:
- a stable URL (`<project>.vercel.app`) for UAT users and later for registering a Razorpay **test** webhook (3E-E); Preview URLs change per deployment;
- "Production" in Vercel is only that project's main environment — it is NOT client production. Client production will be a **separate** Vercel project / environment with its own Supabase project and domain, so staging credentials can never leak into it;
- Preview deployments of the same staging project remain available per branch for internal review, protected by Vercel Authentication.

Decision needed from you: whether the stable UAT URL is **publicly reachable** (app login is the gate; accept the staging limitations in §2) or **protected** (Vercel Deployment Protection — UAT users then need access, e.g. a password-protection or bypass feature depending on your Vercel plan).

## 6. Payment gateway on staging

- DB flag `payments.gateway_enabled = false`, mode `test` (unchanged); `PAYMENT_GATEWAY_ADAPTER` unset; Razorpay variables unset. The online-payments pages show "not configured"; starting a payment is impossible; `/api/v1/pg/webhook` answers 503 `GATEWAY_NOT_CONFIGURED`; the fake driver route is unavailable in production builds.
- **3E-E (real Razorpay test mode) stays SKIPPED.** Later it needs: Razorpay test credentials (CD-14), the public HTTPS webhook URL `https://<staging-host>/api/v1/pg/webhook`, the checkout callback on the same host, the test / live key strategy (CD-15), real signature / header / event compatibility verification, a real Test Connection, and the verified `GATEWAY_TRUSTED_PROXY_HOPS`.

## 7. Before / during / after checklist

**BEFORE VERCEL**
- [ ] Decide: Git repository (recommended) or Vercel CLI; create the private repository
- [ ] Before the first commit: make sure `.env.local` is not tracked; note that the current `.gitignore` pattern `.env*` also ignores `.env.example` (add `!.env.example` if the example file should be committed — repository config, needs your approval); consider ignoring `test-results/` and `playwright-report/`
- [ ] Generate a new `SESSION_SECRET` for staging
- [ ] Decide public vs protected UAT URL (§5)
- [ ] Hosted DEV still at 27 / 27 migrations, gateway disabled / test (read-only check)

**DURING VERCEL**
- [ ] Import the repository (Framework: Next.js · Root: repository root · Install: `npm install` (or `npm ci`) · Build: `npm run build` · Output: default) — no other build command, no migration step
- [ ] Function region: `sin1` (Singapore, next to the DEV database in `ap-southeast-1`)
- [ ] Add the 4 required variables (§3) for Production + Preview; secrets marked Sensitive; nothing else
- [ ] Deploy; note the deployment URL

**AFTER VERCEL** — run the smoke tests (§8); record results in `HOSTED_DEV_VALIDATION_LOG.md`

**BEFORE CLIENT UAT** — see `PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md` §8 (real masters, user list, X-Forwarded-For verified, UAT scope note)

**BEFORE PRODUCTION** — separate production Supabase + Vercel project, domain, all PROD items, UAT sign-off

## 8. Post-deployment smoke tests (staging URL = `$U`)

| # | Test | Expected |
|---|---|---|
| S-1 | `GET $U/login` | 200, Emerald Luxury login page, HTTPS |
| S-2 | Response headers | HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` present |
| S-3 | `GET $U/api/v1/associates` (no cookie) | 401 JSON; `GET $U/associates` → redirect to `/login` |
| S-4 | `GET $U/dev-preview/dashboard`, `$U/design-system` | 404 (or redirect to login, never the fixture page) |
| S-5 | `POST $U/api/v1/pg/webhook` | 503 `GATEWAY_NOT_CONFIGURED` |
| S-6 | Super Admin login (existing account) | dashboard; sidebar shows the shipped menus incl. Associates |
| S-7 | Inactivity timeout and logout | session ends; audit rows `auth.logout` / `auth.session_expired` |
| S-8 | Wrong password once | generic error; audit `auth.login_failed` (do NOT lock the Super Admin — stop after one) |
| S-9 | Associates: directory lists the 61 ZZ-TEST fixtures (pagination), detail shows rank history | as on DEV |
| S-10 | Online Payments / Settings › Payment Gateway | "Disabled" / "Not configured"; Test Connection disabled |
| S-11 | Receipt PDF: open an existing ZZ-TEST receipt and download its PDF | PDF opens via a short-lived signed URL (proves pdf-lib + Storage on Vercel) |
| S-12 | **X-Forwarded-For**: one failed login sent with header `X-Forwarded-For: 203.0.113.7`, then read that audit row's IP (Settings › Audit Log) | if the row shows `203.0.113.7`, Vercel passes client-supplied values ⇒ record "spoofable" (production blocker for the login limiter and audit IPs); if it shows your real IP, record "Vercel-controlled" |
| S-13 | Customers: open a ZZ-TEST customer, list KYC documents | page works (no upload needed for the smoke) |
| S-14 | Plots, bookings, EMI list, cancellations list, expenses list | load without error |
| S-15 | Role accounts (when created for UAT) | per the UAT matrix in `PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md` §7 |
| S-16 | (only with a test customer and a real document type) KYC upload of a < 1 MB PDF, then a ~4.8 MB PDF | small file stored + signed link works; the 4.8 MB file is refused by the platform (413) — confirms the documented limit |

## 9. Rollback

- **APPLICATION:** promote / instant-rollback to the previous Vercel deployment (Vercel → Deployments → previous → Promote / Rollback). Environment-variable changes are rolled back by editing them and redeploying.
- **DATABASE:** **no rollback.** Migration #27 (and every earlier one) stays applied; an application rollback never reverts a migration. Any database fix is a new, reviewed, forward-only migration. Data written during staging / UAT is permanent DEV data (append-only financial history, no hard deletes).
- A deployment never touches the database schema (§2), so rolling the app back is always safe at the schema level: the current schema (27 migrations) is backward compatible with every deployed version that shipped after 4A.

## 10. Later production-domain requirements (not now)

Client domain and DNS (OI-15), TLS on the custom domain, production Supabase project in the chosen region with backups and a monthly restore test (SEC-12), production environment variables (new secrets, never reused from DEV), Razorpay live keys and webhook on the production domain (CD-14 / CD-15), CSP, shared login limiter, verified proxy hop count, monitoring / alerting, and the go-live checklist of the Phase plan §7.
