# Week 3 — Payments, Receipts, Ledger, EMI, Cancellation/Refund, Razorpay — PLANNING SPECIFICATION

Status: **PLAN ONLY. No code, no migration, hosted DEV untouched, ZZ-TEST rows untouched.** Needs the user's approval before any sub-milestone starts.

> **Later status (2026-10-06, Week 3 closure):** This plan was executed: 3A, 3B, 3C, 3D, 3E-A..D and 3F-A1 / 3F-B are built and hosted-verified. Decisions CD-12 and CD-13 in the table below were RESOLVED by the 3D client decisions (`WEEK_3D_CLIENT_DECISIONS.md`); the remaining open list is `CLIENT_DECISIONS_REQUIRED.md` section B5. CD-17 is gateway refund vs manual; the late-success item is CD-23. 3E-E is SKIPPED FOR NOW / EXTERNAL PREREQUISITES PENDING. The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.
Sources re-read: `Signature_SRS_v1.2_Final.pdf` (§9.5–9.7, 9.19, 10.2/10.8/10.10, 12.5, 13, 14, Tables 9/12/14/18/20/28, SEC-05/06/07/09/13) and `Signature_Phase_Wise_Plan_v1.0.pdf` (§4.3, Tables 3–5). Where the SRS is silent the item is marked **CLIENT DECISION REQUIRED (CD-n)**.

## 1. Requirement matrix

Plan §4.3 scope: ACC-001..008, EMI-001..007, CAN-001..003, PGW-001..008. Deliverables: record payment; receipt PDF with unique number; customer ledger; EMI schedule; daily EMI check; Red approval; cancellation + refund; **project expenses**; Razorpay test mode. Client inputs the Plan itself says are needed: receipt number format, late-penalty rule, Razorpay account/keys, Open Items 14 and 18.

Legend — Spec: **F** fully specified · **P** partly · **U** unresolved.

