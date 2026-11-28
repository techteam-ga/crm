# Week 3 — Closure Register

Date: 2026-10-06 · Basis: the final Week 3 closure audit (read-only, actual code, migrations, tests and read-only hosted queries), approved by the user.

## 1. Classification

| | |
|---|---|
| **WEEK 3 DEVELOPMENT** | **FROZEN / DEVELOPMENT COMPLETE TO CURRENT APPROVED SCOPE** |
| **WEEK 3 PRODUCTION READINESS** | **NOT COMPLETE** |

"Frozen" means no further Week 3 feature work is planned without a new client decision or an external prerequisite. It does **not** mean every requirement is closed, every production blocker is resolved, or the product is ready for UAT or go-live. Every unresolved item is tracked in section 4 (A–F); nothing leaves tracking because Week 4 starts.

## 2. Facts recorded at closure

| Fact | Value |
|---|---|
| Hosted DEV migrations | **26** |
| Local migrations | **26** |
| Local / remote histories | **aligned** (26 of 26 match; no differences) |
| Local-only Week 3 migration | **none** |
| EMI-005 (plot-level EMI indicator) | **no migration**; LOCAL COMPLETE; hosted needs no push |
| Data-integrity audit (hosted, read-only) | **passed, no anomaly** (see 2.2) |
| Hard blocker to Week 4 | **none** |
| Hosted gateway | disabled; mode `test` |
| `pg_cron` | **not installed / not active** (listed as an available extension; not enabled) |
| Real Razorpay | **no call has ever been made**; 3E-E skipped for now |

### 2.1 Week 3 migrations (all HOSTED VERIFIED, in order)

| # | Migration | Scope |
|---|---|---|
| 1 | `20261018100000_bookings_reservations` | Week 2 / M7 booking & reservation (listed for completeness) |
| 2 | `20261025100000_payments_ledger` | 3A payments & ledger |
| 3 | `20261101100000_receipts` | 3B receipts |
| 4 | `20261108100000_emi_mechanics` | 3C EMI |
| 5 | `20261115100000_gateway_foundation` | 3E-A..D gateway foundation |
| 6 | `20261122100000_gateway_posting` | 3E-A..D shared posting core |
| 7 | `20261129100000_project_expenses` | 3F-A1 project expenses |
| 8 | `20261206100000_emi_amounts` | 3F-B EMI amounts |
| 9 | `20261213100000_cancellation_foundation` | 3D-A |
| 10 | `20261220100000_cancellation_workflow` | 3D-B |
| 11 | `20261227100000_cancellation_execution` | 3D-C (Cancel & Release; cancelled-EMI exclusion) |
| 12 | `20270103100000_refund_payments` | 3D-D refund payments |
| 13 | `20270110100000_gateway_settings` | FR-PGW-006 Settings > Payment Gateway |
| 14 | `20270117100000_gateway_rate_limits` | webhook / callback hardening, shared limiter |

### 2.2 Data-integrity result (hosted, read-only SELECTs, nothing mutated)

Relationship checks, not counts alone. Every violation count was **0**:
payments ↔ credit ledger (both directions); receipts ↔ payments (exists, amount equal); duplicate receipt numbers; refund parts ↔ Debit ledger (both directions); refund total vs approved cap; EMI allocations ↔ payments (amount and booking); gateway successes ↔ posted payments (both directions); cancelled bookings ↔ plot release (no cancelled booking holds a plot; no Available plot has an active booking); completed cases ↔ cancelled bookings; cancelled bookings absent from active EMI health and from open amounts (their 4 instalments are kept as history, shown closed).
Reference totals at the time: 53 payments = 53 receipts; 64 ledger rows = 53 credits + 11 refund Debits; 11 refund parts; 32 cancellation cases; 9 allocations; 22 gateway transactions; 0 expenses.

## 3. Requirement status (final, from the closure audit)

Legend: **CLOSED** · **CLIENT BLOCKED** · **EXTERNAL BLOCKED** · **INFRA BLOCKED** · **DEFERRED** · **UAT PENDING**. "UAT PENDING" applies to every role-visible row until the actual-account UAT in section 4-D is done; it is not repeated on each row.

### ACC

