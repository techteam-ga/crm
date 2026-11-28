# Week 3D — Cancellation / Refund — FINAL FROZEN IMPLEMENTATION SPEC (v2)

Status: **SPEC ONLY.** No migration, code, hosted change, gateway enablement or cron. It supersedes the v1 planning document (the ten P0 questions are answered; the v1 options are gone). Companion: `WEEK_3D_CLIENT_DECISIONS.md` (decision register + the few remaining questions).

> **Later status (2026-10-06, Week 3 closure):** This spec was fully implemented (3D-A..D) and hosted-validated. Naming: the late gateway-success item here was written as CD-17; it is now CD-23 (CD-17 = gateway refund vs manual). The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.
Sources: SRS v1.2 FR-CAN-001..003, FR-EMI-004/006/007, UC09/UC10, Table 14 P13/P14/P17/P19, §14 API rows, PGW-008/OI-18; the client's official P0 answers; the live code (migrations 20261002…20261122, local 3F migrations 20261129/20261206).
Legend: **CLIENT** = stated by the client; **FROZEN INTERPRETATION (I-n)** = my reading of ambiguous wording, to be confirmed (register in §29); **FACT** = verified in the code.

## 0. Corrections found while reconciling with the code (read first)

1. **The 3C daily check does NOT skip cancelled/non-booked bookings.** `app.run_emi_daily_check` iterates `app.emi_health_as_of(date)` over every booking that has instalments, and neither that function nor the views `emi_instalment_state` / `booking_emi_health` (nor the local 3F-B view `booking_emi_amounts`) filters by booking status. Only schedule creation and payments require `booked`. 3D therefore **must change** `emi_health_as_of`, `emi_instalment_state` (and the 3F-B view) so a cancelled booking drops out of overdue / health / Red logic (§14). This is a modification of hosted 3C functions/views and needs the same migration review as 3E-B.
2. **`rpc_decide_emi_red` has no booking-status check.** It can decide a request whose booking is no longer booked. 3D adds that guard (§15).
3. **Reserved bookings can have no payments today**: `rpc_record_payment` and `rpc_create_gateway_order` both require `booked`, and no path moves a booking back to Reserved. A Reserved cancellation therefore always has amount paid = 0 (the spec still sums generally).
4. **3D migrations must come after the local 3F migrations.** 3D replaces `booking_emi_amounts` (3F-B). Supabase pushes pending migrations in timestamp order, so the hosted push of 3F (not yet approved) is a prerequisite for pushing 3D, or both are pushed together. 3F is otherwise untouched by this spec.
5. The old v1 idea "cancel and refund calculation in one step" and "plot released at cancellation" are replaced by the client's staged workflow (§6–§9).

## 1. Client decisions frozen

| # | Decision (CLIENT) | Effect in this spec |
|---|---|---|
| 1 | Cancellation authority: **Super Admin only** (no other role may execute) | enforced by a hard check on the protected system role, NOT by a grantable permission (§21) |
| 2 | Cancellable states: **Reserved and Booked** | both supported; no other state |
| 3 | After the cancellation process is **fully completed and approved**: plot → Available, immediately bookable, **no waiting period** | plot released only inside the atomic Cancel & Release (§16) |
| 4 | Red EMI approval **only authorises** cancellation; Super Admin then separately executes **Cancel & Release** (audited) | Red approval is linked, never consumed automatically (§5) |
| 5 | Commission deduction **manual** until Week 4; amount + mandatory reason; no derivation, no commission-record changes | captured per case (§10) |
| 6 | GST deductible where applicable; **no hard-coded rate**; per-case snapshot of rate, base, deduction | §9 |
| 7 | **Multiple** government-fee deductions: amount, mandatory description, supporting reference where applicable | normalised child rows (§11) |
| 8 | **Multiple** other deductions: amount + mandatory reason | normalised child rows (§11) |
| 9 | Deductions > amount paid: **no negative refund**; **ON HOLD / manual review** for Super Admin; no automatic debt | §12 |
| 10 | One approved refund paid in **multiple parts**, all on the SAME refund case; refund requires **Super Admin approval**; payments manual; no gateway; track approved / paid / remaining / status; never above approved | §18 |
| 11 | **Complete audit trail** (initiator, approver, times, reason, every deduction, basis, hold, refund approval, every part payment, statuses, Cancel & Release actor/time, Red linkage) | immutable business tables + audit (§22) |

Old blockers now resolved: CD-12a (who), 12b (states), 12c (plot status/waiting), 12d (Red flow), 13a (commission = manual until Week 4), 13b (GST per case), 13c (government fees, multiple), 13d (other deductions allowed), 13e (hold), 13f (partial payments + approval). Still open: see §26.

