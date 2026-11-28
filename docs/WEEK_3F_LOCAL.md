# Week 3 / 3F-A1 + 3F-B — LOCAL implementation note

Status: **code complete locally. Nothing pushed; hosted DEV untouched.** Plan: `WEEK_3F_FINANCE_CLOSURE_PLAN.md`. Not built (by instruction): expense Edit / Delete / Void (3F-A2), outstanding balance, booking price, ledger balance, billed/pending, penalty, Week 5 reports, 3D, 3E-E.

> **Later status (2026-10-06, Week 3 closure):** The migrations (`20261129100000_project_expenses`, `20261206100000_emi_amounts`) were later pushed to hosted DEV and verified read-only (see "Hosted status" below); the 3D-C migration then made the cancelled-booking exclusion (KNOWN LIMITATION below) true. The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.

## Migrations (local, additive, forward-only)
1. `20261129100000_project_expenses.sql` (3F-A1): master type `expense_head` (EMPTY), permission module `expenses` + PROVISIONAL grants, `project_expenses`, `rpc_add_project_expense`, view `project_expense_totals`.
2. `20261206100000_emi_amounts.sql` (3F-B): read-only view `booking_emi_amounts`.
`seed.sql` carries the same permission/master rows for fresh databases (hosted never re-runs the seed; the migration inserts them for existing roles).

## 3F-A1 — Project expenses
- Table fields: project, expense head (an active `expense_head` master item, checked on INSERT only so a later-deactivated head leaves history valid), `amount NUMERIC(14,2) > 0`, plus technical `id`, `idempotency_key`, `created_by`, `created_at`. No date, description, reference, payment mode, attachment, approval, status, void or updated_at column.
- One write path: `rpc_add_project_expense` (needs `expenses.add` with scope `all`, plus `plots.view` to see the project). Same key + same details replays; same key + changed details is a conflict.
- No edit/delete/void: a trigger refuses UPDATE / DELETE / TRUNCATE for every writer (including the owner); no API/UI offers them.
- RLS: SELECT only for `authenticated` via `expenses.view` + scope `all`; anon denied; no direct DML.
- Audit: `project_expenses.created` through the existing row-audit trigger (the user is the actor). No update/delete/void events.
- Totals: derived view `project_expense_totals` (count + exact sum); nothing stored.
- Expenses never touch payments, ledger, receipts, the receipt counter, EMI allocations, the customer ledger, booking totals or gateway tables (hash-proven in tests; no FK or function links them).
- **PROVISIONAL grants (CD-16d, pending the client):** Accounts view + add, Management view, Super Admin implicit, nobody else; edit/delete are granted to no role because they are not implemented. Editable by the Super Admin through the existing permission grid.
- UI: `/expenses` (list; filters project + head; project total when a project is chosen), `/expenses/new`, `/expenses/[id]`; nav "Project Expenses". API: `GET/POST /api/v1/expenses`, `GET /api/v1/expenses/{id}` (no PATCH/DELETE).

## 3F-B — EMI amounts (`booking_emi_amounts`)
One row per booking that has a schedule; `security_invoker`, so visibility is exactly the existing EMI visibility (all / own; everything else fails closed). Built on `emi_instalment_state` (3C); no second status model. All NUMERIC(14,2).

| Field | Exact definition |
|---|---|
| `instalment_count` | number of scheduled instalments |
| `scheduled_total` | sum of instalment amounts |
| `paid_amount` | sum of the explicit allocations to those instalments (booking-level payments never allocated are NOT netted) |
| `unpaid_amount` | `scheduled_total − paid_amount` = sum of the instalments' remaining amounts |
| `overdue_amount` | sum of remaining amounts of instalments the 3C model calls missed: `due_date < today(IST)` and not fully paid (a part-paid overdue instalment contributes only its unpaid part) |
| `overdue_count` | how many instalments are missed |
| `next_due_date` | earliest `due_date >= today(IST)` among not-fully-paid instalments; NULL if none |
- **Due today is NOT overdue** (3C: missed only after the due date); it counts as unpaid and is the next due date.
- No penalty, interest or price; nothing named outstanding / balance / billed / pending.
- UI: amount columns on the EMI list (Unpaid and Overdue from 1280 px, all five from 1536 px, so the table always fits its card), an amount strip on the booking's EMI section, and an EMI **operational** due-date filter ("Unpaid due from/to": bookings with a not-fully-paid instalment due in the range). It is not the FR-ACC-008 Outstanding report.

## Open client decisions (unchanged, not resolved in code)
P0: CD-2 (outstanding / price), CD-9 (penalty), CD-16a (expense edit/delete lifecycle). P1: production expense heads, extra expense fields, final expense role grants (CD-16d), overdue report wording / filter semantics.

## Hosted status
`20261129100000_project_expenses` and `20261206100000_emi_amounts` were pushed to hosted DEV and verified read-only (structure, ACLs, RLS, formulas recomputed from the raw hosted instalments/allocations, every pre-existing record hash identical). No expense rows exist; no expense heads exist; the gateway flag is still false.

## KNOWN LIMITATION recorded for 3D-C (RESOLVED by migration `20261227100000_cancellation_execution`; hosted-verified)
`booking_emi_amounts` (and the 3C `emi_instalment_state`, `emi_health_as_of`, `booking_emi_health`, and therefore the daily check) do **not** yet exclude cancelled bookings, because cancellation does not exist yet. The Week 3D spec requires the future 3D-C migration to replace these views/functions together so cancelled bookings drop out of overdue / health / Red / next-due. This migration is intentionally not changed now.
