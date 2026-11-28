# Week 3F — Outstanding / Penalty / Project expenses / Finance closure — PLANNING & GAP ANALYSIS

Status: PLAN ONLY. No code, migration, hosted change, gateway enablement, cron or open-decision resolution. 3A, 3B, 3C, 3E-A..D are CLOSED; 3D is planned and blocked; 3E-E is blocked.

> **Later status (2026-10-06, Week 3 closure):** 3F-A1 (project expenses) and 3F-B (EMI amounts) are built and hosted-verified; 3D and 3E-A..D are closed; 3E-E is SKIPPED FOR NOW / EXTERNAL PREREQUISITES PENDING. Outstanding balance, penalty and expense edit / void remain CLIENT BLOCKED. The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.
Sources: SRS v1.2 §9.5 (FR-ACC-001..008), §9.6, §9.15 (FR-RPT-001..003), §9.17 SET-004, Table 9 (permission matrix), Table 14 (P16, P21, P32, P33, P39), Table 17 (API), Table 20 (data model), Table 28 (open items), Fig. 12, §10 mock-up dashboards; `WEEK_3_FINANCE_PLAN.md`; completed 3A/3B/3C/3E code and migrations.
Legend — **REQUIREMENT** = stated by the SRS; **RECOMMENDATION** = my proposal, needs client confirmation; **FACT** = derived by the system from recorded data without any new business rule.

## 0. What the SRS actually says (all of it)

| Topic | SRS text |
|---|---|
| Outstanding | FR-ACC-001 "Track booking amount, EMI schedule, outstanding balance, overdue amounts, receipts, refunds, cancellations and project expenses" (BRD). FR-ACC-008 "An Outstanding/Overdue report filterable by project, customer and due date" (*Derived*). P16 "Payments › EMI / Outstanding": filters EMI colour, project, customer, due date; actions Record Payment, View Booking, Export. FR-RPT-001 reports incl. outstanding (Week 5). Mock-up admin dashboard: KPI "Pending Payment" and "Payment Collection (billed, received, pending, % received)". **No formula for "outstanding balance" or "pending" anywhere.** |
| Overdue | FR-ACC-001 "overdue amounts"; Fig. 12 (a past-due instalment that is "not fully paid"); badges Paid / Partial / Pending / Overdue (Table 26). |
| Penalty | FR-ACC-005 "Late payment penalty is optional; the Admin enables/disables and configures it from Settings" (BRD). FR-SET-004 "enable/disable and rule". P39 Settings › Late Penalty: Toggle · Save. API `GET/PUT /settings/penalty` Super Admin. Fig. 12: "Late payment penalty applied only if enabled in Settings". **No rule is given: not rate, flat/%, per day/month/once, grace, base, start, cap, waiver, who applies, outstanding/ledger/receipt treatment.** |
| Project expenses | Menu "Expenses › Project Expenses". P32 "Expenses per project — Add Expense (Add) · Edit · Delete" (ref ACC-001). FR-ACC-001 tracks them. Table 20 `project_expenses`: **project, head, amount** (relation: → project). Reports include "Accounts" (RPT-001). Table 9 has **no Expenses row**. **No categories ("head" values), date, description, document, payment mode, approval or role rules.** |
| Ledger / totals | FR-ACC-002 complete debit/credit ledger per customer; P21 "Debit / credit with balance". Table 20 `ledger_entries`: debit, credit, balance. |
| Customer view | Customers see own receipts / EMI (Table 9: Accounts = "Own receipts", EMI = "Own EMI") — portal is Week 5. |

## 1. Requirement matrix