| ID | Feature (exact SRS wording → meaning) | Actors / permission (Table 9, seeds) | Preconditions | Inputs | State change | Audit | Depends on | Spec |
|---|---|---|---|---|---|---|---|---|
| ACC-001 | Track booking amount, EMI schedule, outstanding balance, overdue, receipts, refunds, cancellations, project expenses | SA Full · Mgmt View · Accounts Full · Sales View (`accounts`) | bookings exist | — | read models | — | price definition (CD-2) for "outstanding" | **P** |
| ACC-002 | Complete debit/credit ledger for every customer | same; Customer **own** | a customer | postings from payments/refunds/reversals | append-only `ledger_entries` | SEC-09 | what is a debit (needs price, CD-2) | **P** |
| ACC-003 | Uniquely numbered PDF money receipt for every payment, linked per Fig. 6 (project, plot no., customer, associate, payment type, amount, payment mode, txn reference, receipt no., date, collected by) | Accounts Add; Customer own download (CPT-004, Wk5) | a successful payment | — | `receipts` row + PDF in private bucket | yes | number format (CD-5); associate (Wk 4) | **P** |
| ACC-004 | Payment plans EMI and Full Payment | — | already stored at booking (Wk 2) | — | none new | — | — | **F** |
| ACC-005 / SET-004 | Late-payment penalty optional; Admin enables/disables and configures | Super Admin (Settings) | — | on/off + "rule" | setting only | setting change audited | rule undefined (CD-9) | **U** |
| ACC-006 | GST optional for Associate/Broker; never blocks a transaction | — | — | — | none | — | associates (Wk 4) | **F** (no computation specified) |
| ACC-007 | Manual entry default; online added (PGW) | Accounts | — | see P15 | — | — | — | **F** |
| ACC-008 | Outstanding/Overdue report by project, customer, due date (P16) | Accounts/SA/Mgmt/Sales view; Advisor own | schedule + price | filters | read only | — | price (CD-2), EMI inputs (CD-6) | **P** |
| (P15) | Record Payment: booking, amount, mode, txn ref, date → "Save & Generate Receipt" | `accounts.add` | booking exists, not cancelled | as listed + payment type (Fig 6) | payment, ledger credit, receipt, EMI paid_amount | yes | masters (CD-4) | **P** |
| (UC06) | Payment → "Receipt, ledger, EMI updated" | Accounts | | | atomic | | | **F** |
| EMI-001 | Track every EMI due month and whether paid on time | `emi` | schedule exists | — | `emi_instalments` | — | schedule inputs (CD-6) | **P** (monthly implied by "due month") |
| EMI-002 | Colours Green → Orange (1 missed) → Yellow (2) → Red (3 consecutive) | system | instalments | — | per-booking indicator | yes | — | **F** (edge cases CD-8) |
| EMI-003 | Automatic notification to customer **and** associate on every missed EMI | system | — | — | notification rows | — | notifications (Wk 5), associates (Wk 4) | **P** |
| EMI-004 | At Red → plot sent for Super Admin approval; only after approval plot returns to Available; refund per CAN-002 | Super Admin (`emi_red.approve`, seeded) | Red | decision + remark | `emi_red_approvals`; on approve → cancellation | yes (EMI-007) | cancellation (3D) | **F** |
| EMI-005 | Colour shown beside plot status, separate indicator | all with view | — | — | none | — | — | **F** |
| EMI-006 | Reject → plot stays; tracking continues | Super Admin | pending approval | remark | decision recorded | yes | — | **F** |
| EMI-007 | Approval/rejection recorded with user, date/time, remark | Super Admin | | remark | immutable decision | yes | — | **F** |
| CAN-001 | Plot cancellation with automatic inventory release (plot → Available) | UC10: Super Admin / Accounts; P13: bookings **Edit** | booking active | reason? | booking cancelled, plot Available | yes | actor conflict (CD-12) | **P** |
| CAN-002 | Refund = amount paid − commission − GST − government fee; remainder returned | Accounts (`/refunds/{id}/mark-paid`) | cancellation | the three deductions | `refunds` calculated → paid | yes | source of the three amounts (CD-13) | **P** (formula F, inputs U) |
| CAN-003 | Commission already paid to an associate is not reversed/clawed back | — | — | — | none | — | commission (Wk 4) | **F** |
| PGW-001 | Online payment (Razorpay proposed) in addition to manual | gateway | — | — | — | — | account/keys (CD-14) | **P** |
| PGW-002 | Customer pays booking amount or EMI due online (Pay Now) | Customer / staff (`POST /pg/orders`) | a due exists | due reference | order created | yes | portal is Wk 5 → staff-initiated in Wk 3 | **P** |
| PGW-003 | Success only after **server-side** verification of signature/webhook; browser success never marks paid | — | — | — | — | — | — | **F** |
| PGW-004 | On verified payment: PDF receipt, ledger entry, EMI status, notify customer and associate | system | verified | — | atomic + async PDF | yes | notifications (Wk 5) | **P** |
| PGW-005 | Failed and pending payments stored with status; Accounts "Online Payments" screen to reconcile (P18, Re-check Status) | Accounts View + `payment.reconcile` (seeded) | — | — | `pg_transactions` | yes | — | **F** |
| PGW-006 / SET-007 | Enable/disable gateway, keys, test mode until go-live | Super Admin | — | toggle, mode | settings | yes | **SEC-07 conflict** (CD-15) | **P** |
| PGW-007 | Investor payments via gateway — only if confirmed (OI-2) | — | — | — | **not built** | — | OI-2 | **U** |
| PGW-008 | Refund recorded manually by default; gateway refund optional (OI-18) | Accounts | — | — | manual only | yes | OI-18 | **F** (manual) / **U** (gateway) |
| P32 | Project Expenses: per project, Add/Edit/Delete (Table 20: project, head, amount) | `accounts`? (not stated) | project | project, head, amount | `project_expenses` | yes | expense heads list (CD-16) | **P** |
| P19/P20/P21 | Refund list; Receipt list ("Generate Receipt"); Customer Ledger (PDF/Excel export) | as above | | | | | export format | **P** |
| (BKG complete) | `POST /bookings/{id}/complete` / P13 "Mark Registration Complete" | bookings Edit | full payment (Fig 5 step 11) | — | booking completed, plot Sold? | yes | total price (CD-2); no FR id, not in Plan §4.3 | **U** |

Not in Week 3: commissions/payouts/incentives (Wk 4), notification UI, customer portal Pay Now button, reports/dashboard widgets (Wk 5). Week-3 behaviours that need those (EMI-003, PGW-004 notifications, associate column on receipts) are delivered partially and flagged.

**Payment verification** (manual): the SRS defines **no** maker-checker for a manual payment; Accounts saving it is the entry (UC06). Only gateway payments are "verified" (signature) and investor payments (INV-011, Week 5). Do not invent an approval step.

## 2. Week 2 → Week 3 open decisions (A–G)

