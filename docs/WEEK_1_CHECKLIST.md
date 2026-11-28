# SIGNATURE — Week 1 Checklist (Setup & Access Core)

Status: **DRAFT — nothing started. Awaiting plan approval.**
Scope: FR-AUT-001..008, FR-ROL-001..005, FR-SET-005, FR-SET-008 + Plan §4.1 deliverables.
Legend: ☐ to do · 🔴 BLOCKED / CLIENT DECISION REQUIRED · 🟡 proceed on SRS default, confirm · 🔵 needs our approval · (IDs → `IMPLEMENTATION_PLAN.md` §9)

## 0. Gate before any code
- ☐ You approve `IMPLEMENTATION_PLAN.md`, `DATABASE_SCHEMA_PLAN.md`, this checklist
- ☐ 🔵 Decisions: D-1 permission extension · D-2 `roles.panel` · D-3 Super Admin protection · D-4 module granularity · D-5 top-bar placeholders · T-1 audit approach · T-2 staging host · T-3 repo host + CI
- ☐ 🔴 Client answers requested: **OI-11**, **OI-12**, **OI-13**, **W1-01** (lock duration), **W1-04** (payment modes / payment types / document types lists), **W1-10** (logo + artwork + mockups), **W1-13** (signed SRS, user list with roles)
- ☐ 🟡 Client confirms defaults: 30-min timeout, 5 attempts, User ID rule (W1-02), temp-password handling (W1-03), password rule (W1-11), no editing UI for security settings (W1-07), seed role list (W1-08), CSV audit export (W1-12), IP throttling deferred (W1-14)

## 1. Setup & environment (Plan: repo, test setup, dev + demo sites)
- ☐ Init Git repo; Next.js (App Router) + TypeScript strict + Tailwind; pin versions
- ☐ ESLint, Prettier, `typecheck`, `.env.example`, `server-only` guards
- ☐ Vitest + Testing Library; Playwright; pgTAP via `supabase test db`
- ☐ Supabase CLI local stack; generated DB types script
- ☐ CI pipeline: lint · typecheck · unit · RLS tests (T-3)
- ☐ Supabase Free project(s) for dev/staging (check free-tier project limit); staging deploy on chosen host (T-2); demo URL
- ☐ README setup notes; `CLAUDE.md` commands section updated to real commands

## 2. Database foundation (see DB plan §9)
- ☐ 0001 extensions + `app` schema + `touch_updated_at`
- ☐ 0002 access core tables + RLS
- ☐ 0003 `users` + last-active-Super-Admin guard + RLS
- ☐ 0004 helper functions (`has_permission`, `data_scope`, `has_action`, `replace_role_permissions`…)
- ☐ 0005 `ranks`, `master_types`, `master_items`, `settings` + RLS
- ☐ 0006 `audit_logs` + indexes + append-only guard + audit triggers + RLS
- ☐ Reference seeds: modules, actions, 9 ranks, 5 customer sources, 7 roles with Table 9 defaults, 4 security settings (`lockout_minutes` flagged placeholder)
- ☐ Dev-only seed: one user per role
- ☐ `scripts/bootstrap-super-admin`
- ☐ `supabase db reset` runs clean from zero

## 3. Signature design system (SRS §17)
- ☐ Tailwind tokens: all Table 23 colours, Table 25 plot/EMI colours (no raw hex in components)
- ☐ Inter via `next/font`; Table 24 type scale; 16px mobile inputs
- ☐ Components: Button (primary / gold / outline / danger+confirm), Input (+show password), Select, Checkbox/Switch, Card, KPI-card shell, Badge (Paid/Partial/Pending/Overdue + status), Table (light-grey header, row menu), Dialog, Toast, Skeleton, EmptyState
- ☐ Table 26 compliance review against SRS (side-by-side)
- ☐ Gold-button text-contrast fix applied and noted for client
- ☐ Placeholder wordmark until logo arrives (W1-10)

## 4. Application shell (SRS §8, Table 11/12)
- ☐ Authenticated layout: Sidebar + Topbar + session guard
- ☐ Sidebar: dark emerald, gold logo, white items + icons, gold active item, "Building Better Tomorrow" footer, collapse (☰), mobile drawer, tablet rail
- ☐ Menu registry driven by view-permissions + `roles.panel`; only `released` modules rendered
- ☐ Topbar per D-5: toggle ✔ · profile menu (name, role, Change Password, Logout) ✔ · search & bell disabled · New Booking, Messages (🔴 OI-10), date selector hidden
- ☐ Role landing placeholder (P03): greeting + "dashboard widgets arrive in Week 5"
- ☐ Responsive verified at 375 / 768 / 1280

