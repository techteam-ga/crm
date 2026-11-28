# CLAUDE.md — SIGNATURE Real Estate CRM

Project guide for Claude Code. Read this first in every session.

## Sources of truth (read before coding)

1. `docs/Signature_SRS_v1.2_Final.pdf` — requirements. Wins on any conflict.
2. `docs/Signature_Phase_Wise_Plan_v1.0.pdf` — implementation order (6 weeks).
3. `docs/IMPLEMENTATION_PLAN.md`, `docs/DATABASE_SCHEMA_PLAN.md`, `docs/WEEK_1_CHECKLIST.md` — derived plans (approved by the user before any code is written).

SRS source tags: BRD / Meeting / Sheet / Client 30-Sep / Mockup = confirmed. **Derived** = recommendation. **Proposed** = technical choice. **Open** = undecided, never assume.

## Current status

**Plan approved. Weeks 1–3 are built. WEEK 3 DEVELOPMENT IS FROZEN (development complete to the current approved scope); WEEK 3 PRODUCTION READINESS IS NOT COMPLETE.** The single authoritative status is `docs/WEEK_3_CLOSURE_REGISTER.md` (requirement status, migration register, carry-forward register A–F, Week 4 soft dependencies). Read it and `docs/WEEK_1_EXIT_REPORT.md` first. Work proceeds one approved step at a time (IMPLEMENTATION_PLAN §10).