| ID | Requirement (exact meaning) | Status | Dependency | Client decision | 3F sub-milestone |
|---|---|---|---|---|---|
| FR-ACC-001 *booking amount* | track the booking amount | **Partial**: rate / discount captured (M7) but no "booking amount" payment concept | CD-1, CD-2 | CD-1, CD-2 | — (blocked) |
| FR-ACC-001 *EMI schedule* | track the schedule | **Implemented** (3C, hosted-verified) | — | CD-6 (generator) | — |
| FR-ACC-001 *outstanding balance* | track outstanding balance | **Not implemented — BLOCKED** | price definition | **CD-2** | 3F-C (blocked) |
| FR-ACC-001 *overdue amounts* | track overdue amounts | **Partial**: overdue/missed status exists per instalment; no amounts rolled up | 3C views | none for the FACT (see §3); wording is P1 | **3F-B** |
| FR-ACC-001 *receipts* | track receipts | **Implemented** (3B) | — | CD-5 | — |
| FR-ACC-001 *refunds / cancellations* | track them | **Not implemented — BLOCKED** | 3D | CD-12/13 | 3D |
| FR-ACC-001 *project expenses* | track them | **Not implemented** | — | CD-16 (lifecycle, heads, permission) | **3F-A** |
| FR-ACC-002 | complete customer debit/credit ledger | **Implemented** (payments only; side is CD-19 placeholder) | — | CD-19; debits need CD-2 | — |
| P21 ledger "with balance" | ledger shows a balance | **Not implemented — BLOCKED** (balance is meaningless without debits = amounts owed) | CD-2, CD-19 | CD-2, CD-19 | 3F-C |
| FR-ACC-003 / 007 / 004 | receipts; manual+online; plans | **Implemented** (3A/3B/3E fake) | — | CD-5, real gateway | — |
| FR-ACC-005 / FR-SET-004 / P39 | penalty optional; admin enables, configures rule | **Not implemented — BLOCKED** (no rule) | — | **CD-9** | 3F-D (blocked) |
| FR-ACC-006 | GST optional for Associate/Broker | **Out of Week 3** (associates = Week 4) | Week 4 | — | — |
| FR-ACC-008 | Outstanding/Overdue report by project, customer, due date | **Partial**: EMI list filters colour/project/customer, no due-date filter, no amounts, no outstanding | 3F-B; CD-2 for "outstanding" | wording P1 | **3F-B** (overdue part); outstanding blocked |
| P32 Expenses | per-project list; Add / Edit / Delete | **Not implemented** | permission module, heads | CD-16 | **3F-A** |
| FR-RPT-001/002/003 | reports/dashboards (incl. outstanding, accounts) | **Week 5** | 3F foundations | CD-2 for billed/pending | — (foundation only) |
| Mock-up KPI "Pending Payment", "Payment Collection (billed/pending)" | dashboard widgets | **Week 5**, billed/pending **blocked** by price | CD-2 | CD-2 | — |
| FR-NOT-001 (payment due / EMI overdue notification) | notify | **Deferred** (CD-20, Week 5) | notifications | CD-20 | — |
| Booking completion (Fig. 5 step 11) | registration/sale complete | **No FR id, undefined** | CD-18 | CD-18 | — |

## 2. Outstanding — what it can and cannot mean

The SRS names "outstanding balance" and "pending" but never defines them. The candidate sources:

| Candidate | Needs | Defined by SRS? |
|---|---|---|
| A. booking price − payments | an authoritative total booking price | **No**: CD-2 (rate basis, discount type, area, premium, rounding) |
| B. EMI schedule − EMI allocations | an explicit schedule (exists only where one was created) | Partly: Table 20 instalments; schedule inputs are CD-6; whether a booking-level "booking amount" payment counts against the schedule is undefined |
| C. anything else (e.g. ledger debit − credit) | debits = amounts owed | **No**: debits need A or B; sign convention CD-19 |

