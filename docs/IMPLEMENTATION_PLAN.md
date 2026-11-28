# SIGNATURE — Implementation Plan (Week 1: Setup & Access Core)

Status: **DRAFT — awaiting approval. No code has been written.**
Sources: SRS v1.2 Final (30 Sep 2026), Phase-wise Plan v1.0. SRS wins on conflict.
Companion docs: `DATABASE_SCHEMA_PLAN.md`, `WEEK_1_CHECKLIST.md`, `../CLAUDE.md`.

Legend used throughout:
- 🔴 **BLOCKED / CLIENT DECISION REQUIRED** — cannot be implemented without an answer; nothing is guessed.
- 🟡 **PROCEED ON SRS DEFAULT — CONFIRM** — SRS states a default; we build it, client confirms.
- 🔵 **TECHNICAL DECISION** — ours to propose, needs your approval before init.

---

## 1. Understanding of Week 1

**Goal (Plan §4.1):** a client-reviewable foundation — the Signature look, a working login, dynamic roles/permissions, users, masters and an audit log — on which every later module sits.

**In scope**
| Area | Deliverable |
|---|---|
| Setup | Git repo, dev environment, test setup, dev + demo (staging) sites |
| Design system | Emerald Luxury tokens, Inter, base components (SRS §17) |
| Shell | Responsive sidebar + top bar (SRS §8, Table 11, 12, 26) |
| Auth | Login (User ID + password), forced first-login password change, logout, inactivity timeout, failed-login lockout, Super Admin reset/deactivate/reactivate (FR-AUT-001..007) |
| Access | Dynamic roles, View/Add/Edit/Delete permission grid, data-scope foundation, users (FR-ROL-001..005, FR-SET-005) |
| Config | Masters CRUD: ranks & codes, payment modes, payment types, customer sources, document types (FR-SET-008) |
| Governance | Audit log (write on every event + Super Admin viewer) (FR-AUT-007) |
| DB | Foundation migrations, RLS pattern, seeds |

**Explicitly not in Week 1:** everything in Plan §4.2–4.6 (plots, bookings, payments, EMI, commission, investors, portals, notifications, dashboards widgets, reports, gateway, PDFs, cron), the public Join Form (ASC-005, Week 4), investor "Issue Login" (INV-004, Week 5), native app, SMS/WhatsApp, data migration.

**"Done when" (Plan):** client approves the look and the login/roles demo.
**Week-1 test (Plan):** each of Super Admin, Management, Accounts, Sales Admin, Advisor, Customer, Investor sees only its own menus and data.
**Client inputs needed (Plan):** signed SRS · logo files · user list with roles · decisions on Open Items 11, 12, 13.

> Honest limitation: Week 1 has almost no business data. "Sees only its own data" is therefore verified on the data that exists in Week 1 — users, roles, masters, settings, audit log — and on the RLS/permission machinery that Week 2+ tables will reuse (§11).

---

## 2. Architecture (SRS §13)

```
Browser (Next.js pages, role-based menus)
   │ HTTPS
Next.js server ── /api/v1/* route handlers ── permission middleware ── services
   │                       │
   │               supabase-js (user JWT → RLS enforced)      service-role client (Auth admin + audit only)
   ▼                       ▼
Supabase Auth      Supabase Postgres (RLS, default deny)      Supabase Storage (Week 2+)
```