## 2. Reconciliation with the current implementation

| Area | Today (FACT) | 3D must add / change | History touched? |
|---|---|---|---|
| `bookings.status` | check ∈ {reserved, booked, released}; guard allows only reserved→booked/released | add `cancelled`; allow reserved→cancelled and booked→cancelled **only inside the trusted workflow** (session marker like the plot `via`) | no |
| `bookings` unique index | one active booking per plot (reserved, booked) | none; `cancelled` automatically frees the plot for a new booking | no |
| `plots` guard / transitions | table `plot_status_transitions` (manual, booking); no booked→available; `cancelled` plot status exists but is unused | add rows `reserved→available` and `booked→available` with `via='cancellation'`; the plot status `cancelled` stays unused (CLIENT: Available) | no |
| `rpc_release_reservation` (FR-BKG-002 expiry) | reserved → released, plot available | unchanged (distinct from cancellation); drift handled by re-validation (§19) | no |
| payments / ledger / receipts | append-only; payments need booked; gateway posting needs booked | none; amount-paid basis reads them (§9) | no |
| `ledger_entry_types` | payment→credit (CD-19 placeholder) | none in 3D (§18) | no |
| EMI instalments/allocations/history | append-only; schedule needs booked | none to rows; views/functions get a cancelled exclusion (§14) | no |
| `emi_red_approvals` | decided once; approval does nothing further | link only (`cancellation_cases.red_approval_id`); decision guard for non-booked (§15) | no |
| `pg_transactions` | created/pending/success/failed/needs_review | none; late success interaction documented (§29) | no |
| audit | row-change audit + `write_audit` whitelist | new tables get row audit; one explicit event added (§23) | no |
| permissions | module × action + data scope + special actions | Super Admin-only hard check; viewing reuses `accounts.view` + `bookings.view` (§22) | no |

No existing row is modified, backfilled or deleted by 3D.

## 3. Cancellation case model (minimum)

One immutable-by-design **cancellation case** per cancellation attempt, which is also the *refund case* once a refund amount exists. A booking may have several cases over time (withdrawn attempts), but **at most one active** (`awaiting_approval | on_hold | approved`) and **at most one completed**.

### States (minimum set; names chosen for this workflow)

| State | Meaning | Terminal? |
|---|---|---|
| `awaiting_approval` | opened, deductions captured, refund calculated (≥ 0), nothing executed | no |
| `on_hold` | deductions exceed amount paid; refund cannot be calculated; blocks everything (§16) | no (exit only by withdrawal) |
| `approved` | Super Admin approved the case (cancellation + refund amount); not yet executed | no |
| `completed` | **Cancel & Release** executed: booking cancelled, plot available | **yes** (refund payments continue on the case) |
| `withdrawn` | abandoned by the Super Admin with a reason (superseded or no longer wanted) | **yes** |
There is no `draft` (a case is created already calculated), no `rejected` (a refusal is a `withdrawn` with a reason; client did not ask for a separate rejection concept), and no `cancelled-but-plot-held` state (the plot is released in the same transaction as the booking).

### Transitions

| From → To | Actor | Prerequisites | Notes |
|---|---|---|---|
| (none) → `awaiting_approval` / `on_hold` | Super Admin | booking is `reserved` or `booked`; no active case on the booking; reason present; deductions valid; for `emi_red` origin: Red approval is `approved`, linked once (§8). Result is `on_hold` iff total deductions > amount paid | idempotent by key |
| `awaiting_approval` → `approved` | Super Admin | amount-paid basis unchanged since opening (§9); booking still `reserved`/`booked`; for Red origin the approval still `approved` | one approval, set once; replay returns the existing approval |
| `awaiting_approval | on_hold | approved` → `withdrawn` | Super Admin | reason mandatory | frees the booking for a new case; nothing else changes |
| `approved` → `completed` | Super Admin | basis unchanged; booking still `reserved`/`booked`; plot status consistent with the booking; no state drift | **Cancel & Release**, the only place the booking is cancelled and the plot released |
| `on_hold` → anything else | — | — | no approval from hold; it is resolved only by withdrawing and opening a corrected case (I-2) |
`completed` and `withdrawn` allow no further transition. Replays: re-approving an approved case, re-executing a completed case, re-withdrawing a withdrawn case return the stored result (no new rows).

## 4. Normal cancellation flow