I do **not** choose. A and C are blocked by CD-2. B is not "outstanding balance"; it is the *scheduled amount still unpaid*, and it ignores unallocated (booking-level) payments, so presenting it as "outstanding" would invent a rule.
**Can outstanding be implemented now?** No. **What CAN be implemented now (FACT, no rule):** *overdue amount* = sum of `remaining_amount` of instalments already classified "missed" by the existing 3C state (due date passed in IST and not fully paid — Fig. 12), and *scheduled unpaid* = sum of remaining over the schedule. Both are labelled by what they are ("Overdue amount", "Scheduled amount unpaid"), never "Outstanding balance".

## 3. Booking price source (traced through the code)

- `plots`: `rate` numeric(14,2), `area` numeric(12,2), `size` text, `premium` numeric(14,2), `facing`, `is_corner` — "stored in the most neutral form"; no units, no basis, no total.
- `bookings`: `rate`, `discount` numeric(14,2) captured at confirmation (FR-BKG-003), `payment_plan` emi|full. Rate and discount are frozen once booked (guard) and "never combined into a derived price".
- **No total price column anywhere; no tax/fee; no GST; no frozen snapshot of the plot's area/premium at booking** (a later plot edit would silently change any derived price).
- A discount may be an amount or a percentage, per-area or total: undefined (CD-2). The payment plan does not change price in the SRS.
Conclusion: any price formula needs (1) the client's definition and (2) a frozen booking-financial snapshot at confirmation (additive nullable columns or a snapshot table). Neither is introduced here.

## 4. Payment totals (existing, reusable)

| Existing | Gives | Sufficient for | Missing |
|---|---|---|---|
| `booking_payment_totals` | payment_count, total_paid per booking | "total paid" per booking, booking-level payment history | nothing for paid; no per-project/per-customer roll-up |
| `customer_ledger` / `customer_ledger_totals` | per-entry debit/credit (side from `ledger_entry_types`, CD-19 placeholder), totals | customer credit (money received) | no balance **by design** (CD-2/CD-19) |
| `payments` + `receipts` + `pg_transactions` | full history incl. gateway | history, reconciliation | — |
Per-project collected totals and per-customer paid totals are simple joins/groups over `payments`; they are Week 5 report concerns (listed in §10), not new Week 3 tables. No duplicate view is proposed.

## 5. EMI overdue (3C is the only model)

Already built and hosted-verified: instalment status paid / overdue ("missed") / partial / pending (`emi_instalment_state`), `is_missed`, `paid_on_time`, `booking_emi_health` colours (Green/Orange/Yellow/Red, CD-8 NULL for the unspecified pattern), daily check, Red requests. **No second overdue model is created.** What 3F adds is *only* amounts rolled up from the same view (§13 view B) plus a due-date filter and amount columns on the existing EMI / Outstanding screen — reporting and UI, no new state logic.

## 6. Penalty (BLOCKED — CD-9)

| Needed to compute/apply | In the SRS? |
|---|---|
| rate; flat vs %; per day / month / once | No |
| grace period; start date; calculation base; cap | No |
| waiver; who applies / waives | No (only "the Admin enables/disables and configures it") |
| becomes part of outstanding? payable by normal payment? ledger / receipt treatment | No |
Only the *shape* is specified: optional, on/off in Settings, rule configured by Admin, applied in the daily job only when enabled. Therefore **all penalty implementation is BLOCKED**, including a Settings screen that would let an Admin type a rule the system cannot interpret. Not even a placeholder rule is added. (A bare `penalty.enabled = false` flag is the only thing that could ship early; it has no effect and is **not** recommended until the rule exists, to avoid a dead toggle.) No penalty ledger type, no penalty column on instalments.

## 7. Project expenses

REQUIREMENT: per-project expense records with a **head** and an **amount** (Table 20); a per-project list with **Add, Edit, Delete** (P32); tracked under Accounts (ACC-001); an "Accounts" report type exists (Week 5).
NOT specified: expense date, description/note, reference or document, payment mode, expense heads (categories), who may create/edit/delete, approval, reversal, how reports aggregate.