**Request pipeline for every protected route** (`src/server/http/handler.ts`):
1. Resolve session (cookie) → reject 401. Enforce inactivity expiry.
2. Load `users` row → reject if `status != active` or locked.
3. If `must_change_password` → only `change-password`, `logout`, `me` allowed (403 `PASSWORD_CHANGE_REQUIRED`).
4. `requirePermission(module, action)` against the caller's role grants → 403.
5. Parse/validate body+query with zod → 422.
6. Run service function (DB calls under the caller's JWT so RLS applies as a second wall).
7. Write audit row. Return `{ data }`.

### 2.1 Authentication design
- **User-ID login (SRS §7, Table 19 "User ID login mapping").** Supabase Auth requires an email. Each user gets an internal, non-routable, **unguessable** auth email `<auth-uuid>@users.signature.invalid`. `users.user_id` (the human login ID) is looked up server-side, mapped to that email, then `signInWithPassword` runs server-side. Because the auth email is a UUID, an attacker cannot bypass our lockout by calling Supabase Auth directly with a guessed identifier.
- **Cookie sessions** via `@supabase/ssr` (httpOnly, secure, sameSite=lax). Login handled by our `/api/v1/auth/login`, not by the browser SDK.
- **Lockout (FR-AUT-006):** `failed_login_count` + `locked_until` on `users`; threshold from `settings` (SRS default 5). Every failure/lock/unlock audited. Generic error text for unknown ID vs wrong password (no user enumeration). 🔴 lock duration undefined — see W1-01.
- **Inactivity (FR-AUT-005):** sliding `last_activity` stored in a signed httpOnly cookie, refreshed by middleware on each request; server rejects when `now - last_activity > settings.session_timeout_minutes` (SRS default 30). Client idle timer redirects to `/login?reason=timeout`. Supabase JWT expiry/refresh stays as the second control (SEC-10). Timeout and logout write audit rows.
- **Forced password change (FR-AUT-003):** `users.must_change_password = true` on create and on admin reset; enforced in the pipeline (step 3), not just in the UI.
- **Password rule (Table 10, Proposed):** ≥ 8 chars, letters and numbers. Nothing else is enforced (W1-11). Hashing is Supabase Auth's (FR-AUT-002); we never store or log plaintext.
- **Deactivate / reset:** both call Supabase Auth admin to revoke existing sessions; deactivated users cannot log in; history is kept (FR-AUT-004).
- **Bootstrap:** a one-off `scripts/bootstrap-super-admin` creates the first Super Admin from env vars with `must_change_password = true`.

### 2.2 Permission model (SRS §6, FR-ROL-001..005)
SRS defines View/Add/Edit/Delete per module (FR-ROL-002) but Table 9 also contains cells that V/A/E/D cannot express ("Own", "Self + downline", "Approve", "Verify/Approve", "Create + own", "If permitted"). To honour both without hard-coding roles:

| Concept | Storage | Notes |
|---|---|---|
| Module registry | `permission_modules` (key, label, sort, `released`) | Seeded with all Table 9 modules; permission grid shows released ones |
| CRUD grid | `role_permissions` (role, module, can_view/add/edit/delete) | FR-ROL-002; Table 20 |
| Data scope | `role_permissions.data_scope` ∈ `all · own · self_downline` | FR-ROL-003. Resolution of own/downline for associate data needs the hierarchy (Week 4); Week 1 delivers the column, helper signature, RLS template and tests |
| Special actions | `role_action_grants` (role, action_key) | `emi_red.approve`, `payout.verify`, `payout.approve`, `promotion.approve`, `investment.verify`, `payment.reconcile`… ; keys are declared in code, rows are editable by Super Admin |

🔵 **D-1** This is a *proposed extension* of Table 20 (which lists only V/A/E/D). Alternative: V/A/E/D only, and treat "approve/verify" as Edit on a dedicated module. Recommendation: the table above — it keeps Table 9 expressible and avoids overloading "Edit".

🔵 **D-2** `roles.panel` ∈ `admin · advisor · customer · investor` decides which shell/menu a role lands in (SRS Table 12 gives Advisor, Customer and Investor their own menus; Management/Accounts/Sales Admin use the Admin menu filtered by View). Needed because FR-ROL-004 names four primary login classes while roles are otherwise dynamic.

🔵 **D-3** Protected `Super Admin` role (`is_system = true`): cannot be deleted, cannot have grants removed, at least one active Super Admin must always exist, a Super Admin cannot deactivate themself. SRS says "Full access" for Super Admin but is silent on protection — see W1-06.

🔵 **D-4** Settings & Masters is one row in Table 9. We propose finer modules (`settings_roles`, `settings_users`, `settings_audit_log`, `masters`, later `settings_general`) with identical defaults (Super Admin only) so a role can be given e.g. Masters without Users. Alternative: one `settings_masters` module exactly as the matrix.

### 2.3 RLS / data-access foundation
- RLS enabled on every `public` table; no policy = no access.
- Helper functions in schema `app` (SECURITY DEFINER, `search_path` pinned): `app.current_user_row()`, `app.is_active()`, `app.has_permission(module, action)`, `app.data_scope(module)`, `app.has_action(action_key)`.
- Week-1 policies (matrix in `DATABASE_SCHEMA_PLAN.md` §6): users — self read, others by `settings_users` permission; roles/permissions — own role readable, full by `settings_roles`; masters/ranks — readable by any active user (lookup data), write by `masters`; settings — by permission; audit_logs — read by `settings_audit_log`, **insert via server only, no UPDATE/DELETE for anyone**.
- 🔵 **T-1 Mutation + audit atomicity.** Supabase-js cannot run multi-statement transactions. Proposal: mutations run under the caller's JWT; audit rows for table changes are written by a generic DB trigger (actor = `auth.uid()`), while auth events and service-role operations (create user, reset password) write explicit audit rows from the server. Multi-row writes (e.g. replace a role's permission grid) go through a single SQL function. Alternative: Drizzle/`postgres` over the pooler with explicit transactions (bypasses RLS, so RLS becomes pure defence-in-depth). Recommendation: the trigger + SQL-function approach — keeps RLS live as the SRS intends (SEC-04).

---

## 3. UI plan (SRS §8, §17)

**Design tokens** (`tailwind.config.ts` + CSS variables): colours from Table 23/25 verbatim; Inter via `next/font`; type scale from Table 24; card radius/shadow, table header, badge styles from Table 26. Derived shades (hover, focus ring, tinted badge backgrounds) are **Proposed** and listed in the design doc section of the PR for approval.
Accessibility note: white text on gold `#D4AF37` fails contrast; gold buttons use dark emerald text, gold-on-dark-sidebar active items are fine. This is a legibility adjustment, not a colour change.

