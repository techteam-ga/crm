# Database (Supabase / PostgreSQL)

Authoritative design: `docs/DATABASE_SCHEMA_PLAN.md` (+ `docs/IMPLEMENTATION_PLAN.md` §2). SRS v1.2 is the source of truth.

## Layout

| Path           | Purpose                                                                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrations/`  | Timestamped, forward-only schema. **Never edit a migration that has been applied anywhere** — add a new one.                                                            |
| `seed.sql`     | Idempotent **reference** data only (modules, actions, roles, Table 9 default grants, 9 ranks, master types, customer sources, auth settings). No users, no credentials. |
| `config.toml`  | Local stack config. Self-signup is **disabled** (users are created by the Super Admin); password policy 8+ chars with letters and digits.                               |
| `../tests/db/` | Database tests (see below). `supabase-shim.sql` is test-only and is never applied to a real database.                                                                   |

Migrations (applied in order): `…100000_extensions_and_helpers` → `…100100_access_core` → `…100200_users` → `…100300_masters_settings` → `…100400_audit_logs` → `…100500_access_functions` → `…100600_rls_policies_and_grants` (Milestone 2) → `…110000_delegated_authority` → `…110100_auth_functions` (Milestone 3) → `…20261003100000_ranks_read_only_week1` (Milestone 4: `ranks` is read-only for end users until Week 4).
RLS is **enabled** in each table's own migration (default deny); the **policies** live in the last migration because they call helper functions that need all tables to exist.

## Local workflow (needs Docker)

```bash
npm run db:start        # supabase start  (first run pulls images)
npm run db:reset        # drop + re-apply every migration + seed.sql  (the reproducibility check)
npm run db:types        # regenerate src/types/database.types.ts from the local stack
npm run db:stop
```

New schema change: `npx supabase migration new <name>`, write SQL, `npm run db:reset`, `npm run db:types`, `npm test`.

**No Docker?** `npm run db:test` and `npm run db:types:offline` run the same migrations in-process (PGlite).
This is a _close approximation_, not the real stack — see "What the tests do and do not prove".

## Seeding the reference data

- Local: `supabase db reset` runs `seed.sql` automatically.
- Hosted dev/staging/prod: `supabase db push` applies migrations but **not** seed files. Apply `seed.sql` once, deliberately (SQL editor or `psql "$DB_URL" -f supabase/seed.sql`). It is safe to re-run; it never overwrites edited rows. Do not run anything against a hosted project unless you intend to.

## Creating the initial local Super Admin

Passwords never live in the repo. After `db:reset`:

1. `supabase status` → copy the API URL and the `service_role` key.
2. In `.env.local` (git-ignored) set `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BOOTSTRAP_SUPER_ADMIN_USER_ID` (4–32 chars `a-z0-9._-`), `BOOTSTRAP_SUPER_ADMIN_PASSWORD` (8+, letters + numbers), optional `BOOTSTRAP_SUPER_ADMIN_NAME`.
3. `npm run db:bootstrap-admin`.

The script refuses non-local URLs unless `ALLOW_REMOTE_BOOTSTRAP=1`, is idempotent, creates the Auth user with an unguessable internal email (`<uuid>@users.signature.invalid`) and a `public.users` row on the protected system role with `must_change_password = true`. Login itself arrives in Milestone 3. **Untested against a live Supabase** in this milestone (no Docker) — its input guards were exercised, the Auth/insert path was not.

## Bootstrap mechanism and Super Admin safety (D-3)

- The one bootstrap special case is the flag **`roles.is_system`** (not a role name). The system role gets **implicit full access** in `app.has_permission/has_action/data_scope`; no grant rows are stored for it, so new modules are covered automatically and its access can never be edited away.
- A unique partial index allows **only one** system role. Triggers block deleting it, demoting it, changing its panel/active flag, or storing grants for it — for every caller, including the service role.
- Trigger `users_b_last_super_admin` refuses any UPDATE/DELETE that would leave **zero active Super Admins** (deactivate, demote, delete), for every caller incl. service role, serialized by an advisory lock against concurrent removals.
- Via a user JWT: only a Super Admin may assign the system role; nobody can change their **own** role or status (so a Super Admin cannot deactivate themself); login-safety columns (`failed_login_count`, `locked_until`, `must_change_password`, `user_id`, …) are server-managed.
- The first Super Admin can only be created by something with service-role rights (the bootstrap script), never from the browser.

## Permission model (D-1) in the database

`roles` → `role_permissions` (module × view/add/edit/delete + `data_scope` all|own|self_downline) and `role_action_grants` (special actions such as `payout.approve`). Written **only** through `app.replace_role_permissions()` (atomic; requires `settings_roles.edit`; refuses the system role). Helpers (`app.is_active`, `has_permission`, `data_scope`, `has_action`, `row_in_scope`) are `SECURITY DEFINER`, `search_path=''`, executable by `authenticated`/`service_role` only.
`self_downline` **fails closed** (denies) until the associate hierarchy exists (Week 4). FR-ROL-003 is _foundation only_.

### Seeded default grants (SRS Table 9 — "Derived; editable by Super Admin")

View → view; Full → view/add/edit/delete; "Own" → view + scope `own`; "Self + downline" → view + `self_downline`; "Create + own" → view+add, `own`; Approve/Verify → special-action grants. **Not seeded** (cannot be expressed without guessing — configure when the module ships): Reports for Accounts/Sales Admin/Advisor/Investor, Customer & Investor "Pay own dues/investment" (Online Payments), Investor Bookings "If permitted". `investment.verify` is granted to nobody by default (SRS Table 9 says Accounts have no Investor access while the API lists "Accounts / Super Admin") — **open question** for Week 5. Settings/Masters rows are "No" for every role except Super Admin.

## RLS summary

Default deny; anon has no table privileges; every policy requires `app.is_active()` (existing, active, not locked, role active). Users: own row, or `settings_users.view`. Roles / grants: own role, or `settings_roles.view`; writes via permission. Registries, ranks, master types/items: readable by any active user, writes need `masters`. Settings: `settings_users`/`settings_roles` view, server-only writes. Audit log: `settings_audit_log.view`; no end-user insert/update/delete.

## Audit log

`audit_logs` is append-only: end users have no write privilege; a trigger rejects UPDATE/DELETE/TRUNCATE for **every** caller incl. service role (a DB superuser could still disable triggers). Table changes made with a user JWT are audited by trigger as `<table>.created|updated|deleted` with actor, entity id and changed-field before/after. Writes with **no JWT subject** (service role: create user, reset password, login/logout/failed-login events) are **not** triggered — the server must write those rows explicitly (Milestone 3+), per approved T-1. Never put passwords/tokens in `before`/`after`.

## Tests: `npm run db:test`

`tests/db/schema.test.ts` (tables, RLS enabled, privileges, constraints, seeds, idempotency), `access.test.ts` (all seven roles, anon, inactive/locked/inactive-role users, privilege boundaries, Super Admin protection, dynamic permissions, scope helpers, audit), `types.test.ts` (generated types are current).

### What the tests do and do not prove

They run the real migrations on **PostgreSQL 18 (PGlite)** behind a **test-only shim** that mimics `auth.users`, `auth.uid()` and the `anon/authenticated/service_role` roles. They prove our SQL, constraints, triggers, policies and grants behave as designed. They do **not** prove: behaviour on the real Supabase image (PG 17, real role/default-privilege setup, GoTrue), PostgREST request handling, the bootstrap script's Auth calls, or true concurrent transactions (the advisory lock is untested under contention). Run `npm run db:reset` + `npm test` on a Docker machine before relying on them for go-live.

---

# Milestone 3 additions — authentication, delegated authority, auth events

## Authentication architecture (summary; code in `src/server/auth/`, `src/proxy.ts`)

- **Supabase Auth owns credentials.** `public.users` holds profile/access state only. Login is by **User ID**; the server resolves it (service role, `rpc_auth_login_precheck`) to the account's **random, unguessable internal email** (`<uuid>@users.signature.invalid`, _unrelated to `users.id`_) via the Auth Admin API. The browser never sees it, and there is no endpoint that confirms whether an ID exists — every failure returns the identical `401 INVALID_CREDENTIALS`.
  _(Deviation from the Milestone-1 plan text, which derived the email from `users.id`: a random email is stronger — knowing a user's id lets nobody sign in to GoTrue directly and bypass the lockout.)_
- **Login sequence:** precheck → refuse locked / inactive / inactive-role **before** touching Auth → `signInWithPassword` → `rpc_auth_record_success` re-validates under a row lock, resets counters, writes `auth.login_success`. A wrong password goes through `rpc_auth_record_failure` (atomic counter + lock + audit in one transaction; thresholds read from `settings`, never hard-coded).
- **Lockout:** `security.max_failed_logins` (default **5**) wrong passwords on an active account set `locked_until = now + security.lockout_minutes` (default **15 — TEMPORARY DEVELOPMENT DEFAULT, AWAITING CLIENT CONFIRMATION**, flagged `is_placeholder`). Attempts while locked are audited but do not extend the lock. An expired lock is cleared on the next attempt (`auth.account_unlocked`, reason `lock_expired`). A successful change of password via Super Admin reset also clears the lock.
- **Session:** Supabase session cookies (`@supabase/ssr`, refreshed by the proxy) **plus** a signed httpOnly `sig_activity` cookie (HMAC with `SESSION_SECRET`) holding the last-activity time. Server code treats a missing/forged/wrong-user/stale cookie as **expired** (default **30 min**, `security.session_timeout_minutes`): the proxy ends the session and writes `auth.session_expired`; every page and API re-checks it. `<IdleGuard>` only sends real-activity heartbeats and asks the server after the timeout — the server, not the timer, decides. Explicit logout writes `auth.logout`.
- **Proxy (`src/proxy.ts`, Next 16 convention):** refreshes cookies, enforces inactivity, rejects anonymous requests (pages → `/login`, API → 401), fails closed (503) on errors. **It is not the only boundary:** every `/api/v1` handler (`src/server/http/handler.ts`) and every page (`requirePageSession`) re-validates session → active user → active role → forced-password-change → permission → input.
- **Forced password change:** `must_change_password` is set on creation and on admin reset; until cleared, only `/change-password`, `/api/v1/auth/{change-password,me,heartbeat,logout}` work (enforced server-side). Policy: ≥ `security.password_min_length` (default 8) with letters and numbers, and different from the current password. The current password is re-verified on a throw-away client; a wrong value counts toward the lockout.
- **Temporary-password flow:** the Super Admin (or a delegate with `settings_users.add`, for creation) either types a policy-compliant temporary password or lets the server generate one (CSPRNG). It is returned **once** in the HTTP response, shown in a dialog held only in React state, and **never** written to the database, audit log, logs or browser storage (the audit writer also rejects credential-looking metadata). **Open Item 13: Super Admin reset only — no email/OTP forgot-password.** **Open Item 12 / FR-AUT-008: no self-registration or approval behaviour exists.**
- **User creation is a compensating saga** (Auth and Postgres cannot share a transaction): create Auth account → insert profile **under the caller's JWT** (RLS, role-authority and guard triggers apply) → on failure delete the Auth account. Failure modes: rejected insert → account removed; compensation itself fails or the server dies between steps → an _orphan_ Auth account with no profile (cannot log in — no profile means no access) and an `ORPHAN_AUTH_USER <id>` log line for manual cleanup.
- **Deactivation:** database first (`rpc_set_user_status`: permission, guards, last-Super-Admin protection, `users.deactivated|reactivated` audit), then the Auth account is banned/unbanned. Existing JWTs stop working immediately because every request re-checks `users.status`.
- **Password reset (Super Admin only):** Auth password set first, then `rpc_auth_mark_password_reset` (re-checks the actor is an active Super Admin in SQL) sets `must_change_password`, clears lock/counters and audits `auth.password_reset` (+ `auth.account_unlocked`). If the second step fails the temporary password was never revealed; retry is safe.

## Delegated authority — "cannot grant what you do not hold" (migration `…110000`)

A non-Super-Admin can never grant more than they hold. Enforced in the database:

- `app.replace_role_permissions` (the only write path for grants) rejects a grid/actions payload unless **every** module bit (view/add/edit/delete), **data scope** (`own < self_downline < all`) and **special action** is one the caller holds themself; all-or-nothing.
- The target role must itself lie within the caller's authority (`app.can_manage_role`): a lower admin cannot rewrite, strip, rename or delete a more powerful role. Self-escalation through the caller's own role is the same check and is refused.
- A role's **panel** is a privilege boundary (`app.panel_allowed`): non-admin-panel administrators can only create/edit roles in their own panel, never an admin-panel role.
- Assigning a role to a user (`app.can_assign_role`, in `users_guard`) needs the same authority; only a Super Admin may assign or modify the Super Admin role/accounts; nobody changes their own role/status.
- The system role stays protected from everyone (no grants stored, no edits, no deletion). Regression tests: `tests/db/escalation.test.ts`.
- _Behaviour change vs Milestone 2:_ delegated user-admins can no longer assign roles that hold more than they do (two M2 tests were updated accordingly).

## Auth RPC surface (all `SECURITY DEFINER`, pinned `search_path`)

Service role only: `rpc_auth_login_precheck`, `rpc_auth_record_failure`, `rpc_auth_record_success`, `rpc_auth_audit_event`, `rpc_auth_complete_password_change`, `rpc_auth_mark_password_reset`, `rpc_auth_unlock_user`, `app.write_audit`. Signed-in users (each re-checks permission): `rpc_set_user_status`, `rpc_assignable_roles`, `rpc_replace_role_permissions`, `rpc_update_security_settings` (module `settings_security`; validated ranges are technical guard rails, not business rules; min password length cannot go below the SRS minimum 8; the lockout "awaiting confirmation" flag is only cleared by explicitly ticking _client has confirmed_). There is **no generic settings-write API**.

## Audit event names

Explicit (server/RPC): `auth.login_success`, `auth.login_failed` (reason in `after`: `bad_password|locked|inactive|role_inactive|unknown_user`), `auth.logout`, `auth.password_changed`, `auth.password_reset`, `auth.account_locked`, `auth.account_unlocked`, `auth.session_expired`, `users.deactivated`, `users.reactivated`. Table-change triggers (JWT writes) keep `<table>.created|updated|deleted` (e.g. `users.created`, `roles.updated`, `role_permissions.created`, `settings.updated`) — not renamed. A deactivation therefore yields both `users.updated` (trigger) and `users.deactivated` (explicit). `investment.verify` is intentionally **ungranted and unimplemented** (Week 5 Investor module; open SRS contradiction).

## Real-stack validation gate (MANDATORY before staging / release)

Docker was unavailable during Milestones 2–3, so **nothing has been validated against the real Supabase stack.** Before any staging deploy or release run, on a Docker machine: `npm run db:reset && npm test`, then implement and pass the pending tests in `tests/integration/real-stack.todo.test.ts` (reported as TODO, never as passes), and re-run all RLS/security suites against the real stack.
**Test layers:** (1) unit — `tests/unit` (pure logic, HTTP pipeline with a mocked session); (2) PGlite database tests — `tests/db` (real SQL; includes `login-flow.test.ts`, which runs the real orchestration code against the real SQL functions with Supabase Auth _faked_); (3) real-stack integration — **pending**.
**PGlite/fake limits:** GoTrue behaviour (password verification, ban, `updateUser`, `signOut(others)`), PostgREST/RPC argument handling, cookie/proxy behaviour against a live session, PG 17 vs PG 18, real role/default privileges, and true lock contention are not covered.

---

# Milestone 4 additions

- **Masters:** `master_items` writes need `masters` add/edit (RLS); no DELETE privilege anywhere (deactivate instead); the three unconfirmed lists stay empty. **Ranks are read-only** for every end user (migration `…ranks_read_only_week1`) so unconfirmed percentages cannot be entered; the service role can still maintain them.
- **Session cookies** are forced `HttpOnly` (`src/server/auth/cookies.ts`), production responses carry `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS (`next.config.ts`). No CSP yet.
- **Rate limiting (W1-14):** `src/server/security/rate-limit.ts` is an abstraction with an in-memory, per-process development implementation — **not distributed, not production rate limiting**.
- **Playwright** (`tests/e2e`): runnable specs need no Supabase; `real-stack.spec.ts` is skipped unless `REAL_SUPABASE_E2E=1` and has never been executed.
- **Validation gate:** `docs/REAL_SUPABASE_VALIDATION.md` (NOT passed).