| # | Question | Does the SRS answer it? | Status |
|---|---|---|---|
| A | What is the "required payment"? | FR-BKG-002 says a reservation can expire "without the required payment"; §10.2/UC04 sequence: Reserve → customer → KYC → **price confirmation → booking amount → money receipt → Plot Booked**. So a booking amount precedes Booked, but **no amount, percentage or rule is given**; Table 20 `bookings` has no booking-amount field; Table 18's ₹1,00,000/₹20,000 figures are sample data (SRS §1 says mockup/example numbers are not business figures). | **CD-1** — Week-2 code confirms without payment; once payments exist, gating Booked on a booking-amount payment needs the rule. Existing ZZ-TEST booked row has no payment. |
| B | What is `rate`? | Table 20: plots.rate and bookings.rate "per plot and per customer" (FR-BKG-003). No unit, no total-price formula, no area multiplication anywhere. | **CD-2** |
| C | What is `discount`? | FR-BKG-003 "Rate and Discount are captured". Nothing on amount vs %, per area, caps. | **CD-2** |
| D | Reservation hold period | Table 20 `reserved_until`; nothing on duration. 48 h is our flagged placeholder. | **CD-3** (stays placeholder) |
| E | KYC required before reservation / confirmation / payment / completion? | FR-CRM-004 KYC upload; Fig 5/UC04 show a "KYC Verification" step between customer registration and price confirmation. No verification status, approver, mandatory document set, or blocking rule. | **CD-7** — KYC is **not** enforced anywhere |
| F | When a reservation expires | FR-BKG-002 / Fig 5 exception: "an authorized user releases the plot". Fig 12 (the only scheduled job) covers EMI only. So **manual release** is the SRS-literal answer; automatic release and grace period are not mentioned. | Manual = **specified**; auto/grace = **CD-3b** |
| G | Cancellation/refund | FR-CAN-001..003, FR-EMI-004, UC10, P14, P19. Specified: plot → Available; refund = paid − commission − GST − govt fee; no clawback of paid commission; manual refund default. Not specified: who may cancel (UC10 says Super Admin/Accounts; P13 says bookings Edit — Accounts holds bookings **View** only in seeds), which booking states may be cancelled (reserved? booked? completed?), where the three deduction amounts come from, GST rate, govt-fee amount, whether partial refunds/approval exist, whether plot status ever shows "Cancelled" (Table 25 has the colour; CAN-001 says it returns to Available; FR-RPT-003 counts "cancelled"). | **CD-12, CD-13** |

## 3. Confirmed business rules (usable now)
1. Payment plans: EMI or Full Payment (done in Week 2).
2. Manual entry is the default; online is in addition (ACC-007, PGW-001).
3. Every payment gets a **uniquely numbered PDF receipt**; receipts are **never deleted; corrections are reversal entries** (ACC-003, SEC-13).
4. Ledger is debit/credit per customer; payment posts a ledger entry (ACC-002, PGW-004).
5. Missed-EMI colours and the 1/2/3-consecutive rule; Red → Super Admin approval; approve → plot Available + refund; reject → stays, tracking continues; decision logged with user, time, remark (EMI-002..007).
6. Daily scheduled job ("e.g. 12:30 AM"): find instalments whose due date has passed and are not fully paid → count consecutive per booking → set colour → notify → at Red create approval request → penalty only if enabled (Fig 12).
7. Refund = paid − commission − GST − government fee; refund recorded manually by default (CAN-002, PGW-008).
8. Paid commission is never clawed back (CAN-003).
9. Gateway: success only after server-side signature/webhook verification; failed/pending stored with status; Accounts reconcile screen; test mode until go-live; no card data stored (PGW-003/005/006, SEC-06).
10. Financial entries, approvals and setting changes are audited (SEC-09); keys live only in server environment variables (SEC-07).

