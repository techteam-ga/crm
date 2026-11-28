# Real Supabase validation gate — MUST run before staging

**STATUS: NOT RUN. NOT PASSED. This gate has NOT been completed on the development machine** (no Docker was available during Milestones 2–4). Everything verified so far ran on PGlite (an in-process PostgreSQL 18) behind a test-only shim, with Supabase Auth faked. Do not mark this gate complete until every box in §9 is ticked by a person who ran it on a Docker-capable machine, and record the date, commit and result at the bottom.

## 0. What is and is not covered today
| Layer | Covered by | Real stack? |
|---|---|---|
| SQL: tables, constraints, triggers, RLS policies, grants, RPC functions | `tests/db/*` on PGlite | **No** (PG 18 + shim roles, not Supabase PG 17) |
| Orchestration (login, lockout, password change/reset, saga) | `tests/db/login-flow.test.ts` — real code + real SQL, **Auth faked** | **No** |
| HTTP pipeline, navigation, role matrix | `tests/unit`, `tests/db/role-matrix.test.ts` (session mocked) | **No** |
| Unauthenticated rejection, layout, a11y, production gating | Playwright (`tests/e2e`) against `next dev`/`next start` with placeholder env | Partly (no Supabase behind it) |
| GoTrue, PostgREST, cookies/proxy with a live session, true concurrency | `tests/integration/real-stack.todo.test.ts` (14 TODOs) and `tests/e2e/real-stack.spec.ts` (skipped) | **Pending** |

## 1. Prerequisites
Docker Desktop (or compatible) running; Node ≥ 20.19; `npm ci`; the repository at the commit under test; a clean working tree.

## 2. Start local Supabase and apply everything from zero
```bash
npm ci
npm run db:start            # supabase start (pulls images on first run)
npx supabase status         # copy API URL, anon key, service_role key
npm run db:reset            # drops the local DB, applies ALL migrations, then supabase/seed.sql
```
Expected: no SQL errors; 10 migrations applied in timestamp order; seed completes.

## 3. Configure the app and bootstrap a local Super Admin
```bash
cp .env.example .env.local
```
Fill `.env.local` (never commit): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (from `supabase status`), `SESSION_SECRET` (≥ 32 random chars, e.g. `openssl rand -base64 48`), and `BOOTSTRAP_SUPER_ADMIN_USER_ID` / `BOOTSTRAP_SUPER_ADMIN_PASSWORD` (8+ chars, letters + digits).
```bash
npm run db:bootstrap-admin  # refuses non-local URLs unless ALLOW_REMOTE_BOOTSTRAP=1 (do NOT set it)
npm run dev                 # http://localhost:3000
```
Confirm the hosted/local Auth config matches `supabase/config.toml`: **self-signup disabled**, password minimum 8 with letters + digits.

## 4. Run the full local checks (all must pass)
```bash
npm run db:reset
npm test
npm run lint
npm run typecheck
npm run build
npm run format:check
npm audit --omit=dev
npm run test:e2e            # Playwright, no Supabase needed
npm run test:e2e:prod       # production build: QA routes must not be reachable
```
`npm test` reports `14 todo` — those are the pending real-stack tests (§5) and are **not** passes.

## 5. Implement and run the 14 pending real-stack integration tests
File: `tests/integration/real-stack.todo.test.ts`. Convert each `it.todo` into a real test that talks to the local stack (supabase-js with the keys above; `fetch` against `http://localhost:3000`) — **no mocks of Supabase**. Required coverage and how to verify:

| # | Pending test | How to verify |
|---|---|---|
| 1 | Login sets Supabase + `sig_activity` cookies | `POST /api/v1/auth/login` as the bootstrapped admin → 200, `Set-Cookie` for the session and `sig_activity`; both `HttpOnly`; response body has `redirectTo`. |
| 2 | Identical 401 for wrong password / unknown ID / locked / inactive | Compare status + body of four failing logins — must be byte-identical. |
| 3 | Lockout against real GoTrue | Send N=`security.max_failed_logins` wrong passwords; the next **correct** password must be refused; check `users.locked_until`; wait/adjust expiry; confirm login works again and `auth.account_unlocked` is written. |
| 4 | No lockout bypass via direct GoTrue | Obtain a user's `users.id` (visible to admins) and call GoTrue `/token` with guessed emails → must fail; the real internal email is a random UUID unrelated to the id. |
| 5 | Forced password change | Create a user in the UI; sign in with the temporary password → redirected to `/change-password`; every other page/API is blocked (403 `PASSWORD_CHANGE_REQUIRED`); after changing, `signOut(scope:'others')` ends a second session. |
| 6 | Auth admin API | `createUser`, `deleteUser`, `updateUserById({password})`, `ban_duration` work with the service-role key; compensating delete after a forced profile-insert failure. |
| 7 | Deactivated user | Deactivate → the user's existing session is rejected on the next request (profile check) and cannot refresh/sign in (ban). Reactivate → works again. |
| 8 | Session expiry via the proxy | Set `security.session_timeout_minutes` to its minimum (5) or use `page.clock`; after the idle period any request → redirect/401, cookies cleared, `auth.session_expired` audited. |
| 9 | PostgREST RPC null handling | Call every `rpc_*` through supabase-js with `null` arguments (`p_actor`, `p_ip`, `p_meta`); `rpc_auth_*` must be **denied** to `anon` and `authenticated`. |
| 10 | RLS through PostgREST | As each seeded role's JWT, `select` from users/roles/role_permissions/settings/audit_logs and compare with `tests/db/access.test.ts` expectations. |
| 11 | RLS + authority suite on the real stack | Port the assertions of `tests/db/access.test.ts`, `escalation.test.ts`, `masters.test.ts` to run against the real DB (e.g. as pgTAP under `supabase/tests/` run with `npx supabase test db`, or via supabase-js). Verify default privileges on the real `anon`/`authenticated` roles. |
| 12 | Parallel failed logins serialise | Fire ≥ 20 concurrent wrong-password logins at one user; `failed_login_count` must not exceed the threshold and exactly one `auth.account_locked` is written. |
| 13 | Two Super Admins deactivating each other | Run both `rpc_set_user_status` calls concurrently as two sessions → exactly one Super Admin remains active (advisory lock). |
| 14 | Hosted Auth config parity | Compare dashboard/CLI settings with `supabase/config.toml`. |

Also run the skipped Playwright journeys: `REAL_SUPABASE_E2E=1 E2E_ADMIN_USER_ID=… E2E_ADMIN_PASSWORD=… npx playwright test tests/e2e/real-stack.spec.ts`. They have **never been executed**; fix them as needed and implement the two `fixme` scenarios.

## 6. Manual verification checklist (UI + SQL)
- **RLS:** sign in as a Management/Customer user → Users, Roles, Masters, Security, Audit pages redirect to the dashboard; the same API calls return 403; in SQL (`psql postgresql://postgres:postgres@127.0.0.1:54322/postgres`) `set role authenticated; set request.jwt.claim.sub='<uuid>'; select count(*) from users;` returns only that user.
- **Login/logout:** login lands on `/dashboard`; Logout returns to `/login`, protected URLs redirect; `auth.login_success` and `auth.logout` rows exist (Audit Log page).
- **Lockout:** see test 3; also check the page text is the generic message and a locked user's message is unchanged.
- **Password change/reset:** Super Admin → Reset → temp password shown once; user must change; the audit log has `auth.password_reset` and `auth.password_changed`; grep `audit_logs` and `public.users` for the temp password → no match; server logs contain no password.
- **Session expiry:** see test 8.
- **Last-Super-Admin protection:** with one Super Admin, deactivation is refused in the UI and via SQL (`update users set status='inactive' …` → `SIGNATURE_LAST_SUPER_ADMIN`); a Super Admin cannot deactivate themself.
- **Audit events:** all frozen names appear (`auth.login_success|login_failed|logout|password_changed|password_reset|account_locked|account_unlocked|session_expired`, `users.deactivated|reactivated`); `update/delete/truncate audit_logs` fails for `postgres`, `service_role`, `authenticated`.
- **Delegated authority:** create a delegate with `settings_roles` edit; they cannot grant modules, scopes or actions they lack; cannot assign the Super Admin role.
- **Masters/ranks:** items can be added/edited/deactivated; ranks cannot be written by any end user.
- **Migration reproducibility:** run `npm run db:reset` twice; capture `npx supabase db dump --local --schema public,app` after each and diff (must be identical); `npx supabase db diff --local` must be empty; run `npm run db:types` and confirm `src/types/database.types.ts` is unchanged.

## 7. Known differences to watch for
PG 17 (Supabase) vs PG 18 (PGlite); real default privileges and `search_path` for `anon`/`authenticated`/`service_role`; citext in the `extensions` schema; `security definer` + `auth.uid()` behaviour under PostgREST; the cookie options Supabase SSR emits (the app forces `HttpOnly`).

## 8. Out of scope for this gate
Production hosting, domain/TLS, distributed rate limiting (W1-14), CSP, backups and restore tests (Week 6).

## 9. Sign-off (all unchecked — gate NOT passed)
- [ ] `npm run db:reset` clean from zero, twice, identical schema
- [ ] `npm test`, `lint`, `typecheck`, `build`, `format:check`, `npm audit --omit=dev` pass
- [ ] 14 real-stack integration tests implemented and passing
- [ ] Real-stack Playwright journeys passing
- [ ] RLS/authority/escalation suites pass on the real roles
- [ ] Login, lockout, password change/reset, session expiry, last-Super-Admin, audit events manually verified

Run by: ____________  Date: ____________  Commit: ____________  Result: ____________