- **Heads**: not listed in the SRS. Existing pattern for client-supplied lists: **Masters** (`payment_mode`, `payment_type`, `document_type`, `customer_source`; empty by design where the SRS gives no values). RECOMMENDATION: a new master type `expense_head`, EMPTY until the client supplies the list (ZZ-TEST heads on DEV only).
- **Fields (minimum)**: project (FK), head (master item), amount `NUMERIC(14,2)` > 0. Date, description, reference/attachment, payment mode are **not required by the SRS**; adding them is a P1 question (additive nullable columns later, so nothing is lost by waiting).
- **Permissions (REQUIREMENT vs DEFAULT)**: Table 9 has no Expenses row, and the menu lists Expenses as its own group. P32 uses Add/Edit/Delete, i.e. the standard module actions. RECOMMENDATION: a permission module `expenses` whose default grants mirror `accounts` (Super Admin Full, Accounts Full, Management View; Sales Admin / Advisor / Customer / Investor none). Table 9 is "Derived; editable by Super Admin", so this is data the Super Admin can change, but the default is still a client confirmation (CD-16). Alternative: reuse `accounts` (then Sales Admin would see expenses by default, which the SRS does not say).
- **No role invented.**

## 8. Expense lifecycle

REQUIREMENT (P32): expenses can be **edited** and **deleted**. REQUIREMENT is silent on immutability, reversal and audit. I do **not** inherit the payment/ledger append-only rule (payments are money received from customers; expenses are internal records the SRS says can be edited/deleted).
RECOMMENDATION (safest that still honours P32):
1. **Edit** = permitted, audited with before/after (existing `audit_row_change` convention), amount constraints re-checked.
2. **"Delete"** = a *void*: the row stays (who/when/reason recorded), is excluded from totals and the default list, and can be shown with a filter. A hard delete would destroy accounting history and break the audit trail; if the client explicitly wants hard delete, that is a CD-16 answer and would still be audited (the audit row keeps the before-image).
3. No approval workflow (none in SRS).
Because the lifecycle choice is open, 3F-A is split: add / list / view first; edit / void after CD-16.

## 9. Expense ↔ ledger

Expenses are **project** costs, not customer money: Table 20 relates `project_expenses` to the project (refunds go to the booking). `ledger_entries` require a customer and booking; the customer ledger (FR-ACC-002) is per customer. **Expenses do NOT touch the customer or booking ledger, the receipt counter, payments or any customer balance.** They are project accounting only; their sole link is the per-project total (a read view) used by Week 5 "Accounts" reporting.

## 10. Reporting foundation (Week 3 data vs Week 5 presentation)

| Safe, reusable Week 3 data (read-only, no new tables unless noted) | Week 5 presentation |
|---|---|
| total paid per booking: `booking_payment_totals` (exists) | Collection report / "Payment Collection — received" |
| overdue amount, scheduled unpaid, overdue count per booking: **new view B** (§13) | Outstanding/Overdue report (P33, P16 export) |
| overdue EMI list: `emi_instalment_state` + `booking_emi_health` (exists) | Overdue report, KPI cards |
| expenses total per project (non-void): **new view A2** | "Accounts" report |
| outstanding balance, billed, pending %, ledger balance | **blocked by CD-2** — neither data nor display |
| exports (xlsx/pdf), charts, dashboards, notifications | Week 5 (not started) |

## 11. Permissions (existing modules/actions only)

| Capability | Gate |
|---|---|
| View overdue / scheduled-unpaid | existing `emi.view` with its scope (own / all; fails closed otherwise) |
| View expenses | `expenses.view` (RECOMMENDATION: new module; fallback `accounts.view`), scope `all` |
| Create expenses | `expenses.add` |
| Edit expenses | `expenses.edit` (after CD-16) |
| Void/delete expenses | `expenses.delete` (after CD-16) |
| Penalty settings | `GET/PUT /settings/penalty` is Super Admin per the API table — blocked |
| Outstanding balance | blocked |
No new business role. Customers/advisors have no expense access.