## 4. CLIENT DECISIONS REQUIRED
| CD | Decision | Blocks |
|---|---|---|
| CD-1 | What payment (amount/%, type) must exist before a booking is Booked, and what keeps a reservation alive? | gating of confirm; "booking amount" |
| CD-2 | Meaning of `rate` (per area / total / other) and `discount` (amount / % / per area), how total booking price is derived (area × rate? premium charges? discount order?), rounding | outstanding balance, schedule amounts, ledger debits, completion, overdue report |
| CD-3 / 3b | Final reservation hold (value + unit); automatic release / grace period? | settings only |
| CD-4 | Payment **modes** and payment **types** lists (masters are empty by design); is txn reference mandatory per mode | Record Payment in production |
| CD-5 | Receipt number format (prefix, per-year/project series, gapless?), company details/logo/signature on receipt, language/layout | receipts in production |
| CD-6 | EMI schedule inputs: number of instalments, amount rule, first due date, frequency (monthly implied), down/booking amount, interest or none | schedule generation, EMI UI |
| CD-7 | KYC rule (verification step, mandatory documents, which actions it blocks) | optional gating |
| CD-8 | EMI edge cases: does a partial payment count as missed (Fig 12 says "not fully paid" ⇒ yes)? does paying an old overdue instalment reset the colour? "consecutive" when a later instalment is paid before an earlier one? timezone/cut-off (proposed Asia/Kolkata date) | daily check details |
| CD-9 | Late-penalty rule (flat/%/per day/grace/cap) | penalty calculation (setting only until then) |
| CD-10 | Overpayment / advance payment: allowed? refunded? applied to later dues? | amount validation |
| CD-11 | Payment correction: who may reverse a payment, reason required, approval? | reversal flow |
| CD-12 | Who may cancel (Super Admin only? Accounts? role with bookings.Edit?) and from which booking states; is "Cancelled" ever a plot status | cancellation |
| CD-13 | Source of the refund deductions (commission, GST, government fee): entered manually, or derived from the commission module / rates; GST rate; any approval step; partial refunds | refund calculation |
| CD-14 | Razorpay account, test/live keys, which payments go online, who bears the 2% + GST fee (OI-14), payment methods, capture mode | gateway |
| CD-15 | SRS tension: FR-SET-007/P39 "API keys configured in Settings" vs SEC-07 "keys only in server environment variables". Recommendation: env vars only; Settings holds enable/disable + mode + "configured?" indicator | gateway settings |
| CD-16 | Project expense heads and permission (module `accounts`?), may expenses be edited/deleted (P32 lists Edit/Delete) | expenses |
| CD-17 | Refund by gateway vs manual transfer for online payments (OI-18) | gateway refunds |
| CD-18 | Booking completion ("Registration complete"): what it requires and whether plot becomes Sold (no FR id) | completion |
| CD-19 | Ledger convention: confirm debit = amount owed by the customer, credit = amount received (customer-account perspective) | ledger |
| CD-20 | Notifications: build a minimal `notifications` table in Week 3 (so EMI-003/PGW-004 fire) or defer all to Week 5; associate recipient exists only from Week 4 | EMI-003, PGW-004 |
| CD-21 | Advisor "My Payments"/own EMI: whose customers are "own" (needs associate relationship) | Advisor access |
| CD-22 | Staging host / public webhook URL (T-2/OI-15) and PDF runtime limits | Razorpay test, PDF |
| CD-23 | Resolution of a gateway payment that succeeds after the booking was cancelled (added at the Week 3 closure; the 3D plan had used the number CD-17 for this, which is only gateway refund vs manual) | late gateway success |

## 5. Proposed data model (all new tables: RLS on, default deny; no INSERT/UPDATE/DELETE privilege for end users; writes through SECURITY DEFINER functions that re-check permission/scope like the Milestone-7 pattern)

**Money representation:** `numeric(14,2)` (matches CLAUDE.md and existing columns), INR only (no currency column except gateway rows), `check (amount > 0)` for postings. **Never** `float`/`real`/`money`. No rounding is performed anywhere because the SRS defines none: inputs with more than 2 decimals are rejected (existing zod `money` rule), and no feature that needs rounding (percent discount, penalty, interest) is built until its rule exists. In TypeScript no floating arithmetic on money: calculations happen in SQL; the app formats; Razorpay paise is computed in SQL as `(amount * 100)::bigint` (exact).