| ID | Status | Detail |
|---|---|---|
| ACC-001 | PARTIAL — CLIENT BLOCKED | Implemented: EMI schedule, overdue amounts, receipts, refunds, cancellations, project expenses. Not implemented: booking amount (CD-1) and outstanding balance (CD-2). |
| ACC-002 | PARTIAL — CLIENT BLOCKED | Credit per payment and Debit per refund part exist. No balance is shown; the debit side beyond refunds is a placeholder (CD-19, CD-2). |
| ACC-003 | CLOSED (CD-5 carried) | Receipt + PDF work. The `DEV-RCPT-000001` format is a flagged placeholder (CD-5, before production). The associate field stays empty until Week 4. |
| ACC-004 | CLOSED | Payment plans EMI / Full (Week 2). |
| ACC-005 | PARTIAL — CLIENT BLOCKED | Late-penalty rule undefined (CD-9). Nothing is built, not even a flag. |
| ACC-006 | DEFERRED | GST for associates needs associates (Week 4). |
| ACC-007 | PARTIAL — EXTERNAL BLOCKED | Manual entry CLOSED. Online is foundation-only (fake gateway). |
| ACC-008 | PARTIAL — CLIENT BLOCKED | Operational overdue list and due-date filter exist. The outstanding report needs CD-2; export is Week 5. |

### EMI

| ID | Status | Detail |
|---|---|---|
| EMI-001 | CLOSED for tracking an explicit schedule | The schedule **generator** is CLIENT BLOCKED (CD-6). |
| EMI-002 | CLOSED | Green / Orange / Yellow / Red. The CD-8 edge case shows "Needs a rule" (never guessed). |
| EMI-003 | DEFERRED | Notifications (CD-20, Week 5). |
| EMI-004 | PARTIAL — INFRA BLOCKED | Red approval and the Cancel & Release hand-off are CLOSED. **Automatic Red-request creation depends on the daily check, which is not active (no `pg_cron`).** |
| EMI-005 | CLOSED locally (no migration) | Plot Detail card, layout tile dot, booking detail, EMI list. Cancelled bookings excluded. |
| EMI-006 | CLOSED | Reject keeps the plot; tracking continues. |
| EMI-007 | CLOSED | Decision recorded with user, time, remark. |

### CAN

| ID | Status | Detail |
|---|---|---|
| CAN-001 | CLOSED | Super Admin only; Reserved + Booked; plot Available only at Cancel & Release. |
| CAN-002 | CLOSED | Commission typed in (until Week 4); GST typed; several government fees and other deductions; multi-part refund; Debit per part; Super Admin and Accounts record parts. The default-in-use questions are tracked in A. |
| CAN-003 | DEFERRED to Week 4 | Nothing reverses commission today because no commission exists. Must be re-verified once commission exists (section 5). |

### PGW

| ID | Status | Detail |
|---|---|---|
| PGW-001 | PARTIAL — EXTERNAL BLOCKED | Foundation closed; no real adapter. |
| PGW-002 | Staff-initiated order flow (fake) CLOSED; customer Pay Now DEFERRED (Week 5); real gateway EXTERNAL BLOCKED | |
| PGW-003 | PARTIAL — EXTERNAL BLOCKED | Server-side verification and idempotency built and tested; real signature / header / event compatibility unproven. |
| PGW-004 | Receipt + ledger + EMI CLOSED; notifications DEFERRED | |
| PGW-005 | CLOSED | Failed / pending stored; reconcile screen; re-check (hosted-verified with the fake gateway). |
| PGW-006 | PARTIAL — EXTERNAL BLOCKED | Settings page closed; real Test Connection needs 3E-E; CD-15 open. |
| PGW-007 | DEFERRED | Investor payments (OI-2, Week 5). Not built. |
| PGW-008 | Manual refund CLOSED; gateway refund DEFERRED | CD-17 / OI-18. |

### Project expenses

CLOSED: Add, List, View, per-project totals, current (provisional) permissions. Pending client decisions: production expense heads, edit / void lifecycle, extra fields, final role grants (section 4-A, CD-16). Week 4 does not depend on them.

## 4. Carry-forward register

Nothing here may be dropped.

### A. CLIENT DECISIONS
The deduplicated, current list lives in `CLIENT_DECISIONS_REQUIRED.md` section B5. Unresolved: CD-1, CD-2, CD-3, CD-4, CD-5, CD-6, CD-7, CD-8, CD-9, CD-10, CD-11, CD-14, CD-15, CD-16 (a–d), CD-17, CD-18, CD-19, CD-20, CD-21, CD-22, CD-23, plus the 3D default-in-use questions Q1, Q4, Q5, Q6, Q7, Q8, Q9, Q10. **CD-12 and CD-13 are RESOLVED by the 3D client decisions and are not reopened.**

