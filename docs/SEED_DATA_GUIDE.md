# Comprehensive Seed Data Guide

This repository ships these seed layers, applied in this order (every SQL layer is idempotent and calls the real RPCs only):

1. **SRS Reference Baseline (`supabase/seed.sql`)**: Loaded automatically by `supabase db reset` and `tests/db/schema.test.ts`. Holds the 19 SRS permission modules, 7 actions, 7 system roles + Table 9 default permissions, 9 associate ranks (`PA`–`CBP`), 5 master types, 5 `customer_source` items, and default security/gateway settings with **0 users** and **0 transactional rows**. **Do not modify `supabase/seed.sql`**, as `tests/db/schema.test.ts` asserts those baseline counts strictly.
2. **Comprehensive QA & Development Dataset (`supabase/seeds/comprehensive_seed.sql` + `scripts/seed-comprehensive.mts`)**: Idempotent seed dataset covering every shipped module, page, feature, user level, role, permission, rank hierarchy, edge case, and end-to-end use case.
3. **Sales team (`supabase/seeds/sales_team_seed.sql`)**: the Week 4 hierarchy (CBP, BM, TM, SPA, PA, AGM chains), Sponsor Codes, join requests, commission of all four types, payouts, a promotion request and investors (ZZ-SALES names).
4. **Finance spread (`supabase/seeds/finance_spread_seed.sql`)**: finance data for every role, every hierarchy level and all 4 projects (see "Finance spread dataset" below).
5. **Finance extras (`supabase/seeds/finance_extras_seed.sql`, OPTIONAL)**: data that depends on the later finance phases (expense edit / void, payment reversals, late penalties, completed bookings, report-friendly volume). Each section is guarded by `to_regclass` / `to_regprocedure` and silently skips an object that does not exist, so the file is safe at any migration level.

---

## Quick Start

### PGlite / Offline Verification (No Docker Required)

```bash
npm run db:test                                      # whole DB suite
npx vitest run tests/db/comprehensive-seed.test.ts   # only the seed tests
```

`tests/db/comprehensive-seed.test.ts` loads the layers into fresh in-memory PGlite databases (migrations, `supabase/seed.sql`, then the seed files in the order above). Part 1 checks the comprehensive layer alone. Part 2 runs the whole pipeline, runs it a second time to prove idempotency, and checks per-project finance counts, every payout stage, every EMI colour, every gateway status, RLS isolation for every seeded user (all 9 advisor levels, customer A vs B, unlinked customer, investor, staff) and the money invariants (ledger = payments - refunds - reversals + penalties, receipts 1:1, payouts = their lines, EMI = allocations). This is the default path: nothing is written anywhere except RAM.

### Local or Staging Supabase Stack (GoTrue Auth + Storage)