| Table | Purpose | Key columns | Constraints / immutability | Indexes / uniqueness | Audit | RLS |
|---|---|---|---|---|---|---|
| `payments` | one row per **successful** receipt of money (manual or gateway) | id, booking_id FK, customer_id FK (must equal booking's), installment_id FK null (null = booking amount/full payment), amount numeric(14,2) >0, payment_type_id & payment_mode_id (master FKs), txn_ref, payment_date date, source ('manual'\|'gateway'), pg_transaction_id FK null unique, idempotency_key, collected_by FK users, created_at | **append-only** (trigger refuses UPDATE/DELETE for everyone); booking must not be cancelled/released | unique(created_by, idempotency_key); unique partial(pg_transaction_id); (booking_id), (customer_id, payment_date) | `payments.created` (row trigger; explicit system-actor writer for webhook path) | select: `accounts.view` + scope all / own (customer's linked login) |
| `payment_reversals` | SEC-13 correction | payment_id FK **unique**, reason, reversed_by, reversed_at | append-only; one reversal per payment | unique(payment_id) | yes | same |
| `receipts` | 1:1 with payment | id, payment_id FK **unique**, receipt_no **unique**, snapshot jsonb (the 11 Fig-6 fields + company profile at issue time), pdf_status ('pending'\|'ready'\|'failed'), pdf_storage_key, pdf_sha256, issued_at, issued_by | snapshot/receipt_no/payment_id immutable; only pdf_* may change (pending→ready/failed, regenerate allowed, same snapshot) | unique(receipt_no), unique(payment_id) | `receipts.created`, `receipts.accessed` (explicit, like KYC) | as payments; file via server signed link only |
| `receipt_counters` | gapless numbering | key (e.g. series), last_no | updated only inside the posting function under row lock; allocation rolls back with the payment | pk(key) | — | no access |
| `ledger_entries` | debit/credit ledger | id, customer_id, booking_id, entry_type, debit, credit (exactly one >0), source_type + source_id + leg, posted_at, posted_by | append-only; **unique(source_type, source_id, leg)** = idempotent posting | (customer_id, posted_at, id) | `ledger_entries.created` | as payments |
| `customer_ledger` (view, security_invoker) | running balance per customer | window sum over (posted_at, id) | computed, never stored ⇒ cannot drift; Excel/PDF export reads it | — | — | caller's RLS |
| `emi_instalments` | Table 20 | booking_id, seq, due_date, amount, paid_amount, status ('pending','partial','paid','overdue','void') | amount/due_date/seq immutable; paid_amount changes only inside posting/reversal functions, `0 ≤ paid ≤ amount` | unique(booking_id, seq) | yes | scope all/own |
| `booking_emi_status` | EMI-health indicator (SRS Table 20 puts colour on instalments, Fig 12 per booking — we store per booking) | booking_id pk, consecutive_missed, colour, evaluated_on | written only by the daily function | — | yes | as above |
| `emi_check_runs` | idempotent daily job | run_date pk, started_at, finished_at, bookings_processed | one run per date | pk(run_date) | yes | admin |
| `emi_red_approvals` | Table 20 | booking_id, requested_at, decision ('pending','approved','rejected'), decided_by, decided_at, remark | at most one **pending** per booking (partial unique); decision immutable once set; `remark` recorded (EMI-007) | partial unique(booking_id) where pending | yes (approval = SEC-09) | `emi` view; decide needs action `emi_red.approve` |
| `cancellations` | CAN-001 | booking_id **unique**, source ('manual'\|'emi_red'), cancelled_by, cancelled_at, reason | immutable | unique(booking_id) | yes | bookings/accounts view |
| `refunds` | CAN-002 | booking_id unique, amount_paid (snapshot of net paid), commission, gst, govt_fee (numeric ≥0), refund_amount (= paid − deductions, `check ≥ 0`, enforced by a generated/checked column), status ('calculated'\|'paid'), method ('manual'; 'gateway' only if OI-18), paid_at, paid_by, paid_ref | deductions/amount immutable after calc; status calculated→paid only, once | unique(booking_id) | yes | `accounts` scope |
| `pg_transactions` | PGW-005 | id, booking_id, installment_id null, customer_id, amount numeric + amount_paise bigint (check = amount*100), currency 'INR', gateway_order_id **unique**, gateway_payment_id **unique partial**, status ('created','pending','success','failed','amount_mismatch'), signature_verified bool, failure_reason, created_by | success is terminal/immutable; amount/order id immutable | unique(order_id), unique partial(payment_id) | yes (system actor) | `online_payments` view; reconcile action |
| `pg_webhook_events` | replay protection | event_id **unique** (Razorpay event id), event_type, order_id, payload_sha256 (no raw PII), received_at, processed_at, outcome | append-only | unique(event_id) | yes | no end-user access |
| `project_expenses` | P32 | project_id, head (master item), amount, created/updated by | edits/deletes allowed by SRS (P32) ⇒ soft-void + audit before/after, never hard delete | (project_id, created_at) | yes | `accounts` |
| bookings (alter) | extend lifecycle | status adds `cancelled` (and `completed` only after CD-18) | guard trigger gains `reserved/booked → cancelled`; plot transitions `booked → available` via new `via='cancellation'` | — | existing | existing |
| settings (rows) | flags | `accounts.late_penalty_enabled`=false (rule undefined), `payments.gateway_enabled`=false, `payments.gateway_mode`='test', receipt format & company profile (flagged PLACEHOLDER until CD-5) | — | — | setting changes audited | existing |

