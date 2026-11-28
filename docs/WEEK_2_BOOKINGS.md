# Week 2 · Milestone 7 — Booking & Reservation

Status: **code complete locally; migration NOT pushed to hosted DEV (awaiting approval); never run on a real Supabase stack.**

> **Later status (2026-10-06, Week 3 closure):** The booking migration `20261018100000_bookings_reservations.sql` is on hosted DEV (hosted and local histories aligned at 26 migrations) and was exercised by the hosted ZZ-TEST smoke tests; it has still not been run through the full real-stack validation gate (`REAL_SUPABASE_VALIDATION.md`). The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.

## 1. SRS scope implemented
| ID | Requirement | Where |
|---|---|---|
| FR-BKG-001 | Reserve a plot for a customer | `rpc_reserve_plot`, `POST /bookings/reserve`, New Booking stepper, plot panel "Reserve" |
| FR-BKG-002 | Authorised user releases an EXPIRED reservation | `rpc_release_reservation`, `POST /bookings/{id}/release`, Reservations screen |
| FR-BKG-003 | Rate and discount captured at booking | `rpc_confirm_booking`, `POST /bookings/{id}/confirm` |
| FR-BKG-004 | Payment plan EMI / Full Payment | `bookings.payment_plan` (choice only) |
| FR-BKG-006 | Booking List with filters | `/bookings` — project, status, date. **Associate filter deferred** (no associates before Week 4) |
| FR-BKG-007 | Advisor / Investor can book | permission-driven (`bookings` module); Investor only if granted |
| FR-PLT-002/003 | Reserved / Booked statuses; plot panel action | `plot_status_transitions` rows `via='booking'`; "Reserve" in plot panel/details |

Not built (Week 3+): FR-BKG-005 receipts, payments, EMI schedules, `complete` and `cancel` endpoints, refunds, commissions.

## 2. Database (`20261018100000_bookings_reservations.sql`)
- Table `bookings`: plot_id, customer_id, status (`reserved|booked|released`), rate, discount, payment_plan, reserved_at, reserved_until, booked_at, released_at/by, audit columns. Checks tie status to its fields.
- **Unique partial index `bookings_one_active_per_plot`** — one reserved/booked row per plot, enforced in the database.
- Trigger `bookings_a_guard`: plot/customer/period immutable, only `reserved → booked|released`, confirmed rows not editable. Applies to every writer.
- `plot_status_transitions` gains three `via='booking'` rows (available→reserved, reserved→booked, reserved→available). Manual rules (Available ⇄ Blocked) are untouched.
- Setting `bookings.reservation_hold_hours = 48` — **PLACEHOLDER**, `is_placeholder = true`.
- RLS: `bookings` select only (`bookings.view` + scope). **No INSERT/UPDATE/DELETE privilege for end users** — writes only through three SECURITY DEFINER functions that re-check permission, scope, plot visibility and customer visibility, lock the plot row first, then the booking.
- Module `bookings` released (seed.sql also updated so fresh databases agree).
- Scope: `all`; `own` = bookings you created OR bookings of the customer record linked to your login; any other scope fails closed.

## 3. Plot lifecycle
Available → (reserve) Reserved → (confirm) Booked; Reserved → (release, expired only) Available. Plot status can still be changed by hand only Available ⇄ Blocked; the plot edit API still accepts only those two values. The `booking` path flag is set per transaction and cleared after the function (tested: it does not leak to later manual edits).

## 4. Audit
Established convention (row-change triggers): `bookings.created`, `bookings.updated` (before/after show the status move and captured values), `plots.updated` (status). No new explicit events; nothing sensitive is stored.
`user.created` (bootstrap script) vs `users.created` (trigger) was reviewed and left unchanged — historical rows exist and no test pins a rename.

## 5. UI
`/bookings` (Booking List), `/bookings/reservations` (Reservations), `/bookings/new` (stepper; `?reservation=` = Convert to Booking), `/bookings/{id}` (details). Built from the shared Emerald Luxury components. Confirmation dialog for Release.

## 6. Concurrency
Database-level: plot row lock + partial unique index + state re-checks inside the functions. PGlite is single-connection, so tests prove the guarantees (second claim refused, loser changes nothing, unique index) but **true parallel transactions have not been exercised**; that belongs in the real-stack run.

## 7. Open items
See `CLIENT_DECISIONS_REQUIRED.md` §B4.
