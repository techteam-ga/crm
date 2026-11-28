# Week 3D-A / 3D-B / 3D-C — local implementation note

**Status: CODE COMPLETE LOCALLY. Nothing is pushed to hosted DEV. 3D-D (refund payments) is NOT built: Q2 (who may record refund parts) is unresolved.**

> **Later status (2026-10-06, Week 3 closure):** 3D-A, 3D-B and 3D-C are PUSHED and hosted-verified; 3D-D was built, pushed and hosted-validated (see its sections below). The whole Week 3D Cancellation & Refund implementation (3D-A..D) is CLOSED. The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.
Spec: `WEEK_3D_CANCELLATION_REFUND_PLAN.md` (frozen v2) and `WEEK_3D_CLIENT_DECISIONS.md`.

## Migrations (apply after the 20 hosted ones, in order)
1. `20261213100000_cancellation_foundation.sql` — 3D-A: `bookings.cancelled_at/by`, `cancelled` status, guards, `app.booking_paid_basis`, `cancellation_cases` + two child tables, RLS, audit, `cancellation_refund_summary`.
2. `20261220100000_cancellation_workflow.sql` — 3D-B: `rpc_open_cancellation_case`, `rpc_approve_cancellation_case`, `rpc_withdraw_cancellation_case` (Super Admin only).
3. `20261227100000_cancellation_execution.sql` — 3D-C: `rpc_cancel_and_release`; EMI objects re-created so cancelled bookings are `closed` and excluded from overdue / health / daily check; `rpc_decide_emi_red` refuses non-booked bookings.

## Decisions to confirm
- **needs_review BLOCKS Cancel & Release** (client decision at the final local gate; supersedes provisional I-15). Blocking gateway states: `created`, `pending`, `needs_review`. `failed` does not block; a success is covered by paid-basis revalidation. Enforced in the database (`rpc_cancel_and_release`), mirrored by the UI; never auto-resolved, the gateway row is never modified, no late-success handling.
- 3C's daily check/views did not exclude cancelled bookings; 3D-C replaced them (history never rewritten).

## Not built
Refund payments, refund ledger posting, gateway refunds, outstanding, penalty. No refund table exists (tested).

## Verification limits
PGlite has ONE connection: concurrency tests prove lock logic and unique indexes, not truly overlapping transactions. That is a hosted-only check.

## Hosted DEV validation (staged push, 2026-10-04/05)
Pushed one at a time with verification between: 3D-A (21), 3D-B (22), 3D-C (23). Pre-existing data was byte-identical across all three (only the two `plot_status_transitions` rows that 3D-A inserts were added). No refund object exists. Gateway flags unchanged (disabled / test); pg_cron absent.
- **Permanent ZZ-TEST 3D data** (project "ZZ-TEST Cancellation Project", customer "ZZ-TEST Cancellation Customer"): 20 cases across ~19 bookings, 21 payments/ledger/receipts (counter 20 -> 41), 4 ZZ gateway-state rows (created / pending / needs_review / failed) inserted directly because the gateway must stay disabled. The needs_review row is deliberately never resolved (its booking can never be cancelled).
- Non-Super-Admin roles have NO hosted users: their checks are rolled-back claim simulations, not live-proven. Super Admin and anonymous were live-proven.
- The daily check was NOT run for real (it would add history rows for old 3C fixtures); its cancelled-booking behaviour was proven in rolled-back scenarios.
- Findings: `app.booking_paid_basis` is executable by `authenticated` without a scope check (not reachable through the API; `app` is not exposed). Trigger-helper functions keep default PUBLIC execute (pre-existing pattern). Neither changed.

