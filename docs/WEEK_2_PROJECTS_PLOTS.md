# Week 2 — Milestone 5: Projects & Plot Inventory

Status: **CODE COMPLETE for this milestone. NOT validated on a real Supabase stack** (Docker unavailable; PGlite only — see §9). Customers, KYC, Booking, Payments and everything later are **not** started.
Sources: SRS v1.2 §9.1 (FR-PLT-001..007), §8 (site map, Table 12/14 pages P04–P07), §13.3 / Table 20, §14 (Projects & plots API), Table 9 & 25, Plan §4.2.

## 1. SRS requirement mapping
| Requirement | Implementation | Notes |
|---|---|---|
| FR-PLT-001 Project-wise plot inventory: Plot No., Size, Area, Rate, Facing, Corner flag, Premium Charges | `plots` table; Plot List, Add/Edit plot dialogs | Units/bases undefined by SRS — see §8 |
| FR-PLT-002 Status: Available, Reserved, Booked, Sold, Blocked, Cancelled | `plots.status` CHECK + central rules (§5); coloured badges/tiles (Table 25) | Only Available ⇄ Blocked reachable now |
| FR-PLT-003 Interactive layout; click shows plot (and booking/customer) details per permission | Plot Layout: tiles → details dialog → "Open Plot" | Booking/customer details do not exist yet (later milestones) |
| FR-PLT-004 Project List screen to add/edit projects before plots | `/projects`, `/projects/[id]`, Add/Edit/Delete | Delete allowed only while empty |
| FR-PLT-005 Layout filtered by status (colour-coded) and project | project picker + status filter chips | |
| FR-PLT-006 Authorised user can mark a plot Blocked | Block / Unblock (needs Edit) | seeded transition rules |
| FR-PLT-007 Properties listed by Super Admin; Advisors/Investors view per access | `plots` module grants (Table 9 defaults): Advisor/Investor/Management/Accounts View, Sales Admin Full, Customer none | |
| Plan §4.2 "plot status board"; P07 / FR-RPT-003 basis | `/plots/status-board` per-project counts for every status | Export not built; "booked / not booked / cancelled" aggregation not defined — all six statuses shown |
| Table 14 "Export" buttons (P05, P07) | **Not built** | Excel/PDF export belongs with reports (Week 5) |
| P06 "Reserve", "Book" buttons | **Not built** | Booking milestone |

## 2. Schema (migration `20261004100000_projects_plots.sql`)
**projects** — `id uuid pk`, `name text` (trimmed, 1–120), `location text null` (trimmed, 1–200), `created_by/updated_by → users`, `created_at/updated_at`. Unique index `(lower(name), lower(coalesce(location,'')))` (**assumption** §8). No status column (the SRS defines none).
**plots** — `id`, `project_id → projects (restrict)`, `plot_no text` (trimmed, 1–30), `size text null`, `area numeric(12,2) null (>0)`, `rate numeric(14,2) null (≥0)`, `facing text null`, `is_corner boolean default false`, `premium numeric(14,2) null (≥0)`, `status text default 'available'` CHECK in the six statuses, audit/timestamps columns. Unique index `(project_id, lower(plot_no))` (plot numbers unique **within a project**); index `(project_id, status)`.
**plot_status_transitions** — `(from_status, to_status, via)` PK + `srs_ref`; seeded `available→blocked` and `blocked→available` with `via='manual'`.
**project_plot_status_counts** — `security_invoker` view (per project and status, includes empty projects); the caller's RLS applies.
Triggers: `plots_a_guard` (status/immutability rules), `*_touch`, `*_stamp` (created_by/updated_by from the JWT), `*_audit`. The `plots` permission module is marked released (migration + seed).
No payment, EMI, commission, investor, customer or booking object exists.

## 3. Plot status model (central, server-enforced)
- One authority: table `plot_status_transitions` read by trigger `app.plots_guard`; TypeScript mirrors it in `src/lib/plots.ts` (`MANUAL_TRANSITIONS`) and a test asserts the two agree.
- **Insert:** a new plot is always `available` (for every caller, including service role).
- **Update:** a status change is allowed only if a row exists for `(from, to, via)`. `via` is `manual` unless a trusted database function sets the transaction setting `app.plot_status_via`. Week 2 has no such function.
- **Manual (Week 2):** `available ⇄ blocked` only. `reserved`, `booked`, `sold`, `cancelled` are **unreachable** by hand; the API `status` field accepts only `available|blocked` (zod) and the database refuses the rest even for the service role.
- **Preparing Booking:** a later migration adds rows such as `('available','reserved','booking')` and implements the workflow in `SECURITY DEFINER` functions that set `app.plot_status_via='booking'`; manual access stays unchanged (a test proves a future `booking` rule does not widen manual access).
- `project_id` of a plot is immutable.

## 4. RLS model (default deny)
All three tables have RLS enabled; `anon` has no privileges.
| Operation | Rule |
|---|---|
| projects / plots SELECT | `has_permission('plots','view')` AND `data_scope('plots') = 'all'` |
| INSERT | `has_permission('plots','add')` AND scope `all` |
| UPDATE (incl. block/unblock) | `has_permission('plots','edit')` AND scope `all` |
| projects DELETE | `has_permission('plots','delete')` AND scope `all`; FK restrict ⇒ only empty projects |
| plots DELETE | **no policy and no privilege** (inventory history is kept) |
| plot_status_transitions | read for any active user; no writes |
Projects/plots have no owner column, so any scope other than `all` (`own`, `self_downline`) **fails closed (sees nothing)** — no associate hierarchy is evaluated or faked. Inactive/locked users and users of an inactive role see nothing (every helper requires `app.is_active()`). Super Admin keeps implicit protected access. Delegated administrators cannot grant plot permissions, scopes or actions they do not hold (existing escalation rules; tests added for the `plots` module).

