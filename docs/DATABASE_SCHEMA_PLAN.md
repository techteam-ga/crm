# SIGNATURE — Database Schema Plan (Week 1 foundation)

Status: **DRAFT — awaiting approval. No migrations written.**
Basis: SRS v1.2 §13.3 (Figures 17–18, Table 20), §6, §7, §9.9, §9.17–9.18, §16. Decision IDs (D-x, T-x, W1-xx, OI-xx) refer to `IMPLEMENTATION_PLAN.md`.

## 1. Principles

1. **Create only what Week 1 uses; design it so Weeks 2–5 need INSERTs, not ALTERs.** Adding a *new* table in Week N is not a wasteful migration. Altering a populated Week-1 table is. So the Week-1 tables carry the forward-compatible columns (ranks %, `data_scope`, `meta jsonb`, polymorphic audit entity) and later tables simply point at them.
2. Postgres, Supabase. `uuid` PKs (`gen_random_uuid()`), `timestamptz`, `created_at`/`updated_at` (trigger), snake_case. Case-insensitive text via `citext`. Enumerations as `text` + `CHECK` (a CHECK is cheaper to change than a Postgres enum).
3. **RLS enabled on every table in the same migration that creates it. Default deny** (SEC-04).
4. **No hard deletes** of users, roles, masters, ranks — `is_active` / `status`. FKs are `ON DELETE RESTRICT`.
5. **Nothing business-numeric is hard-coded**: percentages, thresholds and timeouts live in `ranks`/`settings` (FR-COM-001, NFR Scalability).
6. Money (from Week 3): `numeric(14,2)`; never float. Dates shown in Asia/Kolkata; stored UTC.
7. Only values stated in the SRS are seeded. Anything else is empty or flagged `is_placeholder`.

## 2. Week-1 tables at a glance

| # | Table | Purpose | SRS anchor | Req |
|---|---|---|---|---|
| 1 | `permission_modules` | Registry of permissionable modules | Table 9, Table 20 `role_permissions.module` | ROL-002 |
| 2 | `permission_actions` | Registry of special actions (approve/verify…) — **D-1** | Table 9 non-CRUD cells | ROL-002 |
| 3 | `roles` | Dynamic roles | Table 20 `roles`; FR-ROL-001 | ROL-001, 004 |
| 4 | `role_permissions` | module × View/Add/Edit/Delete + data scope | Table 20; FR-ROL-002/003 | ROL-002, 003 |
| 5 | `role_action_grants` | role ↔ special action — **D-1** | Table 9 | ROL-002 |
| 6 | `users` | Login profile, status, lock state | Table 20 `users` | AUT-001..006, ROL-005 |
| 7 | `ranks` | 9-rank ladder (master) | Table 7, Table 20 `ranks` | SET-008 |
| 8 | `master_types` | Registry of simple master lists | Table 20 `masters` | SET-008 |
| 9 | `master_items` | Items of payment modes/types, customer sources, document types | FR-SET-008, FR-CRM-005 | SET-008 |
| 10 | `settings` | key/value config | Table 20 `settings` | AUT-005/006 (values) |
| 11 | `audit_logs` | Append-only audit trail | Table 20 `audit_logs`; FR-AUT-007; SEC-09 | AUT-007 |

Deviations from Table 20 (all additive): `permission_modules`, `permission_actions`, `role_action_grants`, `master_types` are new; Table 20's single `masters` becomes `master_types` + `master_items`; `ranks` is its own table exactly as Table 20 lists it.
`notifications` (Table 20) is **not** created now — NOT module is Week 5 and nothing references it yet.

## 3. Column definitions

### 3.1 `permission_modules`
| Column | Type | Notes |
|---|---|---|
| `key` | text PK | e.g. `plots`, `bookings`, `customers`, `accounts`, `emi`, `associates`, `commission_payout`, `career`, `investors`, `reports`, `masters`, `settings_roles`, `settings_users`, `settings_audit_log`, `online_payments`, `notifications` |
| `label` | text | Shown in the grid |
| `sort_order` | int | |
| `released` | boolean default false | Grid + sidebar show only released modules; flipped to true by the migration of the week that ships the module |

Seeded with all Table 9 modules (D-4 splits "Settings & Masters"). 🔴/🔵 module granularity pending D-4.

### 3.2 `permission_actions`
`key text PK` (e.g. `emi_red.approve`, `payout.verify`, `payout.approve`, `promotion.approve`, `investment.verify`, `payment.reconcile`), `module_key → permission_modules`, `label`. Seeded from Table 9 wording ("Approve", "Verify / Approve", "View + reconcile").

