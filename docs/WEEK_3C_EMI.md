# Week 3 · Sub-milestone 3C — EMI mechanics (explicit schedule only)

Status: **code complete locally; migration `20261108100000_emi_mechanics.sql` NOT pushed (awaiting approval).** Source of truth: `WEEK_3_FINANCE_PLAN.md`.

> **Later status (2026-10-06, Week 3 closure):** `20261108100000_emi_mechanics.sql` is PUSHED to hosted DEV and hosted-verified (3C CLOSED). The automatic daily check is NOT active because `pg_cron` is not installed. The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.

## What is implemented (SRS)
FR-EMI-001 (instalments + paid on time), 002 (Green / Orange / Yellow / Red), 004 (Red → request for Super Admin — request step only), 005 (colour shown as a separate indicator), 006/007 (approve / reject with user, time, remark), Fig. 12 daily check, Table 20 `emi_instalments` / `emi_red_approvals`.

## Not implemented — client decisions stay open
CD-2 price / outstanding / any price check · CD-6 schedule generator (every instalment is typed by an authorised user) · CD-8 reset behaviour (see colours) · CD-9 penalty / interest · CD-20 notifications (EMI-003) · 3D: approving a Red case records `approved` only — no plot release, cancellation or refund.

## Exact conditions (derived by the database; nobody types a colour or status)
- **missed** = `due_date < today (Asia/Kolkata)` AND `paid_amount < amount` (a part-payment is still "not fully paid", Fig. 12). Due **today is not yet missed**.
- Instalment status: `paid` (paid ≥ amount) · `overdue` (missed) · `partial` (part-paid, not past due) · `pending`. `paid_on_time` = fully paid and last payment date ≤ due date.
- **Colour per booking** (`app.emi_health_as_of(date)`): `missed_total` = missed instalments; `tail_run` = consecutive missed instalments counted back from the latest past-due instalment until one that is fully paid.
  green: `missed_total = 0` · orange: `missed_total = tail_run = 1` · yellow: `= 2` · red: `= tail_run ≥ 3` (4+ stays Red).
  **NULL ("Needs a rule")**: `missed_total > 0` but `≠ tail_run` — missed instalments that are not one run ending at the latest past-due instalment. The SRS gives no rule (CD-8), so no colour is guessed. No special "reset" behaviour exists: the colour follows the facts as of the date.

## Model (each table justified)
`emi_instalments` (Table 20; append-only, created once, gap-free numbering, increasing dates, confirmed EMI-plan booking only) · `emi_allocations` (explicit payment→instalment link, one payment → one instalment, full payment amount, composite FKs prove booking/customer/amount, cannot exceed what the instalment still needs) · `emi_status_history` (immutable transitions, kept so CD-8 can be applied later) · `emi_check_runs` (one row per processed date = idempotency) · `emi_red_approvals` (Table 20; one pending per booking; decided once). Views: `emi_instalment_state`, `booking_emi_health`.

## Payments
`rpc_record_payment` gained an OPTIONAL explicit `p_instalment_id`: payment + ledger entry + receipt + allocation commit in one transaction; over-allocation rolls everything back; a replay never allocates twice; the same key with another instalment is a conflict. No allocation order exists in the SRS, so none is invented (no FIFO / pro-rata).

## Daily job
`public.rpc_run_emi_daily_check(date default today IST)` (service role). Idempotent per date, forward-only, records history only on a colour change, creates at most ONE Red request per booking (re-requesting after a rejection is undefined), writes explicit audit events (`emi.status_changed`, `emi.red_requested`, `emi.daily_check_completed`). Schedule: setting `emi.daily_check_cron` = `0 19 * * *` (UTC = 00:30 IST) is a flagged PLACEHOLDER (the SRS "12:30 AM" is an example). **Nothing is scheduled by the migration**: `rpc_schedule_emi_daily_check()` (service role) registers the pg_cron job and is an explicit, separately approved step after pg_cron is confirmed on the project.

## Permissions
Existing seeded grants only. Schedule creation and instalment allocation need `emi.add` with scope `all`; viewing needs `emi.view`; deciding needs the special action `emi_red.approve` (Super Admin implicit). The Advisor's `own` scope cannot be resolved without associates → sees nothing (fails closed). Customer: own via the linked customer record (no UI yet).

## EMI-005 — plot-level EMI indicator (LOCAL COMPLETE; no migration, so no hosted push is needed)
Surfaces the EXISTING EMI health on the plot screens. **No migration, no new calculation, no new permission.**
- **Data source**: `bookings` (`status = 'booked'`, `payment_plan = 'emi'`) joined to the existing `booking_emi_health` (colour, missed total) and `booking_emi_amounts` (overdue amount / count, next due date, unpaid, `is_closed`) views, read through the caller's own RLS-scoped session by `plotEmiIndicators` (`src/server/services/emi.ts`). The pure join `combinePlotEmi` (`src/lib/emi.ts`) only combines rows; React formats values and never computes.
- **Shown only** for an active BOOKED EMI-plan booking with a schedule. Not shown for Available, Blocked, Reserved, non-EMI, no booking, no schedule, or a cancelled / released booking (the view reports it closed: overdue 0, no next due; historical EMI rows are untouched).
- **Plot Detail**: compact "EMI health" card (colour / status, overdue amount, overdue instalments, next due date, link to the booking's schedule). No outstanding balance, penalty or interest (CD-2 / CD-9 stay blocked).
- **Plots layout tiles**: a small SECONDARY dot on booked EMI tiles; the plot status label and colour are unchanged, and the accessible name carries both ("Plot A-3, Booked, EMI Red"). "Red EMI" is never a plot status. The Status Board is aggregate counts per project (no per-plot card) and is intentionally unchanged.
- **CD-8**: a NULL colour is shown as "Needs a rule" (empty ring on the tile); never classified.
- **Visibility** = the caller's existing booking + EMI access (Super Admin, Accounts, Management, Sales Admin see it; Property Advisor, Investor, Customer and anonymous do not). A role that can see the plot but not EMI sees the plot WITHOUT EMI finance information. Display only: no cancel, release, approval or money action.
- **Tests**: `tests/unit/plot-emi.test.ts`, `tests/db/plot-emi.test.ts` (colours, CD-8, cancelled regression, role matrix, no mutation), `tests/e2e/plot-emi.spec.ts` (375 / 768 / 1280).
