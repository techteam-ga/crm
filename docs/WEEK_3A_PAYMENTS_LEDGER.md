# Week 3 · Sub-milestone 3A — Payments & Ledger foundation

Status: **code complete locally; migration `20261025100000_payments_ledger.sql` NOT pushed to hosted DEV (awaiting approval).** Source of truth: `WEEK_3_FINANCE_PLAN.md`.

> **Later status (2026-10-06, Week 3 closure):** `20261025100000_payments_ledger.sql` is PUSHED to hosted DEV and hosted-verified (3A CLOSED). The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.

## Built
Manual payment recording (FR-ACC-007) with an atomic ledger entry (FR-ACC-002), append-only financial history (SEC-13), audit (SEC-09), RLS, Payments list / Record Payment / Payment detail / Customer ledger / booking "Payments" section.

## Database (one migration)
- `payments` (NUMERIC(14,2) > 0, append-only, composite FK (booking, customer) → `bookings`, unique (collected_by, idempotency_key)).
- `ledger_entries` (append-only, positive amount + `entry_type`, unique (source_type, source_id, leg)); `ledger_entry_types` maps type → debit/credit side (payment = credit, **PLACEHOLDER, CD-19**).
- Views (security_invoker): `customer_ledger` (debit/credit columns, **no balance**), `customer_ledger_totals`, `booking_payment_totals` ("paid so far", not outstanding).
- `rpc_record_payment(...)` — the ONLY write path; `app.deny_financial_change`, `app.ledger_matches_source`, deferred `app.payment_requires_ledger` (a payment cannot commit without its ledger entry); `bookings_id_customer_key` unique constraint.
- RLS: select only (accounts.view + scope all/own); no INSERT/UPDATE/DELETE privilege for end users; `accounts` module released.

## Rules enforced
Payment only for a **booked** booking; customer must match the booking; amount > 0, ≤ 2 decimals (never rounded), ≤ NUMERIC(14,2); active payment_type / payment_mode master items; idempotency key (same key + same details → original payment, different details → conflict); writers need accounts.add with scope `all` and bookings visibility.

## Deliberately NOT built (client decisions / later sub-milestones)
Total price & outstanding balance (CD-2), overpayment rule (CD-10), reversal action (CD-11; foundation only: append-only + ledger source model), ledger running balance (CD-2/CD-19), booking-amount gating (CD-1), receipts/PDF (3B), EMI (3C), cancellation/refund (3D), Razorpay (3E), penalty/expenses/completion (3F). Payment mode/type master values are **not seeded** (CD-4).