## 12. Audit (only for unblocked behaviour)

| Event | Supported by SRS? | Plan |
|---|---|---|
| `project_expenses.created` | Add Expense (P32); SEC-09 audit of money changes | row-change audit (signed-in actor) |
| `project_expenses.updated` | Edit | row-change audit, before/after |
| void / delete | Delete | row update (void) audited; hard delete only if the client insists |
| penalty applied / waived | **No rule** | **no events created** |
No new explicit system-event names are needed for 3F-A/B (all writes are signed-in users).

## 13. Proposed data model (minimum, only for unblocked parts; every money column NUMERIC(14,2))

**3F-A (expenses)**
- `master_types` row `expense_head` (data, not schema): heads come from the client.
- `permission_modules` row `expenses` + `role_permissions` default grants (RECOMMENDATION, editable) + released.
- Table `project_expenses`: `id uuid pk`; `project_id` FK `projects` (restrict) — Table 20; `head_id` FK `master_items` (trigger checks it is an active `expense_head`) — Table 20 "head"; `amount numeric(14,2) check (>0)` — Table 20; `created_by/created_at/updated_by/updated_at` — audit; (3F-A2 only) `voided_at, voided_by, void_reason` — lifecycle recommendation. Index `(project_id, created_at desc)`; RLS select by `expenses.view` + scope `all`; **no end-user DML grants**.
- RPCs (SECURITY DEFINER, search_path pinned, re-check permission): `rpc_add_project_expense(project, head, amount, idempotency_key)` — idempotent like payments (unique `(created_by, idempotency_key)` column) to survive double submit; (A2) `rpc_update_project_expense`, `rpc_void_project_expense`.
- View `project_expense_totals` (security_invoker): project_id, count, total (non-void). Needed so totals are derived, never stored.
- Date / description / reference / payment mode: **not added** until answered (P1).
**3F-B (overdue amounts, read-only)**
- View `booking_emi_amounts` (security_invoker) from `emi_instalment_state`: booking_id, customer_id, instalment_count, `scheduled_total`, `paid_total` (allocated), `scheduled_unpaid`, `overdue_amount` (sum of remaining where `is_missed`), `overdue_count`, `next_due_date`. Pure derivation; no stored totals; no new status model; no RPC.
**Not proposed**: price/outstanding columns, snapshot (CD-2), penalty tables/types (CD-9), any ledger change, any cleanup/backfill.

## 14. UI (minimum)

- EMI / Outstanding list (existing P16 screen): add *Overdue amount* and *Scheduled unpaid* columns, a due-date range filter (proposed meaning: "has an unpaid instalment due in the range"; confirm) — **no** "Outstanding balance" label.
- Booking detail EMI section: add the same two figures (existing section).
- Expenses › Project Expenses (P32): per-project list with head, amount, per-project total, filter by project/head; Add Expense form; detail view. Edit / Void controls appear only after CD-16.
- No dashboards, charts, exports, penalty screens or Week 5 report pages.

## 15. Test plan

- **Overdue amounts (3F-B):** instalment pending / partial / paid / missed combinations; partial payment shrinks remaining; a paid instalment contributes 0; due-today is not overdue (IST cut-off, same as 3C); future-only schedule = 0 overdue; exact decimals (0.01, 300.25); instalments of other bookings never counted; own-scope user sees only own; Advisor/Investor none; no balance/price field appears; **consistency check that the sum equals the 3C per-instalment `remaining_amount` for missed ones**.
- **Outstanding / penalty:** none written (blocked); a guard test asserts no `penalty` / `outstanding` / total-price column exists.
- **Expenses (A1):** add with valid / invalid amounts (0, negative, >2 dp, > NUMERIC(14,2)); inactive/unknown/wrong-type head refused; unknown project refused; idempotent replay / conflicting key; per-project total exact; RLS per role (SA/Accounts/Management as designed; others none), anon none, no direct DML; audit row with actor; no effect on payments/ledger/receipts/counter (hash-verified).
- **Expenses (A2):** edit audited before/after; void keeps row, excluded from totals, reason mandatory; hard delete impossible for end users; edit/void permission boundaries.
- **Regression:** full existing unit/DB/e2e suites (941 / 741 + gating) incl. payments, ledger, receipts, EMI, gateway; hosted: before/after hashes of every existing table, schema fingerprint diff showing only intended changes.
- **Hosted ZZ-TEST smoke (after each push):** expense add/list/total on a ZZ-TEST project (permanent ZZ-TEST history), overdue amounts on the existing ZZ-TEST EMI bookings (read-only).