Masters: `payment_mode`, `payment_type`, `expense_head` (types exist/empty; values = CD-4/CD-16; DEV tests use ZZ-TEST items).

## 6. Payment lifecycle
**Manual:** Accounts submits {booking, [installment], type, mode, amount, txn_ref?, date, idempotency key} → `rpc_record_payment` (one transaction): permission+scope → lock booking row → validate booking active, amount>0 and ≤ 2 dp, instalment remainder (reject overpay of an instalment; overall overpayment CD-10) → insert payment → allocate to instalment → ledger credit (idempotent key) → allocate receipt number (counter lock) → insert receipt (snapshot) → commit. After commit the server renders the PDF, uploads to private bucket, sets `pdf_status=ready` (retry safe; regenerate from snapshot). A payment never exists without ledger+receipt rows; the PDF may lag.
**Gateway:** `pg_transactions` created → pending → success | failed (an order may see several failed attempts before success); only a verified event moves it to success, inside the same atomic function that does the manual steps. Success rows are immutable.
**Reversal:** separate `rpc_reverse_payment` creates reversal row + opposite ledger entry + instalment paid_amount rollback; original rows untouched (SEC-13).

## 7. Booking ↔ payment integration
- Payments reference a booking; allowed for `booked` bookings (and reservations only if CD-1 says the booking amount is paid at reservation — **not assumed**).
- Plot status never changes because of a payment in 3A/3B. Whether Booked requires a booking-amount payment is CD-1; Week-2 behaviour stays until decided.
- Cancelled/released bookings reject new payments; a gateway success that arrives after cancellation is stored and flagged for manual refund review (state `needs_review`, no auto-posting).
- Booking "financial summary" is a **read model** (total paid, reversals, refunds) — total price/outstanding appear only after CD-2.

## 8. Receipts
Fields (Fig 6): project, plot no., customer, associate (**null until Week 4**), payment type, amount, payment mode, txn reference, receipt no., date, collected by — plus company name/address/logo only if provided (P39 "logo, address"). Snapshot stored at issue; PDF re-renderable and byte-stable content. Server-side PDF in the Node runtime (pure-JS library; embed Inter for ₹; Indian grouping); private bucket `receipts`, server-generated keys, 60-second signed links, access audited (`receipts.accessed`, same pattern as KYC). **No tax invoice, GST computation or legal template is invented.** Number format = CD-5; until then a flagged placeholder in `settings`, receipts labelled DEV, and no production use. Gapless counter inside the posting transaction (a gap-tolerant `sequence` is the alternative if the client says gaps are fine). Hosting caveat (T-2): PDF CPU/memory limits on Netlify/Cloudflare.

## 9. EMI / schedule
Specified: instalment fields, monthly "due month", colours, daily job, consecutive-missed counting, Red request, no automatic release. **Not specified:** number of instalments, amount rule, first due date, down payment, interest, penalties (only optional/undefined), grace, partial-payment semantics beyond Fig 12's "not fully paid", reset rules (CD-6, 8, 9). Plan: build the **mechanics** (tables, status derivation, daily function with an explicit `as_of` date, Red request, approve/reject) against an explicitly supplied schedule; the schedule **generator UI** waits for CD-6/CD-2. The daily job is a SQL function scheduled with `pg_cron` (CLAUDE.md lists pg_cron as Week 3+), idempotent per run date, timezone Asia/Kolkata, time = CD (SRS says "e.g. 12:30 AM"). Penalty step is a no-op unless enabled **and** a rule exists.

## 10. Cancellation / refund
Flow: authorised user cancels a booking → booking `cancelled`, plot `booked → available` (new transition path `cancellation`; same guard pattern as `booking`), unpaid future instalments void, `cancellations` row; refund record created in `calculated` with `paid = net successful payments`, deductions **entered by an authorised user** (commission, GST, govt fee) and the system performs only the SRS subtraction (`refund = paid − deductions`, must be ≥ 0) → Accounts "Mark Refund Paid" (txn ref) → ledger debit posted at that moment; paid commission is never reversed (CAN-003). Red approval **approve** runs the same cancellation (`source='emi_red'`). Refund is manual only (PGW-008); gateway refunds stay out of scope until OI-18. Open: CD-12 (actor/states), CD-13 (where the deductions come from).