**Shell:** collapsible sidebar (☰), drawer on mobile, icon rail on tablet (Proposed). Logo block top, "Building Better Tomorrow" footer. Menu rendered from a registry (`src/lib/nav/registry.ts`) filtered by the caller's **view** permissions and `roles.panel`; only menus whose module is `released` appear.

**Top bar (Table 11) in Week 1**
| Element | Week 1 |
|---|---|
| Menu toggle | ✅ |
| Profile menu (name, role, Change Password, Logout) | ✅ |
| Global search | visible, disabled (no searchable modules yet) |
| Notification bell | visible, disabled (NOT module = Week 5) |
| + New Booking | hidden (BKG = Week 2; shows only if role can add bookings) |
| Messages icon | hidden — 🔴 Open Item 10 |
| Date selector | hidden (dashboard-only, Week 5) |
🔵 **D-5** "visible-but-disabled vs hidden" for search/bell is a presentation choice for the Week-1 look review; recommendation as tabled.

**Pages in Week 1** (Table 14 IDs): P01 Login · P02 Change Password · P03 role landing placeholder (greeting + "widgets arrive in Week 5"; RPT-004/005 are Week 5) · P34 Masters · P36 Settings › Roles & Permissions · Users · P41 Settings › Audit Log. Admin menu entries for unbuilt modules are not rendered.

---