## 3D-D — refund payments (built locally; later PUSHED and hosted-validated: see "3D-D hosted validation — CLOSED" below)
Client decisions **Q2** (Super Admin and Accounts may record refund parts) and **Q3** (each part creates a ledger Debit) are FINAL and recorded in `WEEK_3D_CLIENT_DECISIONS.md` and plan §30. Migration `20270103100000_refund_payments.sql` is local only (hosted stays at 23 migrations until approved).
- **Schema / rules:** `refund_payments` (append-only), explicit action `cancellation.record_refund` (Accounts by default), ledger type `refund` = debit, derived `refund_status` (not_started / partially_paid / paid; zero refund = satisfied, no row), cap and state rules as database triggers, one atomic function (part + Debit + audit), idempotent replay.
- **Hardening:** `app.booking_paid_basis` no longer executable by `authenticated`.
- **Not built (by design):** gateway refunds, refund receipts, payment mode / bank fields (undefined by the client), edits / deletes / reversals of refund parts.
- **Migration safety:** on a populated database with the 23 earlier migrations (incl. a completed case), only `permission_actions`, `role_action_grants` and `ledger_entry_types` change (+1 row each); every history table is byte-identical.
- **Verification limit:** PGlite has one connection; concurrent refund tests prove the lock logic, cap trigger and unique indexes, not truly overlapping transactions. True overlap must be verified on hosted.

## 3D-D hosted validation — CLOSED (2026-10-05)
`20270103100000_refund_payments.sql` was pushed alone to hosted DEV (24 migrations) and verified in stages. **3D-D hosted validation is CLOSED, and with it the Week 3D Cancellation & Refund implementation (3D-A, 3D-B, 3D-C, 3D-D) is CLOSED.** This does NOT close all of Week 3: 3E-E (real Razorpay test mode) and other explicitly blocked work remain open.
- **Migration-time effect:** exactly +1 `permission_actions` (`cancellation.record_refund`), +1 `role_action_grants` (Accounts), +1 `ledger_entry_types` (`refund` = debit). A row-level snapshot of 29 tables showed ZERO existing rows modified or removed.
- **Hardening verified live:** `app.booking_paid_basis` is executable only by `service_role` (authenticated and anon denied); the cancellation workflow and stale-basis protections still work.
- **Hosted smoke (permanent ZZ-TEST Refund Project / Customer, 8 completed cases):** Super Admin full refund; multi-part 30 / 30 / 40 (not_started -> partially_paid -> paid, case stays `completed`); zero refund (status paid, no row, further record refused); validation and cap (zero, negative, over-precision, over-remaining refused; exact remaining allowed); idempotent replay and conflicts. Every rejection left no refund row, Debit, audit event, payment, receipt or counter movement.
- **True concurrency (hosted, independent requests):** 6 simultaneous x 30.00 against 100.00 -> exactly 3 recorded (sum 90.00); 2 simultaneous x 60.00 -> exactly 1. Start skew 3-33 ms, overlap 810-1037 ms. Sum of parts = sum of Debits = audit count in both runs.
- **Ledger:** credit history byte-identical; 11 refund Debits (775.00) exactly equal the 11 parts; credits 8,628.71 - debits 775.00 = 7,853.71. No `payments` row and no receipt for any refund; the receipt counter moved only for setup payments.
- **Atomicity (rolled-back):** a forced failure while writing the Debit left no orphan part, Debit or audit row; the deferred ledger constraint, the cap trigger and the "Debit without a part" guard all fire.
- **Role coverage, stated honestly:** LIVE PROVEN = Super Admin (API, pages, refund smoke, concurrency) and anonymous (pages 307 -> /login; every API route 401). CLAIM/TRANSACTION SIMULATION PROVEN (rolled back, no users created) = Accounts (records a refund; actor correctly recorded; cannot edit, delete or truncate refund history, change the case snapshot or run Super-Admin-only cancellation actions), Management, Sales Admin, Property Advisor, Investor, Customer (RPC denied, direct INSERT / UPDATE / DELETE / TRUNCATE denied, visibility per role), and the explicit-action proof (Accounts denied with the action removed; Management denied while it can see the case, allowed once the action is granted). STATIC INSPECTION ONLY = the API gate for non-Super-Admin roles (`hasAction`, unit-tested).
- **FINAL UAT REQUIREMENT:** every role marked simulation above must still be exercised with ACTUAL accounts (at least Accounts for refund recording, and a denied role for each other applicable role) before go-live.
- **Not touched:** gateway flags (disabled / test), pg_cron (absent), 3E-E, Week 4; no gateway refund, refund receipt or refund row in `payments`.
