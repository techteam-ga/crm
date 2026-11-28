# Week 1 — Requirement Traceability

Scope: FR-AUT-001..008, FR-ROL-001..005, FR-SET-005, FR-SET-008 (SRS v1.2 §9.9, §9.17, §9.18) + the Plan §4.1 deliverables.
Date: 2026-10-03 · Basis: code at the end of Milestone 4.

**Status vocabulary (only these):** `IMPLEMENTED` · `PARTIAL` · `BLOCKED — CLIENT DECISION` · `PENDING REAL-STACK VALIDATION`.
Two columns are used so no status is overstated: **Implementation** (what the code does) and **Real-stack validation**. Every implemented item is `PENDING REAL-STACK VALIDATION` because Docker was unavailable on the development machine — nothing has run against the real Supabase stack (see `REAL_SUPABASE_VALIDATION.md`). "Tests" means the layer that actually executed: **U** unit · **P** PGlite database/flow tests (real SQL, Supabase Auth faked) · **E** Playwright (no Supabase) · **R** real-stack (pending, not run).

## Summary

| Requirement | Implementation | Real-stack validation |
|---|---|---|
| FR-AUT-001 Login with User ID + password | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-AUT-002 Hashed passwords, never shown | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-AUT-003 Forced password change | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-AUT-004 Reset / deactivate / reactivate | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-AUT-005 Inactivity timeout + logout | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-AUT-006 Temporary lock after N failures | IMPLEMENTED (lock duration is an unconfirmed placeholder) | PENDING REAL-STACK VALIDATION |
| FR-AUT-007 Audit log | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-AUT-008 Associate registration approval | **BLOCKED — CLIENT DECISION** (Open Item 12) | — |
| FR-ROL-001 Create roles anytime | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-ROL-002 View/Add/Edit/Delete per module | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-ROL-003 Own vs downline data visibility | **PARTIAL** (foundation only; no hierarchy) | PENDING REAL-STACK VALIDATION |
| FR-ROL-004 Four primary login users | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-ROL-005 Super Admin creates User ID/password, ticks access | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-SET-005 Roles, permissions, user creation | IMPLEMENTED | PENDING REAL-STACK VALIDATION |
| FR-SET-008 Masters | **PARTIAL** (ranks view-only; 3 lists empty pending client values) | PENDING REAL-STACK VALIDATION |

## Detail

### FR-AUT-001 — Login with User ID and Password issued by the Super Admin — IMPLEMENTED
- **Code:** `src/app/login/page.tsx`, `components/features/auth/login-form.tsx`, `app/api/v1/auth/login/route.ts`, `server/auth/login-service.ts`, `server/auth/supabase-adapters.ts`, `server/auth/deps.ts`; shared failure text `lib/constants.ts`.
- **DB/RLS:** `rpc_auth_login_precheck`, `rpc_auth_record_failure`, `rpc_auth_record_success` (service-role only; migration …110100). The typed ID is resolved to a random internal Auth email server-side; no endpoint confirms an ID exists; every failure returns the same 401.
- **Tests:** P `login-flow.test.ts` (login, case-insensitive ID, identical failure result for unknown/wrong/locked/inactive), `auth.test.ts`, `role-matrix.test.ts` (all seven roles sign in); U `http-handler.test.ts`; E `login-and-layout.spec.ts`, `unauthorized.spec.ts`. R: pending (real GoTrue sign-in).
- **Dependencies:** W1-02 User ID format is a documented default awaiting client confirmation.

### FR-AUT-002 — Passwords stored only as hashes, never shown — IMPLEMENTED
- **Code:** credentials live only in Supabase Auth (`public.users` has no credential column); temporary passwords are returned once (`app/api/v1/users/route.ts`, `…/reset-password/route.ts`), held only in React state (`users-view.tsx`), never stored or logged; `server/http/handler.ts` never logs bodies.
- **DB:** `app.write_audit` rejects credential-looking metadata; `schema.test.ts` asserts no credential columns.
- **Tests:** P `login-flow.test.ts` ("never persists", dumps users + audit_logs), `auth.test.ts`; U `http-handler.test.ts` (no secret in responses/logs), `security-hardening.test.ts`.
- **Dependencies:** hashing itself is Supabase Auth's — R pending.