## 4. Tooling & environments
- Package manager **pnpm**; Node LTS; Next.js App Router, TypeScript `strict`, ESLint + Prettier.
- Libraries (proposed): `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `react-hook-form` + resolver, Radix primitives + `class-variance-authority`/`tailwind-merge`, `lucide-react` (icon set), `@tanstack/react-query` (client data). Chart library deferred to Week 5.
- Tests: Vitest (+ Testing Library), `supabase test db` (pgTAP) for RLS, Playwright for journeys.
- Local dev: Supabase CLI + Docker (`supabase start`), seeded with the 7 default roles and one test user per role (dev seed only).
- Environments: **local** → **dev/staging (Supabase Free + Netlify or Cloudflare free)** per Plan Table 8 / SRS Option A. 🔵 **T-2** staging host: Netlify (Next.js supported) vs Cloudflare (needs adapter, per-request CPU limits — will matter for Week-3 PDF generation). Recommendation Netlify. Go-live host (Vercel Pro vs DigitalOcean) is Open Item 15, not Week 1.
- Repo host and CI (GitHub Actions or GitLab CI) not specified → 🔵 **T-3**; recommendation GitHub + Actions running lint, typecheck, unit, RLS tests on every push (SRS Table 19 "automated tests on every change").
- Free Supabase pauses after a week idle and has no backups (Plan §8.2): staging data is disposable; a nightly `pg_dump` job is **not** a Week-1 task (SRS §22.4 / Week 6).

---

## 5. Folder architecture (single Next.js app — no monorepo)

```
Signature-CRM/
├─ CLAUDE.md
├─ docs/                          SRS, plan, these planning docs
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                 0001_extensions_helpers.sql … (see DB plan §9)
│  ├─ seed.sql                    reference seeds (ranks, customer sources, roles, modules)
│  ├─ seed.dev.sql                dev-only test users per role
│  └─ tests/                      pgTAP RLS tests
├─ scripts/                       bootstrap-super-admin.ts, gen helpers
├─ src/
│  ├─ app/
│  │  ├─ (public)/login/
│  │  ├─ (auth)/change-password/
│  │  ├─ (app)/                   authenticated shell layout
│  │  │  ├─ layout.tsx            Sidebar + Topbar + session guard
│  │  │  ├─ dashboard/            role landing placeholder
│  │  │  ├─ masters/[type]/
│  │  │  └─ settings/{roles,users,audit-log}/
│  │  └─ api/v1/
│  │     ├─ auth/{login,logout,change-password,me}/route.ts
│  │     ├─ roles/ · roles/[id]/ · roles/[id]/permissions/
│  │     ├─ users/ · users/[id]/{reset-password,deactivate,reactivate,unlock}/
│  │     ├─ audit-logs/
│  │     ├─ masters/[type]/ · masters/[type]/[id]/
│  │     └─ permissions/modules/ (registry for the grid)
│  ├─ components/
│  │  ├─ ui/                      Button, Input, Card, Badge, Table, Dialog, Toast… (Emerald Luxury)
│  │  ├─ layout/                  Sidebar, Topbar, ProfileMenu, MobileDrawer
│  │  └─ features/{auth,roles,users,masters,audit}/
│  ├─ server/                     NEVER imported by client components
│  │  ├─ http/                    handler wrapper, errors, response helpers, zod helpers
│  │  ├─ auth/                    session, lockout, password policy, user-id↔auth mapping
│  │  ├─ permissions/             registry, requirePermission, scope helpers
│  │  ├─ audit/                   audit.write()
│  │  ├─ db/                      supabase clients (user-scoped, service-role)
│  │  └─ services/                users, roles, masters, settings, audit
│  ├─ lib/                        nav registry, constants, formatters (₹, IST dates), cn()
│  ├─ styles/                     globals.css, tokens
│  └─ types/                      database.types.ts (generated), shared DTOs
├─ tests/{unit,e2e}/
├─ .env.example · eslint/prettier/tsconfig/tailwind/playwright/vitest configs
└─ .github/workflows/ci.yml       (if T-3 accepted)
```
Rules: route handlers ≤ ~30 lines (wrap → validate → call service); services own logic; components never call Supabase service-role; `server/` guarded with `import "server-only"`.

---

## 6. Week-1 API (SRS §14, base `/api/v1`)

| Method · Endpoint | Purpose | Who | SRS? |
|---|---|---|---|
| POST `/auth/login` | User ID + password; lockout; audit | Public | ✅ |
| POST `/auth/logout` | End session; audit | All | ✅ |
| POST `/auth/change-password` | Old/new/confirm; clears `must_change_password` | All | ✅ |
| GET `/auth/me` | Profile, role, permissions, menu, session expiry | All | ✅ |
| GET/POST `/roles` | List / create | `settings_roles` | ✅ |
| GET/PATCH/DELETE `/roles/{id}` | Read / rename / remove-if-unused | `settings_roles` | extension |
| PUT `/roles/{id}/permissions` | Save grid + scope + action grants | `settings_roles` edit | ✅ |
| GET/POST `/users` | List / create (temp password) | `settings_users` | ✅ |
| GET/PATCH `/users/{id}` | Read / edit name, role | `settings_users` | extension |
| POST `/users/{id}/reset-password` · `/deactivate` | Reset (forces change) / deactivate | `settings_users` | ✅ |
| POST `/users/{id}/reactivate` · `/unlock` | Reactivate (FR-AUT-004) / clear lock | `settings_users` | extension (reactivate is required by FR-AUT-004; unlock is W1-01) |
| GET `/audit-logs` | Filter + paginate (+ export) | `settings_audit_log` | ✅ |
| GET/POST/PATCH `/masters/{type}` | Master lists | `masters` | ✅ (PATCH extension) |

Not built: `/settings/{commission|targets|incentive|penalty|gateway}` (SET-001..004, 006, 007 — Weeks 3–4).

---

## 7. Requirement → implementation task map

| Req | What the SRS says | Week-1 tasks | Status |
|---|---|---|---|
| **FR-AUT-001** | Login with User ID + password issued by Super Admin | P01 page; `/auth/login`; user-id→auth-email mapping; role-based landing redirect; show/hide password | ✅ build |
| **FR-AUT-002** | Hashed passwords, never shown | Supabase Auth hashing; never return/log passwords; temp password shown once to Super Admin at create/reset | ✅ build (W1-03 on display rules) |
| **FR-AUT-003** | Forced new password on first login / after reset | `must_change_password` flag; pipeline step 3; P02 page; policy ≥8 letters+numbers | ✅ build |
| **FR-AUT-004** | Super Admin resets password, deactivates/reactivates | reset/deactivate/reactivate endpoints + Users UI; session revocation; D-3 guards | ✅ build |
| **FR-AUT-005** | Configurable inactivity timeout; logout any time | sliding-activity cookie, server enforcement, client idle redirect, profile-menu logout, `settings.session_timeout_minutes` | ✅ build; value 🟡 30 min (SRS Proposed) |
| **FR-AUT-006** | Temporary lock after configurable failed attempts | `failed_login_count`, `locked_until`, threshold setting, audit; unlock path | 🟡 threshold 5 (SRS Proposed) · 🔴 duration (W1-01) |
| **FR-AUT-007** | Audit every login/logout/failure and every create/edit/delete/approve | `audit_logs` (append-only), writer helper + trigger, Audit Log viewer P41 (filter, export) | ✅ build; export format 🟡 CSV proposed |
| **FR-AUT-008** | Associate self-registration: login now vs after approval | **None.** No join form, no `pending_approval` status, no approval queue. `createUserAccount()` kept reusable | 🔴 BLOCKED — **OI-12** |
| **FR-ROL-001** | Create roles anytime; not fixed in code | `roles` CRUD UI/API; seeded defaults are data, not code; no role-name branching | ✅ build |
| **FR-ROL-002** | Feature-level V/A/E/D from a permission screen | `permission_modules`, `role_permissions`, grid UI (P36), `PUT /roles/{id}/permissions`, `requirePermission` | ✅ build (D-1, D-4) |
| **FR-ROL-003** | Associate data visibility by role + hierarchy | `data_scope` column, `app.data_scope()`, RLS template, scope tests on Week-1 data. Downline resolution needs `associates` (Week 4) | 🟠 **PARTIAL by design** — foundation only |
| **FR-ROL-004** | Four primary login users each see panel per access | seed Super Admin, Property Advisor, Customer, Investor (+ Management, Accounts, Sales Admin); `roles.panel` routing (D-2); per-role menu tests | ✅ build (W1-08) |
| **FR-ROL-005** | Super Admin creates User ID + Password, ticks access | Users screen: create user (User ID, name, role, temp password); role grid ticks | ✅ build (W1-02, W1-03) |
| **FR-SET-005** | Roles, feature permissions, user creation | = ROL-001/002/005 delivered under Settings › Roles & Permissions · Users | ✅ build |
| **FR-SET-008** | Masters: ranks & codes, payment modes, payment types, customer sources, document types | `ranks`, `master_items`; Masters page P34 (Add/Edit/Deactivate); seeds | ✅ screens · seeds: ranks ✅, customer sources ✅, payment modes/types/document types 🔴 **W1-04** |
| Shell / design (Plan deliverable, SRS §8, §17) | Theme, sidebar, top bar | tokens, base components, layout, nav registry, responsive tests | ✅ build (W1-10 assets) |
| Setup (Plan deliverable) | Repo, test setup, dev + demo sites | init, CI, local Supabase, staging deploy | ✅ build (T-2, T-3) |

---

## 8. Seed data policy
Seed only what the SRS states. **Ranks:** PA Property Advisor (1) · SPA Senior Property Advisor (2) · TM Team Manager (3) · AGM Area Growth Manager (4) · BM Business Manager (5) · RBM Regional Business Manager (6) · ZBM Zonal Business Manager (7) · EBP Executive Business Partner (8) · CBP Crown Business Partner (9) — level/code/name only; % columns exist but stay NULL until Week 4 (SET-001/002; EBP/CBP % are 🔴 OI-5). **Customer sources:** Direct Inquiry, Website, Channel Partner, Reference, Other (FR-CRM-005). **Roles:** Super Admin, Management, Accounts, Sales Admin, Property Advisor, Customer, Investor with Table 9 defaults. **Not seeded:** payment modes, payment types, document types (no values anywhere in SRS).

---

## 9. Open-item & ambiguity register (Week 1)

### 9.1 SRS §20 Open Items that affect Week 1
| # | Item | Impact on Week 1 | Status |
|---|---|---|---|
| **11** | Platform: responsive web or also native app | Whole front-end approach. Plan §2 already lists native app as "Not included"; SRS §19 says "not included unless confirmed". We build responsive web only: cookie sessions, no PWA, no bearer-token API, no push. If native is confirmed later, API stays reusable but auth transport must be extended. | 🔴 **CLIENT DECISION REQUIRED** (confirmation). Native-specific work BLOCKED; responsive web proceeds because the SRS/Plan scope says so. |
| **12** | Associate self-registration: immediate login or after approval | FR-AUT-008 cannot be implemented. Affects `users.status` values (a `pending_approval` state) and the Week-4 Join Form. We add **no** pending state now. | 🔴 **BLOCKED / CLIENT DECISION REQUIRED** — AUT-008 not built |
| **13** | Forgot password: Super Admin reset only, or self-service email/OTP | Self-service needs an email/SMS provider (cost, provider, templates, rate limits) and changes the data model (contact fields required, OTP/reset tokens). We build Super Admin reset only (FR-AUT-004, which *is* confirmed). No "Forgot password" link, no email/OTP, no mail provider integration. | 🔴 **BLOCKED / CLIENT DECISION REQUIRED** for self-service. Admin reset proceeds. |
| 10 | Follow-ups, Customer Sources, Communication menu | Top-bar Messages icon and "Communication" sidebar item omitted. Customer-source *master* values are given in FR-CRM-005 and are seeded. | 🔴 for Messages/Communication · 🟡 Customer Sources master proceeds |
| 15 | Hosting option and domain | Only the staging host matters now (SRS Option A is stated). Production host/domain not needed. | 🟡 informational (T-2) |
| 16 | Expected users / scale | No Week-1 blocker; informs permission caching and rate limiting later. | 🟡 informational |
| 5 | Targets and EBP/CBP direct % | Ranks master has % columns, left NULL; nothing guessed. | 🟡 no Week-1 blocker |
| 8 | Who gets a Sponsor Code | Not touched in Week 1. | n/a |
| 1–4, 6, 7, 9, 14, 17, 18 | Investor, commission, promotion, gateway, migration, refund | Reviewed — no Week-1 impact. | n/a |

### 9.2 Ambiguities found in analysis (not numbered in SRS §20 — need your/client's answer)
| ID | Ambiguity | What we do meanwhile | Status |
|---|---|---|---|
| **W1-01** | FR-AUT-006 says "temporarily locked" but gives **no lock duration**, no rule for resetting the counter, and no statement whether Super Admin can unlock early. | Threshold = 5 (SRS Proposed). Duration stored in `settings.lockout_minutes` with value **PLACEHOLDER – client to confirm**; counter resets on successful login (standard reading); Super Admin unlock endpoint built but behind confirmation. | 🔴 **CLIENT DECISION REQUIRED** |
| **W1-02** | User ID rules: who chooses it, allowed characters, length, case-sensitivity. | Super Admin types it; stored lower-case, unique, `[a-z0-9._-]`, 4–32 chars (**Proposed**). | 🟡 confirm |
| **W1-03** | Temporary password: typed by Super Admin ("sets a temporary password", Table 10) vs system-generated; whether shown once. | Support typed entry plus a "Generate" helper; display once on create/reset, never retrievable afterwards. | 🟡 confirm |
| **W1-04** | Master values for **payment modes, payment types, document types** are not defined anywhere in SRS (only customer sources are). | Build full CRUD screens; seed **nothing** for these three. | 🔴 **CLIENT DECISION REQUIRED** (list needed; blocks seeds, not screens) |
| **W1-05** | Table 9 contains cells outside View/Add/Edit/Delete (Own, Self+downline, Approve, Verify, "Sales / inventory" reports). SRS has no storage design for them. | Proposed D-1 (data_scope + action grants). Report-level subsets deferred to Week 5. | 🔵 needs your approval |
| **W1-06** | Is the Super Admin role editable/deletable? Can the last Super Admin be deactivated? SRS silent. | D-3 protections. | 🔵 needs your approval |
| **W1-07** | Session timeout and lock threshold are "configurable" but no screen exists in the page catalogue (P36–P41). | Stored in `settings`, seeded; **no editing UI** in Week 1. | 🟡 confirm, or approve a small Settings › Security card |
| **W1-08** | Table 9 has one column "Sales Admin / CRM"; Plan test list says "Sales Admin". Defaults for modules not yet built are seeded as configuration. | Seed one role `Sales Admin`; CRM can be created from the UI. | 🟡 confirm |
| **W1-09** | Which top-bar/sidebar items show before their modules exist. | D-5 table above. | 🔵 needs your approval |
| **W1-10** | Logo files, "Building Better Tomorrow" artwork and the UI **mockups** are not in the repo. | Text wordmark placeholder in gold; tokens come from SRS tables so colours are exact; layout built from SRS §8/§17 descriptions. Final assets drop in without code change. | 🔴 **CLIENT INPUT REQUIRED** (Plan: "logo files") |
| **W1-11** | Password policy beyond "min 8, letters+numbers": special characters, history, expiry, new ≠ temporary. | Enforce exactly min 8 + letter + digit, and new ≠ current (needed for "must set a *new* password"). No history/expiry. | 🟡 confirm |
| **W1-12** | Audit-log export format and retention; which fields are visible. | CSV export, no retention limit, show actor/action/entity/time/IP and before→after summary. | 🟡 confirm |
| **W1-13** | Plan lists "Signed SRS" and "user list with roles" as Week-1 client inputs; neither is in the repo. | Dev uses seed users only. First real Super Admin comes from env at bootstrap. | 🔴 **CLIENT INPUT REQUIRED** |
| **W1-14** | Login-page rate limiting (SEC-11) is a security control but its owner week is unspecified (Plan puts security in Week 6). | Account lockout (AUT-006) in Week 1; IP-level throttling deferred to Week 6 unless you move it. | 🟡 confirm |

### 9.3 Technical decisions awaiting approval
D-1 permission extension · D-2 `roles.panel` · D-3 Super Admin protection · D-4 split settings/masters modules · D-5 top-bar placeholders · T-1 audit atomicity approach · T-2 staging host · T-3 repo host + CI.

### 9.5 Finance BRD alignment, Phase 4 (customer portal G12 + advisor own-scope finance G13): PLACEHOLDERS, client to confirm
P4-1 **CD-21 Advisor "own" finance = bookings the Advisor sold** (selling associate on the booking, migration `20270207100000`), evaluated per booking (a customer's other bookings sold by someone else stay hidden); `self_downline` = own + downline (existing `associate_closure`); an unlinked advisor sees nothing; all other scopes fail closed. Default permission seeded: Property Advisor `accounts` view own (emi view own already existed). Read-only; no write path changed · P4-2 **Customer portal "own" = the customer record linked to the login** (`customers.user_id`), derived on the server, never from the request; a login with no linked customer gets 404 / an empty state · P4-3 **Customer Pay Now**: Table 9 "Pay own dues" needs a permission, so the Customer role is seeded `online_payments` view + add, scope own (editable by the Super Admin); `rpc_create_own_gateway_order` re-derives the customer from `auth.uid()`, an order for anything not the caller's own booking is "not found"; FAKE gateway only (no Razorpay call; 3E-E still skipped); the payment type / mode are chosen by the customer from the active masters (CD-4: the masters are empty until the client supplies them, so Pay Now is disabled until then) · P4-4 The customer never sees the selling associate · P4-5 Customer dashboard colour = the worst current EMI colour across live (non-cancelled) EMI bookings; a NULL colour is shown as "Needs a rule" (CD-8), never ranked · P4-6 Pay Now by the portal posts money only through the existing server-verified webhook / fetch path (3E-B); the receipt's "collected by" is the paying customer's login · P4-7 Notifications menu item of BRD Table 12 (Customer) belongs to Phase 3.

### 9.6 Finance BRD alignment, Phase 5 (reports G14 + gateway settings G15): PLACEHOLDERS, client to confirm
P5-1 **Reports permission split** (BRD Table 9 states Reports cells as text): module `reports` released (migration `20270330100000_reports_foundation`); report access = `reports.view` + a per-report special action + `view` on the module the report reads. `report.financial` (Collection, Outstanding, Accounts) -> Management, Accounts; `report.payout` -> Management, Accounts; `report.sales` (Sales & Inventory) -> Management, Sales Admin; Super Admin implicitly all. Advisor ("Own / team") and Investor ("Own") get no reports grant (they keep their own dashboard widgets). Team Performance report is NOT built (no team-performance data defined, FR-RPT-001) · P5-2 **Total Revenue** on the admin dashboard = gross sum of visible payments, refunds shown beside it and NOT netted (no netting rule is defined; CD-2 / CD-11) · P5-3 **Payment Collection** (billed / received / pending / % received) is measured against the explicit EMI schedule (`booking_emi_amounts`); bookings without a schedule are not counted; % is a dash when nothing is billed · P5-4 **Outstanding report** reads `booking_outstanding` (G6): total price is the PLACEHOLDER derivation of CD-2 and a booking without a price shows a dash and is not summed · P5-5 **Accounts report** Net = collected - refunds paid - expenses (plain arithmetic, not a profit rule); refund figures include only what the viewer may see on cancellation cases · P5-6 report row cap 5,000 per export (shared export helper), totals capped at 5,000 rows and say so · P5-7 **Test Connection** is a LOCAL adapter self-check (no network, never Razorpay; real Razorpay stays 3E-E); it fails honestly when no adapter / the real adapter is selected; audited as `gateway.connection_tested`; keys are never stored in the database or browser, the page shows only set / not set per environment variable · P5-8 **Reconcile** (PGW-005): a note-only, append-only record (`pg_reconciliations`, action `payment.reconcile`, audit `pg.reconciled`); it changes no status and posts no money; allowed for any attempted order (not `created`); one per transaction; "what reconciliation resolves" (e.g. a needs_review case) is still client-blocked (CD-17 / CD-23).

### 9.6 Finance BRD alignment, Phase 2-3 (expense lifecycle, outstanding, penalty, reversal, full-pay due, completion, notifications): PLACEHOLDERS, client to confirm
Every value below is stored in `settings` (rows with `is_placeholder = true`, description starting "PLACEHOLDER – client to confirm") or is a labelled rule in its migration. None is a confirmed business rule. Migrations: `20270314100000_expense_lifecycle`, `20270321100000_payment_reversal`, `20270328100000_late_penalty`, `20270404100000_full_payment_dues`, `20270411100000_booking_outstanding`, `20270418100000_booking_completion`, `20270425100000_notifications`.
P2-1 **G5 expense lifecycle (CD-16a/b/c/d).** "Delete" = soft VOID (reason 3 to 500 chars, final, never a hard delete, excluded from project totals); Edit changes head / amount / date / description only; new fields: expense date (defaults to today, not future) and description (optional, 500). Grants: Accounts `expenses.edit` yes, `expenses.delete` (void) NO (Super Admin only).
P2-2 **G6 total price + outstanding (CD-2).** `finance.total_price_basis` = `area_x_rate_minus_discount` (plot area x booking rate - discount; alternative `rate_minus_discount`); NULL ("Price not set") when an input is missing. Outstanding = price - payments (net of reversals) + late penalties; derived by the view `booking_outstanding`, never stored. Overdue = next due date passed with money still owed.
P2-3 **Ledger balance (CD-19).** Running balance = cumulative (debit - credit); payment = credit, reversal / refund / penalty = debit; a negative balance means net paid.
P2-4 **G7 late penalty (CD-9).** `finance.penalty_enabled` = false, `finance.penalty_rule_type` = flat, `finance.penalty_value` = 0, `finance.penalty_grace_days` = 0. One penalty per late instalment, charged once by the daily EMI check only when enabled, as a ledger debit (system rows have no human poster: `ledger_entries.posted_by` is now nullable). Settings page permission: new module `settings_penalty` (Super Admin only by default).
P2-5 **G8 payment reversal (CD-11).** Action `payment.reverse` (Accounts by default, Super Admin implicit); reason required; one reversal per payment; final; gateway payments and payments of cancelled bookings cannot be reversed here (gateway refund = CD-17). The payment, its ledger credit and receipt are untouched; the receipt is marked reversed by the link. Reversed payments stop counting for EMI instalments, paid totals and the cancellation refund basis.
P2-6 **G9 full-payment due.** `finance.full_payment_due_days` = 30 after confirmation; existing booked full-plan bookings are backfilled from their own `booked_at`.
P2-7 **G10 completion.** `finance.completion_requires_zero_outstanding` = true; allowed with `bookings.edit` + scope all; booking becomes `completed` (final) and the plot becomes `sold`.
P2-8 **G11 notification recipients.** Payment received -> customer; EMI missed (Orange / Yellow / Red) -> customer + introducing associate + selling associate; Red approval needed -> holders of `emi_red.approve` + Super Admin; Red decision / plot released -> parties; online payment failed -> customer + initiator; payout status -> the associate. Notifications are created by database triggers inside the event transaction. `pg_cron` stays OFF (docs/PG_CRON_ACTIVATION_NOTE.md).

### 9.7 Receipt layout v2 (client-supplied SwapnaBhoomi Township layouts; CD-5 layout / logo / signature)
R-1 **Two layouts.** First non-reversed payment of a booking -> BOOKING AMOUNT RECEIPT (A4 landscape); every later payment (EMI / part / balance / full & final) and every v1 snapshot -> MONEY RECEIPT (A4 portrait). Renderer `src/server/receipts/pdf.ts`; still a pure, deterministic function of the immutable snapshot. · R-2 **Snapshot v2** (migration `20270502100000_receipt_layout_v2`): adds `receipt_kind`, `customer_phone`, `payment_type_code`, `payment_mode_code`, `total_price` (CD-2 placeholder basis), `paid_before`, `paid_to_date`, `outstanding` (booking_outstanding rule, frozen at issue time), `emi_seq`, `emi_count`. Stored receipts keep their v1 snapshot and their already-stored PDF. · R-3 **`app.post_payment`** now inserts the EMI allocation before issuing the receipt (same transaction; over-allocation still rolls everything back) so the receipt can print "EMI Number n / N". · R-4 **Placeholders:** "Customer ID" = `CUST-` + first 8 hex characters of the customer id (no customer code column); "Remarks" = collected by / associate (no remarks column); cheque "Dated" = payment date (no instrument date column); Payment Status always "Approved" (only posted payments get receipts). · R-5 **Assets** in `src/server/receipts/assets/` (logo / icon / palms cropped from the client's reference image; Noto Sans, SIL OFL), traced into the API routes by `next.config.ts`. The rupee sign is drawn from the Noto outlines (the fontkit subset embedder corrupts these fonts); Indic scripts still print "?" (no shaping).

### 9.4 Finance BRD alignment, Phase 0-1 (technical choices, no client rule invented)
E-1 list exports are Excel (.xlsx) and PDF only, capped at 5,000 rows per file (the file says when the cap was hit) · E-2 PDFs print amounts as "INR" (no rupee glyph, same limitation as the receipt PDF) · E-3 the Refunds page date filter is the Cancel & Release date; the Expenses date filter is the recorded-on date (there is no expense date field until CD-16b) · E-4 the Generate Receipt worklist looks at the 500 newest payments · E-5 the EMI due-date filter still resolves its booking set before paging (all other EMI filters run in SQL) · E-6 new audit action `export.generated` lives in the new registry `app.audit_actions`: future migrations add actions with one `insert`, never by re-creating `app.write_audit`.

---

## 10. Implementation order inside Week 1

| Step | Work | Gate |
|---|---|---|
| M0 | Init repo, tooling, CI, env template, local Supabase, staging project | `pnpm lint/typecheck/test` green in CI |
| M1 | Migrations 0001–0006 (extensions, helpers, roles/modules/permissions, users, ranks/masters/settings, audit) + seeds + pgTAP skeleton | `supabase db reset` clean; RLS tests run |
| M2 | Design tokens, base UI components, layout shell, nav registry (static data) | visual review at 375/768/1280 |
| M3 | Auth core: login, session, lockout, forced change, logout, timeout, `/auth/me`, bootstrap script | AUT-001/002/003/005/006 tests |
| M4 | Permission middleware + `requirePermission`, role-based nav, `roles.panel` landing | role-matrix test |
| M5 | Roles & Permissions screen + API | ROL-001/002/004 tests |
| M6 | Users screen + API (create, reset, deactivate, reactivate, unlock) | AUT-004, ROL-005 tests |
| M7 | Masters (5 types) + audit log viewer | SET-008, AUT-007 tests |
| M8 | Hardening: RLS test pass for 7 roles, Playwright journeys, a11y/responsive pass, staging deploy, demo script + test report | Week-1 exit checklist |

---

## 11. Testing strategy (Plan Table 4, Week-1 subset)
- **Unit:** password policy, user-id normalisation, lockout state machine, session-expiry calc, permission evaluation, nav filtering.
- **RLS / role-data-access (pgTAP):** for each of the 7 seeded roles — allowed/denied on `users`, `roles`, `role_permissions`, `masters`, `settings`, `audit_logs`; `audit_logs` UPDATE/DELETE denied for everyone including Super Admin; deactivated and locked users denied.
- **API/permission tests:** every route × (no session, wrong role, right role, must-change-password).
- **Journey (Playwright):** login → forced password change → dashboard → inactivity timeout → logout; lockout after N failures; Super Admin creates role + user, new user logs in and sees only permitted menus.
- **Responsive:** shell and login at 375 / 768 / 1280.
- **Regression:** CI on every push; nothing from Week 1 may break in later weeks.
- **Weekly review pack:** demo script, tests run/passed, open bugs by Plan Table 5 level.

## 12. Risks
| Risk | Mitigation |
|---|---|
| Lockout bypass via direct Supabase Auth calls | Unguessable per-user auth email (§2.1); lock re-checked server-side on every request |
| Supabase Free pausing / project limits during dev | Dev seed reproducible from migrations; verify free-tier project count before creating dev + staging |
| Staging (Netlify/Cloudflare) vs production (Vercel/DO) runtime drift | Keep server code platform-neutral; decide production host at OI-15 before Week 3 PDF work |
| Permission model too rigid or too loose for later weeks | D-1/D-2 chosen to make Week 2–5 additions data-only (new module rows, new action keys), not schema changes |
| Mockups not available | Tokens exact from SRS; request mockups/logo before the M2 visual review |