- **Pending decisions / go-live checklist (AUTHORITATIVE):** `docs/PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md` (Q-W4-01…47, CD-1…23, 3D defaults, infra hardening, UAT matrix). **Deployment:** Vercel STAGING / UAT prepared, NOT deployed (`docs/VERCEL_STAGING_DEPLOYMENT.md`): Vercel staging → Supabase DEV (not production architecture); no code or migration change was needed.
- **Hosted DEV:** 26 migrations; the Week 3 histories were aligned with no local-only migration at the Week 3 closure and the hosted data-integrity audit passed (2026-10-06). **Hosted and local now have 27 (aligned): `20270124100000_associates_foundation` (4A) is pushed and HOSTED DEV VERIFIED (2026-10-06).** Gateway disabled, mode `test`. **`pg_cron` is NOT installed / active.** EMI-005 has NO migration.
- **Built and hosted-verified:** Week 1 access core · M5 projects + plots · M6 customers + KYC · M7 bookings & reservations · 3A payments & ledger · 3B receipts · 3C EMI (explicit schedule only) · 3D cancellation & refund (3D-A..D) · 3E-A..D online payments with the FAKE gateway + Settings > Payment Gateway (PGW-006 foundation) + webhook / callback hardening · 3F-A1 project expenses (Add / List / View only) · 3F-B EMI amounts. **EMI-005** (plot-level EMI indicator on Plot Detail and layout tiles) is LOCAL COMPLETE, no migration. `REAL SUPABASE VALIDATED: NO` — the mandatory pre-staging gate in `docs/REAL_SUPABASE_VALIDATION.md` is still open.
- **Standing behaviour (do not regress):** Cancellation workflow is Super Admin only (Reserved + Booked); a Red EMI approval only authorises; created / pending / needs_review gateway transactions block Cancel & Release; refund parts are recorded by Super Admin or Accounts and each is a ledger Debit. A late / ambiguous gateway success goes to `needs_review` with no automatic financial posting (CD-23). Plot status changes only via `plot_status_transitions`. KYC files live only in the private `kyc-documents` bucket behind 60 s server-issued signed links. EMI colours are derived live (Green / Orange / Yellow / Red; CD-8 NULL shows "Needs a rule"); cancelled bookings are excluded from EMI health.
- **3E-E (real Razorpay test mode): SKIPPED FOR NOW / EXTERNAL PREREQUISITES PENDING** (not cancelled; must be revisited). Needs Razorpay test credentials, a public HTTPS staging / webhook URL, CD-14, CD-15, CD-22, trusted-proxy hop configuration and real signature / header / event compatibility verification. No Razorpay call has ever been made. Do not implement it until those exist.
- **`pg_cron` NOT ACTIVE** (activation needs separate explicit approval): the automatic EMI daily check is off, so colour history and automatic Red-request creation do not run. Does not block Week 4 development; blocks EMI-automation UAT and go-live.
- **Actual-account UAT is OPEN** for Accounts, Management, Sales Admin, Property Advisor, Investor and Customer. Super Admin and anonymous are live-proven. Local tests and hosted claim simulations are NOT actual-account UAT.
- **Client-blocked (never assume):** CD-1, CD-2 (price / outstanding), CD-4, CD-5 (placeholder receipt format), CD-6 (schedule generator), CD-8, CD-9 (penalty), CD-11, CD-16a–d (expense heads / edit / void / grants), CD-17 (gateway refund), CD-18, CD-19, CD-20 and the others in `docs/CLIENT_DECISIONS_REQUIRED.md` section B5. CD-12 and CD-13 are resolved. Not built, by design: outstanding balance, ledger balance, penalty, schedule generator, payment reversal, booking completion, expense edit / void.
- **Production hardening open (none blocks Week 4):** real Razorpay compatibility, trusted-proxy hop count, login limiter still in-process, CSP, optional limiter key salt, helper-function ACLs, PDF prints "INR" (no ₹ glyph).
- **Deferred to Week 5 (do not pull into Week 4):** customer Pay Now, notifications, gateway refund, investor payments, reports, dashboards / widgets.
- **Week 4 / 4A (Associate Foundation: profile, placeholder Associate Code, initial rank + append-only rank history, optional advisor-login link, P22 directory) is HOSTED DEV VERIFIED** (`docs/WEEK_4A_ASSOCIATES.md`; migration `20270124100000_associates_foundation`; 27 migrations aligned; true concurrency proven on hosted for code allocation and login linking; permanent ZZ-TEST associate fixtures DEV-ASC-000001…000061 and two INACTIVE DEV advisor logins `zz.test.adv1` / `zz.test.adv2`). Actual-account UAT for non-Super-Admin roles is still OPEN; Week 4 is NOT complete. Associate = business profile; Property Advisor = login role; ranks never grant permissions; no hierarchy yet (`self_downline` = self only). **4B onward (hierarchy, sponsor code, join, commission, payouts, promotion, sales tracking) is NOT started.** No hard Week 3 dependency blocks it. Soft questions to settle in the Week 4 plan, not silently: commission base (CD-2), commission trigger, sales-count definition (CD-18), Advisor "own" scope (CD-21), and re-verifying CAN-003 once commission exists. The Week 4 plan is approved; the next milestone (4B) needs the user's go-ahead and its client answers (OI-8 etc.).

- **Finance BRD alignment Phase 2-3 is BUILT LOCALLY with PLACEHOLDER values** (owner-approved; supersedes the "not built" lines for these items): expense edit / void (soft), booking total price + Outstanding & Overdue page + ledger running balance, late penalty (OFF by default, Settings > Late Penalty), payment reversal (action `payment.reverse`, compensating ledger entry), full-payment due record, Mark Registration Complete, notifications + bell. Migrations `20270314…20270425` (7); register in `docs/IMPLEMENTATION_PLAN.md` §9.6 and `docs/CLIENT_DECISIONS_REQUIRED.md` B6; evidence in `docs/FINANCE_TEST_EVIDENCE.md`. `pg_cron` is still OFF (`docs/PG_CRON_ACTIVATION_NOTE.md`). PGlite + fixture verified only; not pushed to hosted DEV; no actual-account UAT.
- **Week 4 / 4B–4H (Sales & Sales Team) is BUILT LOCALLY with PLACEHOLDER defaults** (hierarchy + Sponsor Code + public join + Team Tree, sales attribution on bookings / customers, sales tracking, commission engine, payouts, career / promotion, investors; migrations `20270131…20270307`; `docs/WEEK_4_SALES_TEAM.md`). PGlite-verified; **NOT pushed to hosted DEV**; no actual-account UAT. The defaults are NOT confirmed business rules (register in `docs/PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md` §2A). The statement "4B onward is NOT started" above is superseded by this bullet.