## 16. Preservation of existing hosted history

Every 3F migration is additive (new view / table / data rows) with no UPDATE/DELETE/backfill of existing rows. Must remain byte-identical: the original payments/ledger/receipts and DEV-RCPT-000001..000020 sequence (counter 20), all 3C EMI history and the approved Red request, all 3E FakeGateway history (16 transactions, 20 events), the ZZ-TEST fixtures, and `payments.gateway_enabled = false`, `gateway_mode = test`. Verified with the same before/after hash method as 3C/3E.

## 17. Client decisions for 3F

**P0 — blocks implementation of the affected part**
- **CD-2 (outstanding / price):** what is "outstanding balance" and "pending payment"? Which total booking value (rate basis, discount type, area/premium, rounding)? Does a booking-level amount count against the EMI schedule? *Blocks:* outstanding balance, ledger balance (P21), billed/pending KPIs. *Not* blocking overdue amounts.
- **CD-9 (penalty rule):** rate; flat or %; per day / month / once; grace; base; start; cap; who may waive; is it part of outstanding and payable by a normal payment; ledger/receipt treatment. *Blocks:* all penalty work.
- **CD-16a (expense edit/delete):** is "Delete" a hard delete or may it be a void that keeps history? Should edits be allowed after creation (P32 says yes)? *Blocks:* 3F-A2 only.
**P1 — foundation can proceed; needed before completion**
- CD-16b expense heads (the list), and whether new heads can be added by Accounts or only the Super Admin.
- CD-16c expense fields beyond project/head/amount: date, description, reference/document, payment mode.
- CD-16d who may view/add/edit/void expenses (confirm the recommended default: Super Admin, Accounts full; Management view).
- Wording/semantics of the overdue report: confirm "Overdue amount" and "Scheduled amount unpaid" as the labels, and the meaning of the due-date filter.
**P2 — can defer**
- Export formats and report layout (Week 5); expense attachments; approvals for large expenses; whether expenses should appear in company-level (not project) accounts.
(CD-1, CD-6, CD-8, CD-10, CD-19, CD-20 are already open and affect only the blocked parts above.)

## 18. Sub-milestones

| Sub | Scope | Can start now? | Needs |
|---|---|---|---|
| **3F-A1** | Project expenses foundation: master type, permission module, table, add RPC, per-project list/total view, UI (add/list/view), audit | **Yes** (with the recommended permission default flagged) | plan approval; heads empty in production, ZZ-TEST on DEV |
| **3F-A2** | Edit + void/delete | **No** | CD-16a |
| **3F-B** | Overdue amount / scheduled unpaid view + columns + due-date filter on the existing EMI list | **Yes** | wording confirmation is P1, not blocking |
| **3F-C** | Outstanding balance, ledger balance, billed/pending | **Blocked** | CD-2 (+ frozen booking-financial snapshot, a later migration) |
| **3F-D** | Penalty | **Blocked** | CD-9 |
| **3F-E** | Finance closure: Week 3 completion review, Week 5 hand-off list, regression/hosted hash report, docs/CLAUDE.md | After the above that are unblocked; closure of Week 3 additionally needs 3D, 3E-E, 3F-A2/C/D or an explicit client deferral | — |
Each: plan approval → local build + tests → migration review → push approval → hosted verification → ZZ-TEST smoke.