## 5. Authentication — AUT-001..008
- ☐ **AUT-001** Login page P01 (User ID, Password, Login, show password); `/auth/login`; user-id → auth-email mapping; role-based redirect
- ☐ **AUT-002** No password ever returned, logged or audited in clear; temp password shown once (W1-03)
- ☐ **AUT-003** `must_change_password` enforced server-side (only change-password/logout/me allowed); P02 page (old/new/confirm); ≥8 chars, letters + numbers; new ≠ old
- ☐ **AUT-004** Super Admin: reset password (forces change, revokes sessions), deactivate (blocks login, keeps history, revokes sessions), reactivate
- ☐ **AUT-005** Inactivity timeout (default 30 min from `settings`), server enforced + client idle redirect; Logout in profile menu; both audited
- ☐ **AUT-006** Lock after N failures (default 5); generic error text; counter resets on success; lock check on every request; Super Admin unlock; 🔴 duration is placeholder until W1-01 answered
- ☐ **AUT-007** Audit rows for: login, logout, failed login, lock, unlock, timeout, password change/reset, user create/edit/deactivate/reactivate, role create/edit/delete, permission save, master change, setting change. Audit Log page P41 (filters: date, user, action, entity, outcome; pagination; CSV export)
- 🔴 **AUT-008** — **BLOCKED (OI-12).** Not implemented: no join form, no pending status, no approval queue. Only action: keep `createUserAccount()` reusable. Re-open when client answers.
- 🔴 **OI-13** — no forgot-password link, no email/OTP; Super Admin reset only.
- 🔴 **OI-11** — responsive web only; no PWA / native / bearer-token API.

## 6. Roles & permissions — ROL-001..005, SET-005
- ☐ **ROL-001** Roles list/create/rename/deactivate/delete-if-unused (P36); no role-name logic in code
- ☐ **ROL-002** Permission grid: module × View/Add/Edit/Delete (+ data scope + special actions per D-1); save atomically; add/edit/delete imply view; audited with before→after
- ☐ **ROL-003** (foundation) `data_scope` column, `app.data_scope()`, RLS template and pgTAP proof on Week-1 data; downline resolution deferred to Week 4 — *partial by design*
- ☐ **ROL-004** Seeded roles Super Admin, Property Advisor, Customer, Investor (+ Management, Accounts, Sales Admin); each lands in its `panel` and sees only its permitted menus
- ☐ **ROL-005** Users screen (P36): create (User ID, full name, role, temporary password), list, edit name/role, reset, deactivate/reactivate, unlock
- ☐ **SET-005** satisfied by ROL-001/002/005 under Settings › Roles & Permissions · Users
- ☐ D-3 guards: Super Admin role locked; last active Super Admin cannot be deactivated/demoted; no self-deactivation
- ☐ Server `requirePermission` on every route; every route has a role test

## 7. Masters — SET-008
- ☐ Masters page P34 with tabs: Ranks & Codes · Payment Modes · Payment Types · Customer Sources · Document Types
- ☐ Add / Edit / Deactivate (no delete); duplicate-label guard; sort order
- ☐ Ranks: 9 seeded (code/name/level); % and review-period columns hidden/untouched until Week 4
- ☐ Customer Sources seeded (FR-CRM-005)
- 🔴 Payment Modes, Payment Types, Document Types: **screens built, lists empty** until W1-04 answered
- ☐ Audit on every master change

## 8. Testing (Plan: each role sees only own menus and data)
- ☐ Unit: password policy, user-ID normalisation, lockout state machine, session expiry, permission evaluation, nav filter
- ☐ pgTAP RLS matrix for all 7 roles × Week-1 tables (DB plan §6); `audit_logs` UPDATE/DELETE denied for all; inactive/locked user denied
- ☐ API tests: each route × {no session · wrong role · right role · must-change-password}
- ☐ Playwright: login → forced change → dashboard; timeout; lockout; logout; Super Admin creates role + user → new user sees only permitted menus
- ☐ **Role-menu test (Plan):** Super Admin, Management, Accounts, Sales Admin, Advisor, Customer, Investor — menu and data verified for each
- ☐ Responsive/visual checks 375 / 768 / 1280
- ☐ Regression suite wired into CI

## 9. Week-1 exit / review pack
- ☐ Demo script: look & shell → login → forced change → roles grid → create user → role-restricted menu → masters → audit log
- ☐ Test report: tests run / passed, open bugs by Plan Table 5 level (0 Critical/High)
- ☐ Updated open-items register with client answers
- ☐ Client feedback captured within 1 working day; **Done when:** client approves look + login/roles demo

## 10. Explicitly NOT in this week
Plots, projects, customers, bookings, payments, receipts, EMI, cancellation, associates/team tree, Sponsor Code & Join Form, commission/payouts/promotion, investors, portals, notifications, dashboard widgets, reports, payment gateway, PDF, cron jobs, backups job, IP rate limiting (W1-14), native app, SMS/WhatsApp, data migration.