1. Super Admin opens a case for a `reserved`/`booked` booking: cancellation reason (mandatory), commission amount (+ reason), GST (if applicable), government fees (0..n), other deductions (0..n). The server computes the amount-paid basis from the immutable payment history, totals the deductions and the refund → state `awaiting_approval` (or `on_hold`).
2. Super Admin reviews and **approves** (one approval, I-1). Approval freezes the case (§23).
3. Super Admin presses **Cancel & Release** (separate action): booking → `cancelled`, plot → `available`, case → `completed`, all in one transaction (§19).
4. If the approved refund is > 0, Super Admin records refund payments in parts until the approved amount is reached (§17).
Booking and plot are untouched in steps 1–2.

## 5. Red EMI cancellation flow

1. (existing 3C) the daily check raises a Red request; Super Admin approves it (`emi_red_approvals.decision = approved`). **Nothing else happens** (no cancellation, no release, no refund).
2. Super Admin opens a case with `origin = 'emi_red'` and `red_approval_id` = that approval. The approval is **linked, not copied or modified**.
3–5 identical to the normal flow (calculate → approve → separate Cancel & Release → refund payments). The case still needs its own approval (CLIENT: "required approval").
Rules: the Red approval must be `approved`, belong to the same booking, and the booking must be `booked`. **One Red approval ⇒ at most one live or completed case** (unique among non-`withdrawn` cases); a withdrawn case may be replaced by a corrected one (I-9). A Red approval that was rejected can never be linked.

## 6. Reserved-booking cancellation

Allowed. Current model ⇒ amount paid = 0. Rules: no refund case is invented (refund = 0.00 ⇒ no refund payments, no refund approval step beyond the single case approval); deductions must total 0.00 (any positive deduction exceeds 0 paid ⇒ `on_hold`); the booking becomes `cancelled`, the **reserved** plot becomes `available`, history and audit are identical in shape. It is the Super Admin governed path for an unexpired reservation; the existing expiry release (FR-BKG-002) is unchanged.
If a future change ever allows a Reserved booking to carry payments, the same formulas apply unchanged.

## 7. Amount-paid basis

`amount_paid = Σ payments.amount WHERE booking_id = the booking` (both `source = 'manual'` and `source = 'gateway'`), read from the append-only `payments` table at case-opening time. The snapshot also stores the manual subtotal, the gateway subtotal and the payment count (for audit).
Excluded by construction: gateway transactions that never created a CRM payment (`created`, `pending`, `failed`, `needs_review`); no refund is netted (none exist before this feature); no payment reversal exists (CD-11 not implemented). **Not used:** outstanding balance, booking price, EMI schedule total.
**Stale check:** at approval and again at execution the basis is recomputed; if it differs from the snapshot (a payment or a late gateway success arrived) the action is refused with "payments changed, withdraw and re-open" (I-8). Payments are **not blocked** while a case is open; the booking lock serialises them against Cancel & Release.

## 8. Refund formula

```
refund_amount = amount_paid − commission_deduction − gst_deduction − Σ government_fees − Σ other_deductions
```
- NUMERIC(14,2), exact; no rounding anywhere (inputs with more than 2 decimals are rejected).
- `total_deductions = commission + gst + Σ fees + Σ others` is stored in the case; `refund_amount` is stored (NULL only on hold).
- `refund_amount ≥ 0` always; `total_deductions = amount_paid` ⇒ `0.00` is valid (no refund payments). `total_deductions > amount_paid` ⇒ `on_hold`, `refund_amount = NULL`, `shortfall = total_deductions − amount_paid` stored. **No silent clamping.**
- A database deferred constraint re-computes the totals from the stored components and child rows at commit, so no code path can store inconsistent figures.

## 9. GST model

Per-case columns on the case row (no global GST setting is read; nothing is hard-coded; no statutory rate is assumed):

| Column | Meaning |
|---|---|
| `gst_applicable` boolean | whether GST is deducted in this case |
| `gst_rate` NUMERIC(7,4) NULL | informational rate entered by the user (percent), only if used |
| `gst_base_amount` NUMERIC(14,2) NULL | informational taxable/base amount, only if used |
| `gst_amount` NUMERIC(14,2) ≥ 0 | **the final GST deduction used in the refund**; 0.00 and rate/base NULL when not applicable |
**I-5 (frozen interpretation):** the Super Admin enters the final GST deduction; the system does **not** calculate GST from rate × base, because the SRS defines no rounding rule and no rate. Rate and base are stored as the case's own record. If the client prefers automatic calculation, it is an additive later step (question Q5). Historical cases never depend on future configuration: everything used is on the case row.

## 10. Commission deduction

Manual only (CLIENT). Columns: `commission_amount` NUMERIC(14,2) ≥ 0 and `commission_reason` text. **I-6:** the reason is mandatory whenever the amount > 0 (an amount of 0.00 needs none). No commission data is read; no associate commission record is touched (Week 4 does not exist).