### 3.3 `roles`
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `name` | citext UNIQUE NOT NULL | |
| `description` | text | |
| `panel` | text NOT NULL CHECK in (`admin`,`advisor`,`customer`,`investor`) | **D-2**: which shell/menu the role lands in |
| `is_system` | boolean default false | **D-3**: true only for Super Admin — undeletable, grants locked |
| `is_active` | boolean default true | |
| `created_by` | uuid → users | nullable for seed |
| `created_at`, `updated_at` | timestamptz | |

### 3.4 `role_permissions`
`role_id → roles`, `module_key → permission_modules`, `can_view`, `can_add`, `can_edit`, `can_delete` (boolean default false), `data_scope` text NOT NULL default `'all'` CHECK in (`all`,`own`,`self_downline`). PK `(role_id, module_key)`. Constraint: add/edit/delete imply view (CHECK). ON DELETE CASCADE from role is **not** used — roles in use cannot be deleted; a deleted-unused role's grants are removed by the service in one SQL function.
`data_scope` meaning: `all` = every row the module exposes; `own` = rows owned/created by or assigned to the user (customer, investor, advisor-own); `self_downline` = own + hierarchy descendants (FR-ROL-003; resolution function arrives with `associates`, Week 4).

### 3.5 `role_action_grants`
`role_id → roles`, `action_key → permission_actions`, PK both. (D-1)

### 3.6 `users`
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK **= `auth.users.id`** FK `ON DELETE RESTRICT` | one identity, no mapping table |
| `user_id` | citext UNIQUE NOT NULL | login ID; CHECK `^[a-z0-9._-]{4,32}$` (W1-02) |
| `full_name` | text NOT NULL | |
| `role_id` | uuid → roles NOT NULL | Table 20: user → role N:1 |
| `status` | text NOT NULL default `'active'` CHECK in (`active`,`inactive`) | FR-AUT-004. **No `pending_approval`** — OI-12 |
| `must_change_password` | boolean NOT NULL default true | FR-AUT-003 |
| `failed_login_count` | int NOT NULL default 0 | FR-AUT-006 |
| `last_failed_login_at` | timestamptz | |
| `locked_until` | timestamptz | null = not locked |
| `last_login_at` | timestamptz | |
| `password_changed_at` | timestamptz | |
| `created_by` / `deactivated_by` | uuid → users | |
| `deactivated_at` | timestamptz | |
| `created_at`, `updated_at` | timestamptz | |

Deliberately **absent**: email, phone (OI-13 may require them — a nullable `ADD COLUMN` later is non-breaking), any associate/customer/investor link (later tables carry `user_id → users.id`, e.g. `associates.user_id`, `customers.user_id`), password anything (Supabase Auth owns hashes — FR-AUT-002).
The Supabase auth email is derived `<users.id>@users.signature.invalid`; not stored.
Constraint: exactly one non-deactivatable guard for the last active Super Admin is enforced in the service + a deferred trigger (D-3).

### 3.7 `ranks`
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `level` | smallint UNIQUE NOT NULL | 1–9 from Table 7 (NFR: more ranks addable without code change) |
| `code` | citext UNIQUE NOT NULL | PA…CBP |
| `name` | text NOT NULL | |
| `direct_pct` | numeric(5,2) NULL | Week 4 (SET-001). EBP/CBP 🔴 OI-5 |
| `leadership_pct` | numeric(5,2) NULL | Week 4 (SET-002) |
| `review_period_months` | smallint NULL | Week 4 (SET-003). Table 7: 6 for 1–7, annual for 8–9 |
| `is_active` | boolean default true | |
| `created_at`, `updated_at` | timestamptz | |

Week 1 seeds level/code/name only. `rank_criteria`, `rank_history`, `associates.rank_id` arrive in Week 4 and reference this table.