---

# Week 2 / Milestone 5 additions

Migration `…20261004100000_projects_plots`: `projects`, `plots`, `plot_status_transitions`, `project_plot_status_counts` (security_invoker view), plot-status guard trigger, audit triggers, RLS (module `plots`, scope `all` required — owner-style scopes fail closed). The `plots` module is released in both the migration and `seed.sql` (the seed runs after migrations on a fresh database). PostgREST caps responses at `max_rows = 1000` (`config.toml`), so list/layout services page explicitly. Full design, status rules, API and open SRS questions: `docs/WEEK_2_PROJECTS_PLOTS.md`.

---

# Week 2 / Milestone 6 additions (customers & KYC)

Migration `…20261011100000_customers_kyc`: `customers`, `nominees`, `customer_documents` (metadata only; append-only), `customer_kyc_summary` (security_invoker view), guards, RLS (module `customers`; `own` scope = the customer linked to the caller's login, everything else fails closed), audit redaction of the storage key (`app.audit_row_change` now accepts a 2nd argument listing columns to redact), `customer_documents.accessed` audit event via the service-role `rpc_audit_document_access`, and — only where the `storage` schema exists — the **private** `kyc-documents` bucket (5 MiB, PDF/JPEG/PNG). The test shim only fakes `storage.buckets`/`storage.objects` metadata tables: **no object storage is emulated**, so uploads/signed URLs are verified only by the pending real-stack tests. Full design and open questions: `docs/WEEK_2_CUSTOMERS_KYC.md`.