## 11. Government fees and other deductions (normalised child rows)

| Table | Columns | Rules |
|---|---|---|
| `cancellation_government_fees` | `id`, `case_id` FK, `amount` NUMERIC(14,2) > 0, `description` text NOT NULL, `reference` text NULL | any number of rows; reference "where applicable" so nullable (Q6) |
| `cancellation_other_deductions` | `id`, `case_id` FK, `amount` NUMERIC(14,2) > 0, `reason` text NOT NULL | any number of rows; **no categories invented** |
Insert-only: rows are created together with the case and can never be updated or deleted. A technical cap (e.g. 50 rows per case) guards abuse; it is not a business rule. The refund calculation sums them; the stored model keeps every row (never one aggregate).

## 12. Hold / manual review (I-2, frozen)

When total deductions > amount paid the case is created as `on_hold`:
- **Booking cancellation does NOT occur and the plot is NOT released** while on hold (safe reading of "only after the process is fully completed and approved").
- The hold **blocks Cancel & Release** and approval.
- No negative refund, no receivable/debt is created.
- The only exit is **withdrawal** (reason mandatory), after which the Super Admin may open a new case with corrected deductions.
**Confirmed conservative model (user, after v2 review):** `on_hold → withdraw` only. **No deduction editing or recalculation on a held case is implemented**, now or in 3D-B; Q8 stays open only for a future, separately approved change.

## 13. Approval model (I-1, frozen)

**One approval per case** by the Super Admin covers both the cancellation and the approved refund amount; Cancel & Release is a **separate executed action** (not an approval) and refund payments are separate recorded events. Stored on the case: `approved_by`, `approved_at`, optional `approval_remark`, written once. If the client wants two distinct approvals (Q1), a `refund_approvals` table is added additively; nothing in this design blocks that. Initiator and approver are both recorded; they may be the same person because only one role can act.

## 14. EMI after cancellation

- **Retain everything**: instalments, allocations, status history, check runs and the Red request are never deleted or edited; no payment/allocation reversal is invented.
- **Derived presentation (no stored change):** instalments of a `cancelled` booking get the derived state **"closed"** (UI wording: "Closed — booking cancelled", Q7): never "overdue/missed", excluded from health colour, Red, overdue and next-due figures.
- **Required code changes (FACT, §0.1):** `emi_instalment_state` gains an `is_closed` flag and its `status`/`is_missed` ignore closed rows; `app.emi_health_as_of` skips cancelled bookings (so `booking_emi_health` and the daily check stop evaluating them; no new status history or Red request is created after cancellation); `booking_emi_amounts` (3F-B) excludes cancelled bookings from overdue/unpaid/next-due (or reports zero active); the TS `InstalmentStatus` union gains `closed`.
- Pending Red request on a booking that gets cancelled: shown as "superseded" in the list (derived); `rpc_decide_emi_red` refuses a decision for a non-booked booking (§15). The approved ZZ-TEST Red request on hosted stays as is.

## 15. Booking and plot transitions (trusted workflow only)

| Transition | Where | Guard |
|---|---|---|
| booking `reserved → cancelled`, `booked → cancelled` | only `rpc_cancel_and_release` | the booking guard accepts `cancelled` only while a transaction-local marker (e.g. `app.booking_status_via = 'cancellation'`) is set; there is no other UPDATE path (no end-user privilege exists) |
| plot `reserved → available` (reserved booking) and `booked → available` (booked booking) | only `rpc_cancel_and_release` | new rows in `plot_status_transitions` with `via = 'cancellation'`; the plot guard needs `app.plot_status_via = 'cancellation'` |
Nothing is exposed as a generic manual lifecycle transition. `released` (expiry) and `cancelled` stay different statuses. The plot status `cancelled` is not used.

## 16. Atomic boundary and locking (Cancel & Release)

`rpc_cancel_and_release(case_id, idempotency_key)` — one transaction:
1. Super Admin check.
2. **Lock order (global, to avoid deadlocks): plot → booking → case → refund-payment rows.** (Existing reserve/confirm/release already lock plot then booking; payments and gateway posting take the booking in SHARE mode; the gateway path locks its `pg_transactions` row first and never takes a plot/case lock, so no cycle exists.)
3. Re-validate under the locks: case `approved` (or `completed` ⇒ replay); booking still `reserved`/`booked`; plot status matches the booking; amount-paid basis equals the snapshot; Red link (if any) still approved and booking `booked`.
4. Set markers → booking `cancelled` → plot `available` → case `completed` (`executed_by/at`) → explicit audit event; commit. Any failure rolls back all of it; no partial state exists.
Approve/open/withdraw take booking (SHARE) → case (UPDATE); refund payments take the case (UPDATE) only.