## Scope: Week 1 was Setup & Access Core (delivered); Weeks 2–3 delivered; Week 4 in progress (4A hosted DEV verified)

In: repo/dev setup, DB foundation, Emerald Luxury design system, responsive shell (sidebar/topbar), login, first-login password change, logout, inactivity timeout, failed-login lockout, dynamic roles, permissions, users, Week-1 masters, audit log, role/data-access foundation.
Requirements: FR-AUT-001..008, FR-ROL-001..005, FR-SET-005, FR-SET-008.

**Week 1 "Out" list (historical; Weeks 2–3 have since delivered plots, projects, customers, bookings, payments, receipts, EMI, cancellation / refund, the gateway foundation and expenses, each with its own approved plan). Still NOT to be built or scaffolded without an approved plan:** team tree / sponsor hierarchy (4A delivered only the associate profile), commission, payouts, promotion, investors, customer / investor portals, notifications, dashboard widgets, reports, real Razorpay, `pg_cron` jobs, Week 4+. Original Week 1 list: plots, projects, customers, bookings, payments, receipts, EMI, cancellation, associates/team tree, commission, payouts, promotion, investors, customer/investor portals, notifications, dashboards widgets, reports, payment gateway, PDF generation, pg_cron jobs. Do not create their tables until their week starts (see `DATABASE_SCHEMA_PLAN.md` §8).

## Hard rules

- **Never invent business rules.** If the SRS does not say it, it is an open item: mark it `BLOCKED / CLIENT DECISION REQUIRED` in `docs/IMPLEMENTATION_PLAN.md` §9 and ask. Do not pick a "reasonable" value silently. Where a value is unavoidable for the code to run, store it in `settings`, label it `PLACEHOLDER – client to confirm`, and list it in the open-items register.
- **Open Items 11 and 13 are not decided.** No native/PWA work (11), no self-service forgot-password / email / OTP (13). Super Admin reset only. **OI-12 was decided by the owner on 2026-11-21** (self-registration with a restricted login → sponsor / upline / staff approval → Complete Profile → activation; `docs/WEEK_4_SALES_TEAM.md` § Self-registration); still to be confirmed by the client.
- **No hard-coded roles.** Code never branches on a role name. It checks permissions (`module` × view/add/edit/delete + data scope + special actions). The only system-protected role is the seeded `Super Admin` (see plan decision D-3).
- **No hard-coded business numbers** (commission %, targets, incentive, timeouts, lock thresholds). They live in `settings` / `ranks` / `master_items`.
- **Server is the authority.** Every `/api/v1` route: authenticate → check `must_change_password`/status → check permission → validate (zod) → execute → audit. Hidden buttons are not security (SEC-03).
- **RLS on every table, default deny** (SEC-04). Service-role key is server-only, used only for Supabase Auth admin calls and audit inserts. Never import it into client code.
- **Secrets only in env vars** (SEC-07). `.env*` never committed; `.env.example` is.
- **Audit everything that mutates** access/config data and every login/logout/failure (FR-AUT-007). `audit_logs` is append-only. Never log passwords or tokens.
- **No hard deletes** of users, roles in use, or masters in use — deactivate (history is kept).
- **Validate all input on the server** with zod (SEC-08). No raw SQL string building.

## Tech stack (SRS §13.2)

Next.js (App Router) + React + TypeScript (strict) + Tailwind CSS · API routes under `/api/v1` · Supabase PostgreSQL + RLS · Supabase Auth (JWT/cookie session, User-ID login via internal email mapping) · Supabase Storage (private buckets, signed URLs — Week 2+) · Razorpay, pg_cron, server-side PDF (Week 3+). Exact versions are pinned at init time.