### B. EXTERNAL RAZORPAY
**3E-E: SKIPPED FOR NOW / EXTERNAL PREREQUISITES PENDING** (not cancelled; must be revisited). Needed:
- Razorpay test credentials (CD-14)
- a public HTTPS staging / webhook URL (CD-22 / OI-15)
- the test / live key strategy (CD-15)
- trusted-proxy hop configuration (`GATEWAY_TRUSTED_PROXY_HOPS`, default 1, hosting-dependent)
- real Razorpay signature / header / event compatibility verification
- real Test Connection (Settings > Payment Gateway, currently disabled)

Until then: no real adapter, gateway stays disabled, mode `test`, FakeGateway only.

### C. INFRA / CRON
**`pg_cron` is NOT ACTIVE.** The automatic EMI daily check is therefore NOT ACTIVE. Current UI colours are derived live from the data. Missing automation affects (1) colour-history generation and (2) automatic Red-request creation. `rpc_run_emi_daily_check` can be run manually by the service role; `rpc_schedule_emi_daily_check` exists but has not been run. Classification: **does NOT block Week 4 development; DOES block EMI-automation UAT and go-live readiness.** Activation needs a separate explicit approval. Also infra: hosting / staging host (OI-15, CD-22).

### D. ACTUAL-ACCOUNT UAT (OPEN)
| Role | Actual-account proof |
|---|---|
| Super Admin | **PROVEN (live sessions)** |
| Anonymous | **PROVEN (live denials: pages redirect to login, API routes 401)** |
| Accounts | **PENDING** |
| Management | **PENDING** |
| Sales Admin | **PENDING** |
| Property Advisor | **PENDING** |
| Investor | **PENDING** |
| Customer | **PENDING** |

Local automated tests and hosted rolled-back claim simulations are valid evidence of the rules but are **not** actual-account UAT and must not be recorded as such. Required before UAT sign-off: one real session per pending role, covering visible and hidden screens in every Week 3 area, API / RLS denials, and for Accounts a real payment, receipt and refund-part recording. No permanent role users have been created on hosted.

### E. PRODUCTION HARDENING
| Item | Classification |
|---|---|
| Real Razorpay compatibility | BLOCKS PRODUCTION |
| Trusted-proxy hop count (hosting) | BLOCKS PRODUCTION |
| Login limiter still in-process (the gateway limiter is shared) | BLOCKS PRODUCTION |
| CSP not set | BLOCKS PRODUCTION |
| Actual-account UAT | BLOCKS UAT |
| Limiter key secret salt (optional) | SAFE TO DEFER |
| Helper-function ACLs (trigger helpers keep default PUBLIC execute; `app.booking_paid_basis` was already restricted in 3D-D) | SAFE TO DEFER (not reachable through the API) |
| PDF prints amounts as "INR" (standard fonts cannot encode ₹; `pdf-lib` is pure JavaScript, safe on serverless) | SAFE TO DEFER, note for production |

None of these blocks Week 4.

### F. DEFERRED TO WEEK 5 (do not pull into Week 4)
Customer Pay Now (portal) · notifications (CD-20) · gateway refund (CD-17 / OI-18, where applicable) · investor payments (OI-2) · reports (including outstanding / billed / pending) · dashboards / widgets · FR-NOT-001.

## 5. Week 4 planning — soft dependencies

**NO HARD WEEK 3 DEPENDENCY BLOCKS WEEK 4.** The Week 4 scope (ASC, COM, PAY, CAR, SLS-001, SET-001..003/006) has no unfinished Week 3 prerequisite. These are soft dependencies and open questions for the Week 4 plan. **They must not be decided silently.**

1. **Commission base.** The SRS example uses "a ₹1,00,000 plot", but the meaning of rate, discount and total price is undefined (CD-2).
2. **Commission trigger.** Whether commission is generated at booking confirmation or by a payment-related event is not frozen.
3. **Sales-count definition.** Whether a "sale" for SLS / promotion counts is Booked or a completed / Sold booking (CD-18; booking completion has no FR id and is not built).
4. **Advisor "own" scope.** "Own customers / own EMI" needs the associate hierarchy (CD-21); until then Advisor sees none (fails closed).
5. **Cancellation commission (CAN-003 / COM-006).** Commission is typed in on a cancellation today. Re-verify, once commission exists, that nothing is clawed back and decide whether the typed field links to the commission module.

Also: receipts carry an empty "associate" field until bookings gain an associate (Week 4); the shared infrastructure items (notifications, `pg_cron`) belong to Week 5 and section 4-C.

## 6. Historical documents

The per-sub-milestone Week 3 notes were written at the time of each build and are preserved as history. Where a later hosted validation closed the item, a "Later status" line was added at the top instead of rewriting the original. This register and `CLAUDE.md` are the authoritative current status.