## 17. Concurrency matrix

| Scenario | Protection |
|---|---|
| two cancellation attempts | partial unique index (one active case per booking) + booking lock; second attempt gets a conflict/replay |
| cancellation vs payment | booking SHARE (payment) vs UPDATE (execute) serialise; a payment before execute changes the basis ⇒ execute refuses (stale); a payment after execute is refused (booking not `booked`) |
| cancellation vs gateway success | same booking lock; success before ⇒ stale; success after ⇒ existing `needs_review / booking_not_eligible`, **no financial resolution** (CD-23 untouched; renamed from a duplicate use of CD-17 at the Week 3 closure, naming only) |
| cancellation vs another booking operation (confirm, expiry release) | execute re-validates the booking state under lock; drift ⇒ refused, case stays `approved` and can be withdrawn |
| two refund approvals | one approval written once on the case; second call replays |
| two simultaneous refund part-payments / overpayment | case row `FOR UPDATE` in the RPC **and** a BEFORE-INSERT trigger that locks the case and checks `Σ existing + new ≤ approved` (backstop for any writer) |
| replayed Cancel & Release | state `completed` ⇒ returns the stored result; plot/booking not touched again |

## 18. Refund payment model (I-3, I-4)

- Table `refund_payments`: `id`, `case_id` FK, `amount` NUMERIC(14,2) > 0, `paid_on` date, `reference` text NULL (manual transfer reference), `recorded_by`, `recorded_at`, `idempotency_key` (unique per recorder). **Append-only** (no update/delete/truncate, even for the owner). No mode, no gateway, no receipt.
- Allowed only when the case is `completed` and `refund_amount > 0` (I-3: money is paid out after the booking is cancelled and the plot released).
- Recorded by the **Super Admin and Accounts (FINAL, Q2)** through the explicit action `cancellation.record_refund`; everyone else is denied (see §30).
- Derived view `cancellation_refund_summary`: `refund_amount` (approved), `paid_total = Σ refund_payments`, `remaining = refund_amount − paid_total`, `payment_status ∈ {unpaid, partial, paid}`. **No stored duplicate totals.** The cap is a database rule (above), not only application logic.
- Gateway refunds: not implemented (PGW-008 manual; OI-18 stays closed as manual-only).

## 19. Ledger and documents

- **Ledger (CD-19 still open):** the cancellation calculation never touches the customer ledger. Whether a *paid refund part* should create a ledger entry (and on which side — expected: Debit) is **not frozen**. 3D ships refund payments as their own immutable records; a later additive step can post ledger entries from `refund_payments` (extend `ledger_entries.source_type`, add a `refund` type with its side) and backfill from the append-only rows once Q3 is answered. FR-ACC-002 completeness for refunds waits on that answer.
- **Documents:** the SRS requires only the Money Receipt (no cancellation letter, refund receipt or credit note). **None is built in 3D**; flagged P2/future. Existing receipts remain immutable and untouched.

## 20. Data model proposed (tables, views, RPCs)

**Alters (additive):** `bookings.status` check + guard gain `cancelled`; `plot_status_transitions` +2 rows; `write_audit` +1 event; `emi_instalment_state`, `emi_health_as_of`, `booking_emi_health`/`booking_emi_amounts` re-created with the closed/cancelled exclusion; `rpc_decide_emi_red` re-created with a booking-status guard.
**Tables:** `cancellation_cases` (columns below), `cancellation_government_fees`, `cancellation_other_deductions`, `refund_payments`.
`cancellation_cases`: `id`; `booking_id`+`customer_id` (composite FK to bookings), `plot_id` (snapshot); `booking_status_at_open` (reserved|booked); `origin` (manual|emi_red); `red_approval_id` NULL FK (`origin='emi_red'` ⇔ not null); `state`; `reason` NOT NULL; basis `paid_manual`, `paid_gateway`, `paid_total`, `paid_count`; `commission_amount`, `commission_reason`; GST columns (§9); `total_deductions`; `refund_amount` NULL; `shortfall_amount` NULL; `initiated_by/at`, `idempotency_key`; `approved_by/at/approval_remark`; `executed_by/at`; `withdrawn_by/at/reason`. All NUMERIC(14,2) except GST rate.
Unique/partial indexes: `(initiated_by, idempotency_key)`; one active case per booking; one `completed` per booking; one non-withdrawn case per `red_approval_id`.
**Views:** `cancellation_refund_summary` (§18). **Function:** `app.booking_paid_basis(booking)` (stable; the single definition of amount paid).
**RPCs (all SECURITY DEFINER, search_path pinned, Super Admin check first):** `rpc_open_cancellation_case`, `rpc_approve_cancellation_case`, `rpc_withdraw_cancellation_case`, `rpc_cancel_and_release`, `rpc_record_refund_payment`.
**Triggers:** state-machine guard on cases (legal transitions only; inputs frozen after creation; approval/execution columns written once); deferred consistency check (totals vs children); append-only on children and `refund_payments`; refund cap trigger.