### 3.7 `master_types` / `master_items`
`master_types(key text PK, label, is_system boolean)` seeded: `payment_mode`, `payment_type`, `customer_source`, `document_type`. (Ranks are *not* here; they have their own table.)
`master_items`: `id uuid PK`, `master_type → master_types`, `label text NOT NULL`, `code text NULL`, `sort_order int default 0`, `is_active boolean default true`, `meta jsonb NOT NULL default '{}'` (room for per-type attributes — e.g. a document type's "required for KYC" — without ALTER), timestamps. UNIQUE `(master_type, lower(label))`.
Later tables reference `master_items(id)`: `customers.source_id`, `payments.mode_id`, `payments.type_id`, `customer_documents.doc_type_id`. A trigger/app check ensures the referenced item has the right `master_type`.
Seeds: `customer_source` = Direct Inquiry, Website, Channel Partner, Reference, Other. **Nothing** for payment_mode, payment_type, document_type (🔴 W1-04).

### 3.8 `settings`
`key text PK`, `value jsonb NOT NULL`, `group text`, `description text`, `is_placeholder boolean default false` (value awaiting client confirmation), `updated_by → users`, `updated_at`.
Week-1 keys:
| Key | Seed | Source | Status |
|---|---|---|---|
| `security.session_timeout_minutes` | 30 | Table 10 (Proposed) | 🟡 confirm |
| `security.max_failed_logins` | 5 | Table 10 (Proposed) | 🟡 confirm |
| `security.lockout_minutes` | **15, `is_placeholder = true`** | none in SRS | 🔴 W1-01 — dev/staging only; must be confirmed before go-live |
| `security.password_min_length` | 8 | Table 10 | 🟡 |
Later weeks INSERT keys (commission, incentive, sponsor %, penalty, gateway) — no schema change.

### 3.9 `audit_logs`
| Column | Type | Notes |
|---|---|---|
| `id` | bigint identity PK | monotonic ordering |
| `occurred_at` | timestamptz default now() | |
| `actor_id` | uuid → users NULL | null for failed login on unknown ID / system jobs |
| `actor_login` | text | snapshot of the User ID typed/used (needed for failed attempts) |
| `action` | text NOT NULL | dotted: `auth.login`, `auth.login_failed`, `auth.locked`, `auth.logout`, `auth.session_timeout`, `auth.password_changed`, `user.created`, `user.updated`, `user.password_reset`, `user.deactivated`, `user.reactivated`, `user.unlocked`, `role.created|updated|deleted`, `role.permissions_updated`, `master.created|updated|deactivated`, `setting.updated` … (later weeks add `payment.*`, `emi.red_approved` …) |
| `entity_type` / `entity_id` | text / text | polymorphic so later modules need no ALTER |
| `outcome` | text CHECK in (`success`,`failure`) | |
| `before` / `after` | jsonb | changed fields only; passwords, tokens, hashes are redacted by the writer |
| `ip` | inet | |
| `user_agent` | text | |
| `request_id` | text | |

Indexes: `(occurred_at DESC)`, `(actor_id, occurred_at DESC)`, `(entity_type, entity_id)`, `(action, occurred_at DESC)`.
**Append-only:** `REVOKE UPDATE, DELETE`, no UPDATE/DELETE policy, and a `BEFORE UPDATE OR DELETE` trigger that raises — applies to every role including service role usage in app code (SEC-09, SEC-13). Retention/archival 🟡 W1-12.

## 4. Relationships (Week 1)

```
auth.users 1─1 users ─N─1 roles 1─N role_permissions N─1 permission_modules
                │                  1─N role_action_grants N─1 permission_actions N─1 permission_modules
                └─(created_by, actor_id)─ audit_logs
ranks            (standalone master)
master_types 1─N master_items
settings         (standalone)
```

## 5. Helper functions (schema `app`, `SECURITY DEFINER`, `search_path = ''`)
| Function | Returns | Use |
|---|---|---|
| `app.current_user_row()` | `users` row for `auth.uid()` | single source for status/role |
| `app.is_active()` | boolean | status active and not locked |
| `app.has_permission(module text, action text)` | boolean | action ∈ view/add/edit/delete; reads `role_permissions` |
| `app.data_scope(module text)` | text | `all`/`own`/`self_downline`/NULL |
| `app.has_action(action_key text)` | boolean | special actions |
| `app.touch_updated_at()` | trigger | |
| `app.audit_row_change()` | trigger | writes `audit_logs` when `auth.uid()` is not null (T-1); service-role writes are audited explicitly by the server |
| `app.deny_audit_mutation()` | trigger | append-only guard |
| `app.replace_role_permissions(role_id, grid jsonb, actions text[])` | void | atomic grid save (D-1/T-1) |
Week 4 adds `app.visible_associate_ids()` (self + downline) behind `data_scope = self_downline`; Week-1 RLS tests use the stubbed form so the pattern is already proven.

## 6. RLS policy matrix (Week 1)
`A` = `app.is_active()`; perms via `app.has_permission`. "Server" = service-role only (no policy for end users).

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `users` | own row · or `settings_users`.view | `settings_users`.add (creation also needs Auth admin → server) | own row limited to non-privileged cols via server · or `settings_users`.edit | none (deactivate only) |
| `roles` | own role · or `settings_roles`.view | `settings_roles`.add | `settings_roles`.edit and not `is_system` | `settings_roles`.delete, not `is_system`, no users |
| `role_permissions`, `role_action_grants` | own role's rows · or `settings_roles`.view | via `app.replace_role_permissions` (needs `settings_roles`.edit; not on system role) | same | same |
| `permission_modules`, `permission_actions` | any active user | none (migrations only) | none | none |
| `ranks`, `master_types`, `master_items` | any active user (lookup data) | `masters`.add | `masters`.edit | none (deactivate) |
| `settings` | `settings_users`/`settings_roles` view, or server | server | server (Week 4 screens add permission-gated policy) | none |
| `audit_logs` | `settings_audit_log`.view | server only | **nobody** | **nobody** |

Every policy additionally requires `A`. Customers/Investors/Advisors get no Week-1 table beyond own `users` row, own role grants and lookup lists — this is what the Week-1 "sees only own data" test asserts.

## 7. Seeds
**Reference seeds (all environments):** `permission_modules`, `permission_actions`, `master_types`, 9 `ranks`, 5 `customer_source` items, `settings` (§3.8), 7 roles with Table 9 defaults:

| Role | `panel` | Notes |
|---|---|---|
| Super Admin | admin | `is_system`; Full on every module + all actions |
| Management | admin | View on most, Full Reports, `payout.approve`, `promotion.approve` |
| Accounts | admin | Full Accounts/EMI, View elsewhere per Table 9, `payout.verify/approve`, `payment.reconcile` |
| Sales Admin | admin | Full Plots/Bookings/Customers per Table 9 (W1-08) |
| Property Advisor | advisor | `data_scope` own / self_downline per Table 9 |
| Customer | customer | own scopes |
| Investor | investor | own scopes |

Defaults are Table 9 (labelled "Derived; editable") entered as data — Super Admin can change every cell except on the protected role.
**Dev-only seed (`seed.dev.sql`):** one user per role with a known temp password and `must_change_password = true`. Never applied to staging-with-client-data or production.
**Bootstrap:** `scripts/bootstrap-super-admin` creates the first real Super Admin from env.

## 8. Reserved for later weeks (NOT created now)
Shows how each future table attaches without altering Week-1 tables.

| Week | Tables (SRS Table 20) | Attach point to Week-1 |
|---|---|---|
| 2 | `projects`, `plots`, `customers`, `customer_documents`, `nominees`, `bookings` | `customers.source_id → master_items`, `customer_documents.doc_type_id → master_items`, `customers.user_id → users`, `created_by → users`; `permission_modules.released = true` for plots/bookings/customers |
| 3 | `emi_instalments`, `emi_red_approvals`, `payments`, `receipts`, `ledger_entries`, `pg_transactions`, `refunds`, `project_expenses` | `payments.mode_id/type_id → master_items`; `emi_red_approvals.decided_by → users`; `emi.red_approve` action already seeded |
| 4 | `associates`, `rank_history`, `rank_criteria`, `commissions`, `incentives`, `payouts` | `associates.user_id → users`, `associates.rank_id → ranks`, `associates.upline_id → associates`; ranks % columns populated; `app.visible_associate_ids()`; `settings` keys |
| 5 | `investors`, `investments`, `notifications` | `investors.user_id → users`; `notifications.user_id → users`; `investment.verify` action seeded |
| 6 | — | backup jobs, security hardening, rate-limit store if IP throttling is added (W1-14) |

**Known possible ALTERs on Week-1 tables (honest list):** `users.status` CHECK if OI-12 adds `pending_approval`; nullable contact columns / reset-token table if OI-13 becomes self-service; nothing else foreseen.

## 9. Migration plan (Supabase CLI, forward-only)
| File | Content |
|---|---|
| `0001_extensions_and_helpers.sql` | `citext`, `pgcrypto`; schema `app`; `touch_updated_at` |
| `0002_access_core.sql` | `permission_modules`, `permission_actions`, `roles`, `role_permissions`, `role_action_grants` + RLS |
| `0003_users.sql` | `users` + constraints, last-Super-Admin guard + RLS |
| `0004_helper_functions.sql` | `app.current_user_row/is_active/has_permission/data_scope/has_action`, `replace_role_permissions` |
| `0005_masters_settings.sql` | `ranks`, `master_types`, `master_items`, `settings` + RLS |
| `0006_audit.sql` | `audit_logs`, indexes, append-only guard, row-change trigger attached to audited tables + RLS |
| `seed.sql` | reference seeds (§7) |
| `tests/*.sql` | pgTAP: RLS per role, append-only, last-Super-Admin guard, permission helpers |
Types regenerated into `src/types/database.types.ts` after each migration.

## 10. Items that would change this plan
- **D-1 / D-2 / D-4** rejected → drop `role_action_grants`/`permission_actions` (or change `data_scope`), drop `roles.panel`, merge settings/masters modules.
- **W1-04** answered → INSERT seed rows only.
- **OI-12 / OI-13** answered → the two ALTERs listed in §8.
- **T-1** switched to Drizzle/transactions → triggers `app.audit_row_change` removed; audit written in the service transaction.