## 5. Permissions
Module `plots` (Table 9 "Plot Inventory & Layout", covers both Projects and Plots): View, Add, Edit, Delete. Block/Unblock = Edit; project delete = Delete; no new special actions. Seeded defaults (Table 9): Super Admin full (implicit), Sales Admin Full, Management/Accounts/Property Advisor/Investor View, Customer none.
Menus: Projects and Plots appear for roles that can view `plots` in the admin, advisor or investor panel (SRS Table 12); never for the customer panel.

## 6. API (`/api/v1`) — every endpoint: same-origin → session → active user/role → forced-password-change gate → module/action permission → zod validation → RLS
| Method · path | Permission | Notes |
|---|---|---|
| GET `/projects` | plots view | projects + plot counts |
| POST `/projects` | plots add | `{name, location?}` |
| GET `/projects/{id}` | view | |
| PATCH `/projects/{id}` | edit | allow-listed `name`, `location` |
| DELETE `/projects/{id}` | delete | 409 `PROJECT_HAS_PLOTS` if it has plots |
| GET `/projects/{id}/plots` | view | filters `q`, `status`, `corner`, `page` (50/page, natural order) |
| POST `/projects/{id}/plots` | add | SRS fields only; never accepts `status` |
| GET `/projects/{id}/layout` | view | every plot of the project (paged past PostgREST's 1000-row cap, ceiling 5000) |
| GET `/plots/{id}` | view | + project name |
| PATCH `/plots/{id}` | edit | attributes and/or `status` ∈ {`available`,`blocked`}; illegal transitions → 422 `INVALID_STATUS_TRANSITION` |
| GET `/plots/status-board` | view | per-project and total counts for all statuses |
There is no DELETE for plots. Malformed ids are 404; unknown fields are stripped; a duplicate plot number is 409 `DUPLICATE_PLOT`, a duplicate project 409 `DUPLICATE_PROJECT`.

## 7. Audit
Row-change triggers (resource naming): `projects.created|updated|deleted`, `plots.created|updated` (status changes appear as `plots.updated` with before/after `status`). No `plots.deleted` exists because deletion is not possible. Metadata is column values only (no secrets). Writes with no JWT subject (service role) are not trigger-audited, as in Week 1.

## 8. Unresolved SRS questions and assumptions (see also CLIENT_DECISIONS_REQUIRED.md)
1. **Size vs Area:** both are listed; no definition. `size` stored as free text, `area` as a positive number. Units are unknown (no unit shown).
2. **Rate and Premium Charges:** basis (per sq ft? total?) and premium type (amount or %) undefined; stored as non-negative 2-decimal numbers, no currency symbol shown. Rate is optional (the booking captures rate and discount per booking, FR-BKG-003).
3. **Facing:** allowed values undefined; free text (a master list could replace it later).
4. **Mandatory fields:** SRS does not say which plot attributes are required; only plot number is required.
5. **Project fields:** only name and location exist in Table 20. No project code, description, status, total area, banner image. **Project status handling is therefore not built** — please say if a project needs a status (e.g. active/closed).
6. **Project duplicates (assumption):** same name + location rejected; confirm.
7. **Project delete (interpretation):** SRS lists a Delete button; implemented as hard delete allowed only when the project has no plots. Confirm vs. soft-delete/closing.
8. **Plot delete:** not in the Plot List button set (P05) although Table 9 says "Full"; not provided.
9. **Cancelled status:** FR-CAN-001 says a cancelled plot "returns to Available", yet Cancelled is a listed status; meaning/transition undefined (decided with the Cancellation milestone).
10. **Editing a plot that is Reserved/Booked/Sold:** no rule; edits are currently unrestricted when the user has Edit (no such plots exist yet). Decide with the Booking milestone.
11. **Layout geometry:** the SRS data model has no coordinates or layout image. Delivered: a status-coloured tile grid per project (no map/GIS). A true spatial layout needs the client's layout drawing and a decision on how it is supplied.
12. **"Booked / not booked / cancelled"** aggregation on the status board: all six statuses are shown; how "not booked" groups Available/Blocked/Reserved is undefined.
13. **Scale:** performance target not set (Open Item 16); the list pulls the project's matching plots (≤ 5000) and sorts naturally in the server.

## 9. PGlite vs real Supabase
Verified on PGlite (PostgreSQL 18 + test shim, Supabase Auth faked): the migration, constraints, status trigger, RLS per role, scope fail-closed, audit rows, delegation rules, route input handling (mocked session), services (fake query builder). **Not proven:** PostgREST behaviour (security_invoker view, `max_rows`, error shapes), PG 17, real role privileges, that `app.plot_status_via` cannot be set from PostgREST, true concurrency. These are recorded as TODOs in `tests/integration/real-stack.todo.test.ts` and `docs/REAL_SUPABASE_VALIDATION.md` remains **NOT PASSED**.

## 10. UI
`/projects`, `/projects/[id]`, `/plots` (List), `/plots/layout`, `/plots/status-board`, `/plots/[id]` — Emerald Luxury components, loading/empty/error states, permission-aware actions, responsive down to 390 px (verified by Playwright overflow and reachability checks). Dev-only fixtures: `/dev-preview/{projects,projects-empty,plots,plots-empty,plots-layout,plots-board,plot-detail}` (404 in production).