## 21. Permissions

| Action | Who | Mechanism |
|---|---|---|
| open / approve / withdraw case, **Cancel & Release**, approve refund | **Super Admin only** | hard check against the protected system role in each RPC (the single system-protected role, plan D-3); **not** a grantable permission, so the grid can never delegate it |
| record a refund part-payment | Super Admin, or a role holding `cancellation.record_refund` (Accounts by default) — **FINAL, Q2** | same (database function is the authority) |
| view cases / refund summary | Super Admin; roles holding `accounts.view` (scope all) **and** `bookings.view` | RLS; exposes nothing beyond today's payment/booking visibility |
| Customer / Advisor / Investor | none | no policy |
Accounts, Sales Admin, Management get **no** action rights.

## 22. Audit and immutability

- **Business snapshots (the system of record):** cases, deduction rows and refund payments are the immutable reconstruction of the case: initiator + time, reason, basis (manual/gateway/count), commission + reason, GST inputs and final amount, every fee (description/reference), every other deduction (reason), total deductions, refund (or hold + shortfall), approver + time, executor + time (Cancel & Release), withdrawal, Red linkage, and every refund part. Booking `cancelled` and plot `available` are visible on the booking/plot rows and their audit.
- **After creation** the deduction inputs are frozen; after approval nothing but the execution columns and state may change. Corrections are **withdraw + new case** (additive), never an edit. Nothing is deleted.
- **audit_logs:** row-change audit on the four tables (the signed-in Super Admin is the actor), the existing `bookings.updated` / `plots.updated` rows, plus one explicit event `cancellation.executed` (ids of booking, plot, case, red approval) for the multi-table Cancel & Release.

## 23. Replay / idempotency

Each mutating RPC takes a per-actor idempotency key or is state-idempotent: open (key + one-active-case index), approve (state), withdraw (state), Cancel & Release (state `completed` ⇒ replay), refund payment (key + cap). Same key with different details ⇒ conflict.

## 24. Proposed sub-milestones (smallest safe sequence)

| Sub | Scope | Migration | Needs |
|---|---|---|---|
| **3D-A** | foundation: `cancelled` booking status + trusted guard, plot transitions, four tables (empty), amount-paid function, RLS/grants, audit triggers, constraints | 1 (additive) | spec approval; local 3F pushed first |
| **3D-B** | open (manual origin) + calculate + hold + approve + withdraw RPCs; Super Admin UI (cases list, case detail, open form with deduction rows) | 1 | none |
| **3D-C** | **Cancel & Release** (atomic) + EMI-after-cancellation changes (views/health/decide guard) + UI | 1 | none |
| **3D-D** | refund part-payments + ledger Debit + summary status + UI | 1 | **Q2 and Q3 FINAL**; built locally (§30) |
| **3D-E** | Red-approval linkage (`emi_red` origin) + hand-off UI + overall hosted verification | maybe 0–1 | none |
Each: approval → local build/tests → migration review → push approval → hosted ZZ-TEST smoke (a smoke permanently cancels ZZ bookings/plots, so it uses fresh ZZ fixtures and the existing 3C EMI booking only if the user agrees).
**3D-A, 3D-B, 3D-C are built and hosted-verified. 3D-D is unblocked (Q2 and Q3 answered, §30).** Everything marked I-n is built on the frozen interpretation and can be changed additively.

## 25. Tests (outline)

Per sub-milestone: state machine (every legal/illegal transition, terminal states, replays); Super Admin-only enforcement for every role incl. a delegated-permission attempt; formulas (exact decimals, 0.00 refund, hold when deductions exceed, no clamp); GST/fee/other-deduction rows and consistency trigger; amount-paid basis (manual + gateway, failed/pending/needs_review excluded, Reserved = 0); stale basis; atomicity (forced failure ⇒ booking and plot unchanged); lock/race tests as far as one connection allows + hosted overlap; EMI exclusion (no health/Red/overdue after cancel; rows retained); Red link (approved only, one case, withdrawn replacement); refund cap and parallel parts; RLS (anon none, view roles, no direct DML); immutability (owner-level); audit completeness; regression of payments, ledger, receipts, receipt numbering, EMI, gateway, bookings; migration-on-populated-DB additive proof; hosted hash comparison of every pre-existing record.