## 11. Razorpay architecture (nothing built yet, no real payment)
```
Browser ──(Pay for a due)──> POST /api/v1/pg/orders ──> Razorpay Orders API (amount in paise, INR, receipt=our ref, notes=ids only)
   <── order_id + key_id ──┘                                         │
Browser Razorpay Checkout (UPI/card/netbanking) ─────────────────────┤  card data never touches Signature (SEC-06)
Razorpay ──webhook payment.captured (+failed)──> POST /api/v1/pg/webhook (public path, no session)
   1 read RAW body; verify X-Razorpay-Signature = HMAC-SHA256(raw, WEBHOOK_SECRET) with timing-safe compare — reject before any DB work
   2 call SECURITY DEFINER rpc (service_role only): insert pg_webhook_events(event_id unique) → if seen: no-op 200
   3 lock pg_transactions row; check order id, amount_paise and currency equal the stored order; else status amount_mismatch (no posting)
   4 atomic: payment + ledger + receipt number + instalment update + status success   5 async PDF + notification
```
- Secrets: `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (server only, `src/server/env.ts`); `key_id` returned in the order response (not `NEXT_PUBLIC_*`); keys never in DB/Settings/logs (CD-15). Settings = enable/disable + test/live + "configured" flag.
- Browser handler callback is **never** trusted: it only asks the server to re-check; the server may verify the checkout signature (`order_id|payment_id`) or fetch the payment from Razorpay, then use the **same idempotent function**. Webhook is the source of truth.
- Idempotency/replay: unique event id, unique gateway order/payment ids, row lock; duplicate or concurrent callbacks yield one payment. Retry handling: webhook always answers 2xx after durable recording; unprocessable cases stored for reconcile (P18 "Re-check Status" calls Razorpay server-side).
- Metadata sent to Razorpay: internal ids only (no names/phones). Raw payloads are not stored (hash + minimal fields) because they contain customer contact data.
- Needs: auto-capture enabled (payment.captured), public HTTPS URL for the webhook (CD-22), test keys (CD-14).

## 12. Permissions / RLS plan (existing seeds; nothing broadened)
Modules already exist (unreleased): `accounts`, `emi`, `online_payments`; special actions `emi_red.approve`, `payment.reconcile` exist.
| Role | accounts (payments/receipts/ledger/refunds/expenses) | emi | online_payments | bookings cancel |
|---|---|---|---|---|
| Super Admin | full | full + Red approve | full | yes |
| Management | view all | view all | view all | no |
| Accounts | **full** (Record Payment = add; reversal/refund = edit) | **full**; Red view only (no approve action seeded) | view + reconcile | no (bookings view only — CD-12) |
| Sales Admin | view all | view all | view all | bookings Full ⇒ could cancel only if CD-12 says so |
| Property Advisor | **none** (Table 9) | view, scope **own** ⇒ fails closed until associates exist (CD-21) | none | no |
| Customer | view **own** (own receipts, via `customers.user_id`) — no UI until Week 5 | own EMI | none seeded ("Pay own dues" not expressible) | no |
| Investor | none | none | none (OI-2) | no |
Rules: select policy = `has_permission` + scope; `own` = rows of the customer record linked to my login; any other scope fails closed; writes only via definer functions that re-check permission, scope and booking visibility; webhook/daily job run as service role through functions that refuse anything but service_role. Cancellation permission = CD-12 (interim: Super Admin only, no grant widening).

## 13. UI plan (Emerald Luxury components only; no fake figures)
- **Payments** (`/payments`): list + filters (project, customer, date, source) + stat cards from real totals; **Record Payment** dialog/page (P15); payment detail with receipt link.
- **Receipts** (`/receipts`, P20): list with Fig-6 fields, Download PDF, regenerate.
- **Customer Ledger** (P21): table with running balance, PDF export; Excel export deferred to the Week-5 exporter.
- **Booking detail**: new "Payments & ledger" section (total paid, receipts); price/outstanding **hidden until CD-2**.
- **EMI / Outstanding** (P16): colour badges (Table 25 colours), filters; **EMI Red Approvals** (P17); empty states until schedules exist.
- **Cancellation / Refunds** (P14/P19): cancel dialog with confirmation, refund calculation form (3 deduction inputs), Mark Refund Paid.
- **Online Payments** (P18): reconciliation list, Re-check Status.
- **Settings**: gateway on/off + mode + "configured"; late-penalty toggle (disabled until rule); company profile (logo/address) for receipts.
- **Expenses** (P32): per-project list/add/edit/void.
- Nav: Payments, Receipts, Expenses groups under "Finance", permission-driven.

## 14. Test plan
**Local (unit + PGlite + Playwright, no network):** permissions per role and fail-closed own scope; invalid amounts (0, negative, >2 dp, huge); idempotency replay (same key → same payment; different payload → error); duplicate/concurrent submits (single-connection limits stated honestly: unique indexes + lock logic proved, true parallelism only on hosted); payment atomicity (force failure after each step → nothing persists, receipt number not consumed); append-only triggers (UPDATE/DELETE refused even for owner); reversal exactly once and ledger net zero; ledger running balance == sum; receipt uniqueness and gapless allocation; instalment allocation, partial payment, overpayment rejection; EMI colours for 0/1/2/3 missed, edge cases per CD-8, daily-job idempotency per date with injected `as_of`; Red approve/reject + audit with remark; cancellation lifecycle (plot Available, payments untouched, instalments void, no new payments); refund formula (paid − deductions ≥ 0, immutable, mark-paid once, ledger debit once); gateway: HMAC verification with test secrets (valid, forged, wrong secret, altered body, missing header), amount/currency/order mismatch, webhook replay, unordered events (failed after success), unknown order; RLS matrix per role; audit rows (system-actor writer) with no secrets; PDF builder (content/snapshot, ₹ glyph, Indian grouping); Razorpay adapter behind a port with a fake.
**Hosted DEV real-stack (after migration approval, ZZ-TEST data only):** apply migration; real parallel duplicate manual submissions; real parallel webhook deliveries (synthetic payloads signed with the **test** webhook secret — validates logic and replay without a real payment); RLS/anon/privilege probes as in Milestone 7; storage bucket private + signed-link expiry + audit; pg_cron job runs and is idempotent; receipts PDF in private bucket; only then a **Razorpay test-mode** payment (needs CD-14/22, test keys, reachable URL) for success, failure and fake-success (forged signature) cases per Plan Table 4. No live payment before Week 6 go-live checklist (one small live payment).

## 15. Sub-milestones
| | Scope | Depends on | Approval gate | Status |
|---|---|---|---|---|
| **3A** Financial foundation | masters wiring (modes/types), `payments` + `payment_reversals` + `ledger_entries` + `customer_ledger`, `rpc_record_payment`/`rpc_reverse_payment`, append-only guards, system-actor audit writer, RLS, release `accounts`, Payments list/Record/detail + Ledger screens, booking "paid so far" | CD-4 (DEV can use ZZ-TEST masters), CD-10/11/19 confirmations (safe defaults proposed) | plan approval → local build → migration review → push approval → ZZ-TEST smoke | **can start now** (outstanding balance deliberately not shown) |
| **3B** Receipts | `receipts`, counter, snapshot, PDF generation, private bucket, signed links, receipt list | 3A; CD-5 (placeholder format flagged), company profile | same gates + PDF host check (CD-22) | can start after 3A; production blocked on CD-5 |
| **3C** EMI mechanics | `emi_instalments`, `booking_emi_status`, daily function + pg_cron, Red request, EMI/Outstanding screen (explicit schedule only) | 3A; CD-6/8 for generator; CD-20 notifications | same | mechanics can start after 3A; generator BLOCKED |
| **3D** Cancellation / refund / Red approve | booking `cancelled`, `cancellations`, `refunds`, plot release path, Red approve/reject wiring | 3A, 3C; CD-12, CD-13 | same | BLOCKED on CD-12/13 (UI shell can be built) |
| **3E** Razorpay (test mode) | `pg_transactions`, `pg_webhook_events`, orders/webhook/reconcile, Settings toggles | 3A+3B(+3C for EMI dues); CD-14, 15, 17, 22 | same + real test keys + reachable URL | BLOCKED on account/keys/URL |
| **3F** Outstanding, penalty, expenses, completion | outstanding/overdue report (ACC-008), penalty (CD-9), `project_expenses` (CD-16), booking completion (CD-18) | CD-2, CD-9, CD-16, CD-18 | same | BLOCKED on pricing and rules |
Order: 3A → 3B → 3C → 3D → 3E → 3F (Red approval needs cancellation, so approve is wired in 3D; 3C only creates requests).

## 16/17. Start / blocked
- **Safe to start immediately:** 3A (and 3B/3C mechanics after it) — nothing in them requires inventing a business rule; they use flagged placeholders and ZZ-TEST masters in DEV.
- **Blocked by client decisions:** outstanding/overdue and any total-price display (CD-2); booking-amount gating (CD-1); schedule generation (CD-6/8); penalty (CD-9); cancellation actors/states and refund deductions (CD-12/13); Razorpay (CD-14/15/17/22); receipts in production (CD-5); expenses (CD-16); completion (CD-18); notifications for EMI/payments (CD-20); Advisor access (CD-21).