1. Set environment variables in `.env.local` (never commit secrets — see `.env.example`):
   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321   # a non-local host is refused unless ALLOW_REMOTE_SEED=1
   SUPABASE_SERVICE_ROLE_KEY=<your-local-service-role-key>
   SEED_USER_PASSWORD=<strong-password-min-8-chars>   # one password for all seed logins
   ```
   Optional: `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres` lets the script run all SQL layers itself (needs `psql` on `PATH`; the same non-local refusal applies to this host). `ALLOW_REMOTE_SEED=1` is only for a deliberate non-local target. `SEED_RESET_PASSWORDS=1` re-applies `SEED_USER_PASSWORD` to accounts that already exist.
2. Run:
   ```bash
   npm run db:seed:comprehensive
   ```
   `scripts/seed-comprehensive.mts` (a) creates all 29 GoTrue `auth.users` accounts with `SEED_USER_PASSWORD`, (b) with `DATABASE_URL` set runs the four idempotent SQL layers in order (`comprehensive_seed.sql`, `sales_team_seed.sql`, `finance_spread_seed.sql`, `finance_extras_seed.sql`; without it prints the exact `psql` commands to run in that order), (c) uploads valid sample `.pdf` / `.jpg` / `.png` KYC documents into the private `kyc-documents` bucket and (d) renders / uploads real `pdf-lib` Money Receipt PDFs into the private `receipts` bucket. Re-running is safe.
3. No test in this repository writes to hosted Supabase. Seeding a hosted project is a deliberate, separate decision and must never target production.

---

## Coverage Matrix

### 1. Roles, Panels & Permissions (`public.roles`, `public.role_permissions`, `public.permission_modules`)

- **All 7 SRS system roles**: `Super Admin`, `Management`, `Accounts`, `Sales Admin` (`admin` panel); `Advisor` (`advisor` panel); `Customer` (`customer` panel); `Investor` (`investor` panel).
- **4 custom & edge-case roles**:
  - `Delegated User Admin` (`admin` panel, active): Granted `settings_users`, `settings_roles` (`view`, `add`, `edit`), `settings_audit_log`, and `settings_security` without CRM sales/accounting modules — exercises delegated authority (D-3).
  - `Compliance Auditor` (`admin` panel, active): Strict read-only (`view` only, zero mutations) across all released CRM, finance, EMI, associates, online payments, and audit log modules.
  - `Investor With Bookings` (`investor` panel, active): Standard investor permissions plus `bookings` (`view`, `own`) to exercise investor logins who also hold their own plot bookings.
  - `Legacy Trainee Role` (`advisor` panel, `is_active = false`): Deactivated custom role used to verify fail-closed authorization when a user holds an inactive role.
- **All 3 data scopes**: `all`, `own`, and `self_downline`.
- **All 19 permission modules** present (`released` modules verified end-to-end against `app.has_permission(...)`).

### 2. Users & Security Edge Cases (`public.users`, `auth.users`)

All 21 accounts use login `<user_id>@users.signature.invalid` in GoTrue with password `SEED_USER_PASSWORD` (only active, unlocked accounts with active roles can operate normally):

| User ID | Role | State / Edge Case Covered |
| --- | --- | --- |
| `seed.super.admin` | Super Admin | Primary active super admin (bypass grants) |
| `seed.super.backup` | Super Admin | Backup super admin (last-active-super-admin guard) |
| `seed.mgmt` | Management | Full executive overview across all modules |
| `seed.accounts` | Accounts | Payments, receipts, online payments, refund disbursements |
| `seed.sales.admin` | Sales Admin | Customers, KYC, bookings, EMI schedules, cancellations |
| `seed.delegated.admin` | Delegated User Admin | User/role/security delegation with 0 booking access |
| `seed.viewer.auditor` | Compliance Auditor | Read-only audit across all operational modules |
| `seed.advisor.lead` | Advisor | Active CBP associate linked; `own` bookings |
| `seed.advisor.mid` | Advisor | Active BM associate linked; `own` bookings |
| `seed.advisor.unlinked` | Advisor | Advisor role without a linked `associates` row |
| `seed.advisor.frozen` | Advisor | Linked to deactivated associate (`associates.status = 'inactive'`) |
| `seed.customer.active` | Customer | Linked to customer `Raghavendra Hegde`; sees own bookings/KYC/receipts |
| `seed.customer.unlinked` | Customer | Customer role without a linked `customers` row (`0` records visible) |
| `seed.investor` | Investor | Investor role; sees project/plot inventory (`0` bookings, `0` expenses) |
| `seed.investor.bookings` | Investor With Bookings | Investor views + own created EMI booking visible |
| `seed.user.mustchange` | Accounts | `must_change_password = true` forced rotation gate |
| `seed.user.locked` | Sales Admin | `failed_login_count = 5`, `locked_until` in future (locked out) |
| `seed.user.lockexpired` | Sales Admin | `failed_login_count = 5`, `locked_until` in past (auto-unlock test) |
| `seed.user.warned` | Advisor | `failed_login_count = 3` (pre-lockout warning state) |
| `seed.user.inactive` | Sales Admin | `status = 'inactive'`, `deactivated_by = seed.super.admin` |
| `seed.user.inactiverole` | Legacy Trainee Role | Active user assigned to `is_active = false` role (fails closed) |

**Added by `sales_team_seed.sql` / `finance_spread_seed.sql`** (same password, same `<user_id>@users.signature.invalid` login):

| User ID | Role | Associate it is linked to |
| --- | --- | --- |
| `seed.advisor.lead` | Property Advisor | CBP Aarav Sharma (top of chain 1) |
| `seed.advisor.ebp` | Property Advisor | EBP ZZ-FIN Elena (top of chain 2) |
| `seed.advisor.zbm` / `seed.advisor.rbm` | Property Advisor | ZBM ZZ-FIN Zubin / RBM ZZ-FIN Rhea |
| `seed.advisor.mid` | Property Advisor | BM Rohan Verma |
| `seed.advisor.agm` | Property Advisor | AGM ZZ-SALES Bela |
| `seed.advisor.tm` | Property Advisor | TM ZZ-SALES Root TM |
| `seed.advisor.spa` | Property Advisor | SPA ZZ-SALES Sunita |
| `seed.advisor.pa` | Property Advisor | PA ZZ-SALES Tarun (leaf, no downline) |
| `seed.customer.b` | Customer | ZZ-FIN Customer B (Portal): bookings in all 4 projects, to prove customer A vs B isolation |

So there is one advisor login at each of the 9 ranks (CBP, EBP, ZBM, RBM, BM, AGM, TM, SPA, PA). Chain 1: CBP Aarav > TM Root > SPA Sunita > PA Tarun / Uma, and BM Rohan > AGM Bela > TM Chetan > SPA Dev > PA Esha. Chain 2: EBP Elena > ZBM Zubin > RBM Rhea > AGM Anil > TM Tina > SPA Sam > PA Pavan.

### 3. Masters & Project Expenses

- All **5 master types** (`customer_source`, `payment_mode`, `payment_type`, `document_type`, `expense_head`) include at least 4 active items plus at least 1 inactive item (`is_active = false`).
- `Temporary Site Clearing (Archived)` (`expense_head`) was used in a historical `project_expenses` row and then deactivated, proving historical expense references stay intact while hidden from new entry dropdowns.
- **8+ project expenses** seeded across projects using service RPCs.

### 4. Associates & Rank Hierarchy (`public.ranks`, `public.associates`, `public.associate_rank_history`)

- **30 associates** total (exercises directory pagination beyond 25 rows).
- **All 9 ranks covered** (`PA`, `SPA`, `TM`, `AGM`, `BM`, `RBM`, `ZBM`, `EBP`, `CBP`).
- Covers: GST vs non-GST associates, edited associate (`updated_by is not null` + audit event), active linked (`seed.advisor.lead`, `seed.advisor.mid`), inactive with frozen link (`seed.advisor.frozen`), and inactive unlinked (`Sonal Kapoor`).

### 5. Projects & Plots (`public.projects`, `public.plots`)

- **4 projects**, **54 plots** total:
  - `Signature Meadows` (**30 plots**, tests plot grid pagination >25), including natural plot numbers, corner & premium plots, blocked plots, and minimal optional fields.
  - `Signature Gold`, `Signature Palms`, and `Signature Horizon` (**0 plots** — empty-project edge case).
- All valid plot statuses covered: `available`, `reserved`, `booked`, `blocked`.

### 6. Customers, Nominees & KYC (`public.customers`, `public.nominees`, `public.customer_documents`)

- **12 customers** spanning all 5 active `customer_source` options, linked customer login, duplicate customer names (city disambiguation), minimal-field customer, NRI phone format, and corporate GST customer.
- Nominee edge cases: `0`, `1`, and multiple nominees.
- KYC files: `application/pdf`, `image/jpeg`, `image/png` paths under `kyc-documents`.

### 7. Bookings, EMI Schedules, Payments, Gateway & Cancellations

- **Bookings**: Active reservations, derived expired reservations (`reserved_until < now()`), released historical reservations, re-booked plot (`released` then fresh `booked` on same plot), full payment bookings, EMI bookings, advisor `own` bookings, customer `own` bookings, and cancelled bookings.
- **EMI Dates Relative to `app.today_ist()`**: Historical sequential runs of `app.run_emi_daily_check(...)` produce all health colours (`green`, `orange`, `yellow`, `red`, and `null` CD-8 unconfigured-rule case), all instalment states (`pending`, `due_today`, `partially_paid`, `overdue`, `paid`, `closed`), and `emi_red_approvals` in `pending`, `approved` (unlinked & cancellation-linked), and `rejected`.
- **Payments, Receipts & Ledger**: 23+ manual & gateway payments matching `receipts` (1:1), `receipt_documents`, `emi_allocations`, and `ledger_entries` (`payment` credits + `refund_payment` debits).
- **Gateway (`pg_transactions` & `pg_webhook_events`)**: Covers `created`, `pending` (actively blocks Cancel & Release), `failed`, `success` (booking webhook + EMI server fetch), and `needs_review` (`amount_mismatch`, `currency_mismatch`, `instalment_not_payable`, `booking_not_eligible`), plus all webhook outcomes (`posted`, `recorded_failed`, `needs_review`, `unknown_order`, `ignored`).
- **Cancellations & Refunds**: Cases spanning `awaiting_approval`, `on_hold`, `withdrawn`, `approved` (blocked by pending PG), `approved` (`emi_red` origin), and `completed` across `refund_status` `not_started`, `partially_paid`, `paid`, including `0.00` refund from a reserved booking and cancelled EMI closing future instalments.
- **Audit Logs**: Explicit `app.write_audit` entries covering auth success/failure/lockout/unlock/password change/reset/logout/session expiry, user deactivation, document/receipt access, and gateway rechecks alongside RPC-emitted audit records.

---

## Finance spread dataset (`finance_spread_seed.sql`) and what each role sees

Built entirely through the real RPCs (`rpc_reserve_plot`, `rpc_confirm_booking`, `rpc_record_payment`, `rpc_create_emi_schedule`, `rpc_create_gateway_order` plus gateway events, `rpc_open_cancellation_case` / approve / `rpc_cancel_and_release` / `rpc_record_refund_payment`, `rpc_add_project_expense`, `rpc_create_investment` / verify, `rpc_generate_payouts` and the payout stage RPCs), so every ledger, receipt, commission and audit rule applies. Convention: `bookings.rate` is a per-sq-ft rate and the derived total price is plot area x rate - discount (`finance.total_price_basis` default, placeholder CD-2). The commission engine still uses its placeholder base (rate - discount), so commission amounts are small by design of that placeholder.

- **All 4 projects**: every project (including the formerly empty `Horizon Vista`) has bookings, payments, receipts, EMI instalments, online payments, cancellations and expenses. 36 grid bookings (9 advisor logins x 4 projects, made BY the advisor logins), 12 staff-made bookings (portal customer A, portal customer B and a walk-in company sale in each project) and 3 late sales that keep fresh unpaid commission lines. The older comprehensive-seed customers and bookings are attributed to associates so they show up in advisor scopes.
- **Accounts (`seed.accounts`)**: records every manual payment, refund part and expense of this dataset (the Accounts-owned dataset), runs payout generate / verify / payable / paid and starts the gateway orders. Management approves payouts. Super Admin opens, approves and executes cancellations. Sales Admin makes the staff-made bookings.
- **Management / Sales Admin / Auditor / Super Admin**: see all bookings, payments, receipts and commissions (scope all).
- **Advisors (own scope, one login per rank)**: own bookings (created by the login or selling associate = own associate), own customers (two per advisor), own commission and payouts, and an associates directory of self + downline (the CBP sees a large tree, the leaf PA sees only himself). Receipts of these bookings carry the associate's name.
- **Customers**: `seed.customer.active` (A) has bookings in several projects including an EMI booking and a cancelled / refunded one; `seed.customer.b` (B) has bookings in all 4 projects; `seed.customer.unlinked` sees nothing. A and B never see each other's rows.
- **Outstanding / overdue**: full-plan bookings are fully settled (outstanding 0), part paid, or token + down payment only; EMI bookings follow four delinquency profiles (all paid, 1 missed, 2 missed, 3 consecutive missed) plus part-paid overdue instalments, so every live EMI colour (green, orange, yellow, red, CD-8 "needs a rule") exists. The daily-check history stops at the comprehensive layer's run date (the check refuses to move backwards), so the colours of the new bookings are derived live.
- **Online payments**: created, pending, failed, success (booking level and EMI instalment level) and needs_review (amount mismatch), spread over the projects. Pending ones sit on bookings that are not cancelled.
- **Cancellations and refunds** in all 4 projects: awaiting approval, on hold (deductions above the amount paid), withdrawn, approved (not executed), completed with a partial refund, and completed with the refund paid in two parts (Accounts + Super Admin).
- **Commission and payouts in every stage**: lines `generated`, `in_payout`, `paid`; payouts `generated`, `verified`, `approved`, `payable`, `paid` and `rejected`; types direct, leadership, incentive and sponsor. **Investors**: 9 investments (verified and pending) sponsored from associates at several ranks, one with no sponsor.

### Finance extras (`finance_extras_seed.sql`, runs only where the objects exist)

(A) about 70 small part payments dated over the last 6 months (report-friendly volume, txn ref `RPT-FIN-*`); (B) 16 dated expenses plus 3 edits (Accounts) and 2 voids (Super Admin); (C) 5 payment reversals (compensating debit ledger entries); (D) late penalty charges (the placeholder rule is switched on only for the daily-check step and back OFF afterwards, so the documented default is unchanged); (E) up to 5 fully paid full-plan bookings marked Registration Complete (plot becomes sold); (F) notifications are produced by the event emitters of the RPCs above when a notifications table exists (nothing is inserted by hand; the layer only reports the count). A section that fails prints a NOTICE and never stops the others.

All ZZ-FIN / ZZ-SALES names are synthetic and nothing here is a business rule: every number follows a PLACEHOLDER setting or is data the seed typed (see `docs/PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md` section 2A).