### FR-AUT-003 — New password required on first login and after reset — IMPLEMENTED
- **Code:** `app/change-password/page.tsx`, `change-password-form.tsx`, `app/api/v1/auth/change-password/route.ts`, `server/auth/password-service.ts`, `password-policy.ts`; gate in `server/http/handler.ts` and `server/auth/page-guard.ts`.
- **DB:** `users.must_change_password` (default true; server-managed — `users_guard`), `rpc_auth_complete_password_change`.
- **Tests:** P `login-flow.test.ts`, `role-matrix.test.ts` (every role blocked from every endpoint but me/heartbeat while the flag is set); U `auth-primitives.test.ts`, `http-handler.test.ts`. R/E-real: pending.
- **Dependencies:** W1-11 policy (≥ configured length with letters + numbers) is the SRS Table 10 default.

### FR-AUT-004 — Super Admin resets a password and deactivates / reactivates a user — IMPLEMENTED
- **Code:** `server/auth/admin-users-service.ts`, `app/api/v1/users/[id]/{reset-password,status,unlock}/route.ts`, `components/features/users/users-view.tsx`.
- **DB:** `rpc_auth_mark_password_reset` (re-checks the actor is an active Super Admin), `rpc_set_user_status`, `rpc_auth_unlock_user`; `users_guard` + `guard_last_super_admin` triggers.
- **Tests:** P `login-flow.test.ts`, `auth.test.ts`, `access.test.ts`, `escalation.test.ts`, `role-matrix.test.ts`.
- **Dependencies:** Open Item 13 — Super Admin reset **only**; no email/OTP recovery exists by design.

### FR-AUT-005 — Session ends after inactivity; logout any time — IMPLEMENTED
- **Code:** `src/proxy.ts`, `server/auth/activity.ts` (signed cookie), `session.ts`, `session-end.ts`, `components/layout/idle-guard.tsx`, `app-shell.tsx` (Logout), `app/api/v1/auth/{logout,heartbeat}/route.ts`, Security Settings page for the timeout.
- **DB:** setting `security.session_timeout_minutes` (30, configurable); audit `auth.logout`, `auth.session_expired`.
- **Tests:** U `auth-primitives.test.ts` (expiry decision), `security-hardening.test.ts` (proxy fails closed); P `login-flow.test.ts` (logout/expiry audit); E `unauthorized.spec.ts`. R: proxy + real session expiry pending.
- **Dependencies:** 30 minutes is the SRS Proposed default, awaiting client confirmation.

### FR-AUT-006 — Temporary lock after a configurable number of failed logins — IMPLEMENTED
- **Code:** `server/auth/login-service.ts`, Security Settings (`components/features/security/security-form.tsx`, `app/api/v1/settings/security/route.ts`).
- **DB:** `rpc_auth_record_failure` (row-locked counter, lock, expiry, audit in one transaction); settings `security.max_failed_logins` (5) and `security.lockout_minutes` (**15 — TEMPORARY DEVELOPMENT DEFAULT, AWAITING CLIENT CONFIRMATION**, `is_placeholder`).
- **Tests:** P `auth.test.ts`, `login-flow.test.ts` (threshold, configurable, locked rejects correct password, expiry, no counting for outages). R: real contention pending.
- **Dependencies:** lock **duration** is not in the SRS (W1-01) — see `CLIENT_DECISIONS_REQUIRED.md`.

### FR-AUT-007 — Every login, logout, failed attempt and create/edit/delete/approve action is audited; Super Admin can view — IMPLEMENTED
- **Code:** `app/(app)/settings/audit-log/page.tsx`, `components/features/audit/audit-view.tsx` (read-only), `server/services/audit.ts`, `app/api/v1/audit-logs/route.ts` (GET only).
- **DB:** `audit_logs` append-only (privilege revoke + trigger blocks UPDATE/DELETE/TRUNCATE for everyone); row-change triggers on users, roles, role_permissions, role_action_grants, ranks, master_items, settings; explicit events via `app.write_audit` (frozen names `auth.*`, `users.deactivated|reactivated`); RLS read = `settings_audit_log.view`.
- **Tests:** P `access.test.ts` (immutability, visibility), `auth.test.ts` (event names, whitelist, sanitising), `masters.test.ts`; U/E read-only UI.
- **Dependencies:** W1-12 export format not built (view + filter only); approval/`approve` events arrive with the modules that have approvals.

### FR-AUT-008 — Associate registering with a Sponsor Code: log in immediately or after approval — BLOCKED — CLIENT DECISION
- **Not implemented:** no join form, no `pending_approval` status, no approval queue. `createUser` is reusable but nothing is exposed.
- **Open Item 12 is unresolved. Do not treat this requirement as complete.**