## UI: "Emerald Luxury" (SRS §17) — follow exactly

Colours (Table 23): sidebar `#12372A` · primary `#1F6F54` · gold accent `#D4AF37` · page bg `#F7F8F4` · card `#FFFFFF` · text `#1F2937` · secondary text `#6B7280` · success `#16A34A` · pending `#F59E0B` · alert `#DC2626` · info `#2563EB`.
Plot/EMI colours (Table 25): Available `#16A34A`, Reserved `#2563EB`, Booked `#D4AF37`, Sold `#DC2626`, Blocked `#6B7280`, Cancelled `#F87171`; EMI Green `#16A34A`, Orange `#F97316`, Yellow `#FACC15`, Red `#DC2626`.
Font Inter (fallback system-ui, Segoe UI, Roboto, Arial). Sizes (Table 24): page heading 24/600, section 18/600, card title 15–16/600, body 14/400, label 13/500, table 13–14/400, button 14/600, KPI 28/700, mobile inputs 16px.
Style (Table 26): dark emerald sidebar with gold logo + gold active item; white top bar; rounded cards with soft shadow; emerald primary buttons; gold for New Booking/View Project; outline secondary; red danger with confirmation; light-grey table header. All colours are Tailwind tokens — never raw hex in components.
Responsive: desktop, tablet, mobile browser. Test at 375 / 768 / 1280.

## Conventions

- Repo layout and naming: see `docs/IMPLEMENTATION_PLAN.md` §5. Server logic in `src/server/**`; route handlers stay thin.
- API responses: `{ data }` or `{ error: { code, message, fields? } }`; consistent HTTP codes (401 unauthenticated, 403 forbidden / must-change-password, 423 locked, 422 validation).
- DB: snake_case, `uuid` PKs, `timestamptz`, `created_at/updated_at`, money = `numeric(14,2)` (when it arrives), times shown in `Asia/Kolkata`, rupee formatting Indian grouping (₹1,00,000).
- Migrations: Supabase CLI SQL files in `supabase/migrations`, forward-only, one concern each, RLS in the same migration as the table.
- Tests are part of the task: unit (business/permission logic), RLS/role-access tests per role, Playwright journey for login → forced password change → logout. A task is not done until its tests pass.
- Commits: small, one concern; reference requirement IDs (e.g. `feat(auth): lockout after N failures [FR-AUT-006]`).

## Commands

`npm run dev` · `npm run build` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run format` / `format:check`. Package manager is **npm** (the plan said pnpm; changed at Milestone 1). DB commands: `npm run db:start|db:reset|db:test|db:types|db:types:offline|db:bootstrap-admin` (see `supabase/README.md`). Never edit an applied migration; add a new one. E2E: `npm run test:e2e` (Playwright, installed Chrome; real-stack journeys skipped) and `npm run test:e2e:prod`.

## Security invariants (Milestone 3) — do not regress

- Credentials live only in Supabase Auth; never in `public.users`, audit rows, logs or browser storage. Temporary passwords are shown once.
- Every failed login returns the same generic response. Lockout/thresholds/timeouts come from `settings` (never literals); the 15-minute lockout is a placeholder awaiting client confirmation.
- Every protected route/page re-validates session + active user/role + permission on the server (`protectedRoute`, `requirePageSession`); the proxy is not the only boundary.
- "Cannot grant what you do not hold": delegated role/user admin is bounded in SQL (`replace_role_permissions`, `users_guard`, role policies). `investment.verify` stays ungranted until Week 5. FR-AUT-008 / OI-12 and OI-13 stay blocked.

## Working agreement

- Work in the order of `docs/WEEK_1_CHECKLIST.md`; tick items as they pass tests.
- When a task touches a blocked open item, build only the unblocked part, leave a `// BLOCKED: OI-xx` comment pointing to the register, and tell the user.
- End of week: weekly-review demo with test report (tests run/passed, open bugs). Bug severity per Plan Table 5.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