## 19. Week 3 completion matrix

Legend: ✔ done · ◐ partial · ✘ not done · ⛔ blocked. "Local" = unit/DB/Playwright; "Hosted" = pushed + smoke-tested on DEV.

| Req | Implemented | Local | Hosted | Blocked / decision | Remaining |
|---|---|---|---|---|---|
| BKG-001..006, M7 | ✔ | ✔ | ✔ | CD-1, CD-3, CD-18 (completion) | completion rule |
| ACC-002 ledger | ✔ (payments only) | ✔ | ✔ | CD-19 | balance (3F-C) |
| ACC-003 receipt + PDF | ✔ | ✔ | ✔ | CD-5 numbering/layout | final format |
| ACC-004 plans | ✔ | ✔ | ✔ | CD-6 | schedule generator |
| ACC-005 / SET-004 penalty | ✘ | — | — | ⛔ CD-9 | 3F-D |
| ACC-006 GST (associate) | ✘ | — | — | Week 4 | — |
| ACC-007 manual payment | ✔ | ✔ | ✔ | CD-4 masters (ZZ-TEST only) | production masters |
| ACC-001 outstanding | ✘ | — | — | ⛔ CD-2 | 3F-C |
| ACC-001 overdue amounts / ACC-008 | ◐ (status only) | ◐ | ◐ | wording P1 | 3F-B |
| ACC-001 project expenses / P32 | ✘ | — | — | CD-16 | 3F-A1/A2 |
| ACC-001 refunds / cancellations, CAN-001..003, P14, P19 | ✘ | — | — | ⛔ CD-12, CD-13 | 3D |
| EMI-001, 002, 005 | ✔ | ✔ | ✔ | CD-6, CD-8 edge cases, CD-9 | — |
| EMI-003 notifications | ✘ | — | — | CD-20 | Week 5 |
| EMI-004 request step | ✔ | ✔ | ✔ | — | — |
| EMI-004 release + refund after approval | ✘ | — | — | ⛔ CD-12 | 3D |
| EMI-006, 007 | ✔ | ✔ | ✔ | — | — |
| PGW-001, 002 (staff-initiated), 003, 005 (status list, re-check) | ✔ with FakeGateway | ✔ | ✔ (fake) | OI-14, who initiates, CD-22 | 3E-E real |
| PGW-004 receipt/ledger/EMI | ✔ | ✔ | ✔ (fake) | notifications CD-20 | — |
| PGW-006 / SET-007 | ◐ (flags, display; no toggle UI; keys env) | ✔ | ✔ | CD-15 | toggle UI, real keys |
| PGW-007 investor | ✘ | — | — | ⛔ OI-2 | — |
| PGW-008 refund | ✘ | — | — | ⛔ OI-18 / 3D | 3D |
| Customer portal Pay Now (PGW-002 portal) | ✘ | — | — | Week 5 | — |
| RPT-001..003 | ✘ | — | — | Week 5 | foundations from 3F |
**When can Week 3 officially close?** When: (1) 3D is built and verified (needs CD-12, CD-13), (2) 3E-E real Razorpay test mode is verified (needs credentials, public URL, OI-14, CD-4), (3) 3F-A and 3F-B are built and verified, and (4) CD-2 outstanding (3F-C) and CD-9 penalty (3F-D) are either implemented or **explicitly deferred by the client in writing**. Items 1, 2 and the blocked parts of 4 depend on the client; 3F-A1 and 3F-B do not.

## 20. Recommendation summary

Migration now? **No** — wait for plan approval, then 3F-A1 and 3F-B as two separate additive migrations. Next step: approve this plan; build 3F-B (no decisions needed) and 3F-A1 locally; ask the client the P0/P1 questions in parallel; do not start 3F-C or 3F-D.