## 26. Remaining questions (short; full wording in the decisions doc)

| Q | Question | Class |
|---|---|---|
| Q1 | One Super Admin approval for cancellation + refund, or two? | P1 (frozen: one) |
| Q2 | Who may record each refund part-payment? | **ANSWERED (final): Super Admin and Accounts** |
| Q3 | When a refund part is paid, should the customer ledger get a Debit entry? (CD-19) | **ANSWERED (final): yes, a Debit per part** |
| Q4 | Cancellation reason: free text, list, or both? | P1 (frozen: free text, mandatory) |
| Q5 | GST: system-calculated from rate × base, manual final amount, or both? | P1 (frozen: manual final) |
| Q6 | Government-fee reference: mandatory for every fee or only where applicable? | P1 (frozen: optional) |
| Q7 | EMI display after cancellation wording | P2 (frozen: "Closed — booking cancelled") |
| Q8 | What may the Super Admin do from a hold besides withdraw and re-open? | P1 (frozen: nothing else) |
| Q9 | Confirm the interim rule: Cancel & Release is blocked while a gateway payment for the booking is created/pending? (needs_review now ALSO blocks, per client decision; never auto-resolved) | P1 (provisional: **block**) |
| Q10 | Details to record for each refund part (frozen: amount, date, reference) | P2 |

## 27. Interactions

- **3C Red approvals:** linked by id only (never copied or changed); a Red approval can back at most one live/completed case; the approved ZZ-TEST request on hosted stays untouched; decisions on non-booked bookings are refused (new guard).
- **3E gateway / late success:** unchanged and unresolved (CD-23; this item was originally written as CD-17, renamed at the Week 3 closure because CD-17 means gateway refund vs manual). A capture after cancellation becomes `needs_review / booking_not_eligible` with no financial row; a capture while a case is open changes the basis ⇒ stale. No gateway refund is built. **Interim safety rule (user decision, provisional):** `rpc_cancel_and_release` refuses while the booking has any `pg_transactions` row in `created` or `pending` (re-checked under the booking lock, after the basis revalidation); Super Admin must wait for the gateway to confirm or fail it (or use the existing re-check). Posted payments are already part of the paid-basis revalidation. A booking with a `needs_review` order is flagged to the Super Admin as unresolved reconciliation (no financial action is offered or invented). This rule is conservative and provisional pending final client confirmation of Q9.
- **3F:** untouched. Status: **3F-A1 local complete, 3F-B local complete, hosted push not yet approved.** No 3F migration is pushed by this spec.

## 28. Migration decision

**No migration should be written now.** Write 3D-A only after (1) this spec is approved, (2) the I-n interpretations are accepted or changed, and (3) the hosted push of 3F is decided (3D migrations must follow it).

## 29. Interpretation register (FROZEN INTERPRETATIONS to confirm)

| ID | Interpretation (my reading of ambiguous client wording) | Where | Can be changed additively? |
|---|---|---|---|
| I-1 | One Super Admin approval covers cancellation **and** the refund amount; Cancel & Release is a separate action | §13 | yes (add `refund_approvals`) |
| I-2 | On hold: booking stays, plot stays, Cancel & Release is blocked; exit only by withdrawing and opening a corrected case | §12 | yes |
| I-3 | Refund part-payments only after the case is `completed` (Cancel & Release done) | §18 | yes (relax the check) |
| I-4 | **RESOLVED (Q2, final): Super Admin and Accounts**, via the explicit grantable action `cancellation.record_refund` (not a role-name check) | §18, §30 | n/a |
| I-5 | GST: Super Admin enters the final GST deduction; rate/base are stored for the record; no automatic calculation (no rounding rule exists) | §9 | yes |
| I-6 | Commission reason mandatory when the commission amount > 0 | §10 | yes |
| I-7 | Case inputs are immutable once created; any correction = withdraw + new case | §22 | yes |
| I-8 | Payments are not blocked while a case is open; a changed amount-paid basis makes approval/execution refuse until re-opened | §7 | yes |
| I-9 | One Red approval ⇒ at most one non-withdrawn case; a withdrawn case may be replaced | §5 | yes |
| I-10 | Cancellation reason is mandatory free text | §20 | yes (add a list) |
| I-11 | **RESOLVED (Q3, final): each refund part creates a Debit** (`ledger_entry_types.refund = debit`, source `refund_payment`) | §19, §30 | n/a |
| I-12 | No cancellation/refund PDF or receipt | §19 | yes |
| I-13 | Instalments of a cancelled booking are retained and shown as "closed", excluded from overdue/health/Red | §14 | yes |
| I-14 | "Super Admin only" is a hard, non-delegable check (not a permission-grid right) | §21 | yes |
| I-15 | **Strengthened (user):** Cancel & Release is **BLOCKED** while the booking has a gateway transaction in `created` or `pending`. Conservative interim safety rule pending final client confirmation (Q9). Successful posted payments are in the paid-basis revalidation. **SUPERSEDED BY CLIENT DECISION (final local gate): `needs_review` ALSO BLOCKS Cancel & Release** (unresolved gateway money must be reconciled before the plot becomes Available). Blocking states: `created`, `pending`, `needs_review`; `failed` does not block; a success is handled through paid-basis revalidation. Enforced in `rpc_cancel_and_release`; never auto-resolved, gateway row never modified; no late-success handling | §16, §27 | yes (relax later) |
| I-16 | Viewing cases reuses `accounts.view` (all) + `bookings.view`; customers/advisors see nothing | §21 | yes |