### FR-ROL-001 — Roles created at any time; not fixed in code — IMPLEMENTED
- **Code:** `components/features/roles/roles-view.tsx`, `app/(app)/settings/roles/page.tsx`, `app/api/v1/roles/**`, `server/services/roles.ts`. No code branches on a role name.
- **DB/RLS:** `roles` (+ `panel`), policies `roles_*` with panel + authority checks; seeded roles are data.
- **Tests:** P `access.test.ts`, `escalation.test.ts`, `role-matrix.test.ts`.

### FR-ROL-002 — Module-level View/Add/Edit/Delete from a permission screen — IMPLEMENTED
- **Code:** permission matrix in `roles-view.tsx`, `app/api/v1/roles/[id]/permissions/route.ts`, `permissions/modules/route.ts`.
- **DB:** `permission_modules`, `permission_actions`, `role_permissions`, `role_action_grants`; single atomic write path `app.replace_role_permissions`; **cannot grant what you do not hold** (module bits, data scope, special actions) — `…110000_delegated_authority.sql`.
- **Tests:** P `escalation.test.ts` (27 regression tests), `access.test.ts`, `role-matrix.test.ts`.

### FR-ROL-003 — Associate data visibility (own vs downline) by role and hierarchy — PARTIAL
- **Delivered (foundation only):** `role_permissions.data_scope` (`all|own|self_downline`), `app.data_scope()`, `app.row_in_scope()`, scope-ceiling rule in the delegation checks, UI scope selector.
- **Not delivered:** no associate hierarchy exists (Week 4). `self_downline` is stored but **fails closed (denies)** in `row_in_scope`; nothing resolves a downline. `own` is exercised in tests; downline traversal is not faked anywhere.
- **Tests:** P `access.test.ts` (scope helpers), `escalation.test.ts`, `role-matrix.test.ts` ("self_downline is data only").

### FR-ROL-004 — Four primary login users (Customer, Property Advisor, Investor, Super Admin) see panels per access — IMPLEMENTED
- **Code:** `roles.panel` drives shell/landing/menu family (`lib/nav.ts`, `app/(app)/dashboard/page.tsx`, `server/auth/page-guard.ts`); seven roles seeded (`supabase/seed.sql`).
- **Tests:** P/U `role-matrix.test.ts` (7 roles × login, landing panel, navigation, pages, 171 API-gate cases), `access-and-nav.test.ts`. The role *business* menus (My Bookings, …) are not built — future weeks; none are faked.

### FR-ROL-005 — Super Admin creates a user's User ID/Password and ticks access — IMPLEMENTED
- **Code:** `users-view.tsx`, `app/api/v1/users/route.ts`, `server/auth/admin-users-service.ts` (compensating saga).
- **DB:** profile inserted under the caller's JWT (RLS, `users_guard`, role-authority); strict rule: a delegated admin can assign only roles within their own authority.
- **Tests:** P `login-flow.test.ts` (saga + compensation), `escalation.test.ts`, `access.test.ts`.

### FR-SET-005 — Roles, feature permissions, user creation — IMPLEMENTED
Delivered through FR-ROL-001/002/005 under Settings › Roles & Permissions and Users, plus the separately controlled Security Settings page (`settings_security`). **Tests:** as above.

### FR-SET-008 — Masters: ranks and codes, payment modes, payment types, customer sources, document types — PARTIAL
- **Delivered:** `app/(app)/masters/page.tsx`, `components/features/masters/masters-view.tsx`, `app/api/v1/masters/**`, `server/services/masters.ts`. Items can be viewed, added, edited, activated and deactivated (no delete exists). Customer sources are the five FR-CRM-005 values. **Payment modes, payment types and document types exist as empty lists with a professional empty state — values are not in the SRS (W1-04).** Ranks tab shows the nine confirmed ranks; percentages, targets, review periods are displayed "Not configured".
- **Why PARTIAL:** the SRS lists ranks & codes as an editable master; ranks are **read-only** in Week 1 (migration …`ranks_read_only_week1`, so no one can enter unconfirmed percentages while Open Items 4–7 are open). Editing re-opens in Week 4.
- **DB/RLS:** `master_types`, `master_items` (RLS: any active user reads, `masters` add/edit writes, no DELETE privilege), `ranks` (read-only for end users); audit by trigger.
- **Tests:** P `masters.test.ts`, `schema.test.ts`, `access.test.ts`; U `security-hardening.test.ts` (input hardening); E `login-and-layout.spec.ts` (empty state, ranks).