## 30. 3D-D — Refund payments (FINAL: Q2 and Q3 answered)

**Client decisions (final):** Q2 — the Super Admin **and** Accounts may record refund parts; all other roles are denied. Q3 — every recorded refund part creates a **Debit** in the customer ledger. Q10 stays as frozen: amount, date, optional reference (no payment mode / bank fields are collected; none are defined).

**Migration:** `20270103100000_refund_payments.sql` (one concern, additive, forward-only). Reference data it adds (all justified): permission action `cancellation.record_refund` (module accounts) + its grant to the role named Accounts (seed adds the same on fresh databases); ledger type `refund` = debit (non-placeholder). It modifies no existing row.

**Table `refund_payments`** (append-only; no PATCH / DELETE; NUMERIC(14,2)): `id`, `case_id` (FK, RESTRICT), `amount` (> 0), `paid_on` (date), `reference` (optional, <= 100), `idempotency_key`, `recorded_by`, `recorded_at`. Unique `(recorded_by, idempotency_key)`. Update / delete / truncate denied for every writer (`app.deny_financial_change`).

**Rules enforced in the database (not only the function):** the case must be `completed`; a refund must be due (approved refund > 0); the sum of parts can never exceed the approved refund (BEFORE-INSERT trigger locks the case row and checks `sum + new <= approved`); a part cannot commit without its ledger Debit (deferred constraint); a ledger `refund` entry must match a real refund part (same case booking, customer, amount) and can exist only for one.

**Function `rpc_record_refund_payment(case, amount, paid_on, reference, key)`** — one transaction: authority (Super Admin, or the action AND accounts.view scope all AND bookings.view/scope) -> validation (amount > 0, 2 decimals, date required) -> idempotency (advisory lock on recorder+key; same payload replays, different payload is a conflict) -> locks in the global order (booking share, then the case row `FOR UPDATE`) -> state (completed, refund due, not already paid in full, amount <= remaining) -> insert part -> insert ledger Debit -> explicit audit event `cancellation.refund_recorded` (plus the row audits `refund_payments.created`, `ledger_entries.created`). Returns the part id, replay flag, cumulative refunded, remaining and derived status. Replays write nothing (no second Debit, no second audit event).

**Derived refund status (no new lifecycle state, nothing stored)** — view `cancellation_refund_summary` gains `refunded_amount`, `remaining_amount`, `refund_status`, `refund_payment_count`, defined only for a `completed` case (NULL otherwise): `not_started` (nothing paid), `partially_paid` (0 < paid < approved), `paid` (paid = approved). **Zero refund:** an approved refund of 0.00 is already satisfied — `refund_status = paid`, remaining 0.00, no payment row can or need be recorded (the UI shows "No refund due").

**Ledger:** credits (payments) are untouched; each part adds one Debit; the ledger shows credit - debit consistently (`customer_ledger_totals` credit and debit columns; no stored balance and no outstanding concept). A refund is **not** a row in `payments`, creates **no receipt** and no receipt number, and involves no gateway call. Gateway refunds remain out of scope (manual, PGW-008).

**Hardening in the same migration:** `app.booking_paid_basis` is no longer executable by `authenticated` (its SECURITY DEFINER callers are unaffected). Other trigger-helper privileges are deliberately not changed here.

**API / UI:** `POST /api/v1/cancellations/{id}/refunds` (action-gated; the database is the authority); the case detail shows Approved refund, Refunded, Remaining, Refund status and the payment history for a completed case; the Record refund payment control appears only when the caller may record and a remaining amount exists.
