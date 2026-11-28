# Week 3E — Razorpay test-mode integration — PLANNING & GAP ANALYSIS

Status: PLAN ONLY. No code, migration, hosted change, credential, or Razorpay call. Independent of 3D (blocked on client answers), except for the late-success cases in §12.

> **Later status (2026-10-06, Week 3 closure):** 3E-A..D (foundation, posting core, FAKE gateway, UI), the Gateway Settings foundation and the webhook / callback hardening were built and are HOSTED VERIFIED. **3E-E (real Razorpay test mode) is SKIPPED FOR NOW / EXTERNAL PREREQUISITES PENDING** (not cancelled): Razorpay test credentials, a public HTTPS staging / webhook URL, CD-14, CD-15, CD-22, trusted-proxy hop configuration and real signature / header / event compatibility verification. The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.
Sources: SRS v1.2 §9.19 (FR-PGW-001..008), FR-ACC-007, FR-SET-007, §10.10 / Fig. 14, Table 14 (P18, P39), Table 20 (`pg_transactions`), Table 17 API (`/pg/orders`, `/pg/webhook`, `/pg/transactions`), SEC-06/07, notification table, Open Items 2, 14, 15, 18; `WEEK_3_FINANCE_PLAN.md` §6/§8/§11; existing 3A/3B/3C code (`rpc_record_payment`, `app.issue_receipt`, `emi_allocations`).
Statements about Razorpay's own behaviour (header names, signature formulas, event names, paise, order/attempt model) come from general knowledge of the Razorpay API and **must be re-checked against Razorpay's current docs before 3E-C/3E-E are built**; nothing here has been tested against Razorpay.

## 0. Existing architecture that bounds the design

- `payments` is append-only; one payment ⇒ exactly one ledger entry (deferred constraint trigger `payments_ledger_required`) and one receipt (`app.issue_receipt`), and optionally one explicit `emi_allocations` row. `payments.source` is currently `check (source in ('manual'))`; the 3A migration comment reserves the gateway source for 3E.
- `rpc_record_payment` (authenticated, `accounts.add` + scope `all`, `emi.add` for an instalment) does: validate → idempotency (`pg_advisory_xact_lock` on `collector:key`, unique `(collected_by, idempotency_key)`) → require booking `booked` → insert payment → ledger → receipt → allocation. `collected_by` is NOT NULL → users.
- Payments need active `payment_type` and `payment_mode` master items; both masters are **empty** by design (CD-4).
- Settings page / `settings` table exist; the module `online_payments` is seeded **unreleased**; special action `payment.reconcile` is seeded (Accounts holds it; Super Admin implicitly). Seeded `online_payments`: Accounts / Management / Sales Admin = view, scope all. There is no portal (Week 5) and no notifications (CD-20).
- Booking must be `booked` for payments (reserved/released are refused today). There is no `cancelled` state yet (3D).
- The service-role key is server-only; service-role-only SQL functions already exist (daily EMI check, receipt registration).

## 1. PGW requirement matrix

| Req | Exact meaning | Spec | Existing dependency | Missing decision | Safe now? | Sub |
|---|---|---|---|---|---|---|
| FR-PGW-001 | Online payment via a gateway (Razorpay *proposed*) in addition to manual, which remains | **P** (gateway is "proposed"; Open Item 14) | manual payment flow | OI-14 (account, which payments go online, fee bearer) | Build behind a gateway port + fake adapter | 3E-A..D |
| FR-PGW-002 | Customer pays a booking amount or EMI due online from the Customer Portal (Pay Now) | **P**: the portal does not exist until Week 5; the API row says "Customer / staff" | explicit EMI allocation | who initiates before the portal; "booking amount" definition (CD-1/CD-2) | Staff-initiated Pay Online only | 3E-C/D |
| FR-PGW-003 | Success only after server-side verification of gateway signature / webhook; browser success alone never marks paid | **F** | — | none | Yes | 3E-B/C |
| FR-PGW-004 | On verified payment: PDF receipt, ledger entry, EMI status, notify customer and associate | **P**: receipt/ledger/EMI are built; notification is blocked | `rpc_record_payment` pieces, receipts PDF | CD-20 (notifications), associate = Week 4 | Receipt+ledger+EMI: yes; notify: no | 3E-B |
| FR-PGW-005 | Failed and pending payments stored with status; Accounts "Online Payments" screen to reconcile with gateway settlements | **P**: status storage F; "settlements" reconciliation undefined beyond P18 "Re-check Status" | — | what settlement data/format (Razorpay settlement reports) is wanted | Status list + re-check only; settlement matching not planned | 3E-A/D, E |
| FR-PGW-006 / FR-SET-007 | Enable/disable gateway, keys in Settings, test mode until go-live | **P**: "keys in Settings" contradicts SEC-07 | settings table | CD-15 | Toggle + mode + "configured?" only | 3E-C/D |
| FR-PGW-007 | Investor payment through the gateway — only if confirmed (OI-2) | **B** | — | OI-2 | **No** | out |
| FR-PGW-008 | Refund recorded manually by default; gateway refund optional (OI-18) | **F** manual / **B** gateway | 3D | OI-18 / CD-17 | No gateway refunds | out |
| FR-ACC-007 | Manual default; online added in v1.2 | **F** | done | — | — | — |
| SEC-06 | Signature/webhook verified server-side; no card data stored | **F** | — | — | Yes | all |
| SEC-07 | Keys only in server environment variables | **F** | env pattern | — | Yes | 3E-C |
| P39 "Test Connection" | button in Settings › Payment Gateway | **P** | needs credentials | CD-15 | UI only; call is external | 3E-E |
| OI-14 | Which payments go online; who bears the 2% + GST fee; Razorpay account/KYC | **B** | — | client | — | decision |
| OI-15 | Hosting/domain (public webhook URL) | **B** | — | CD-22 | — | 3E-E |

## 2. Integration with the existing flow — one pipeline, not two

Online payments enter at exactly one point: **the same insert-payment → ledger → receipt → optional allocation sequence as manual payments**. Plan:
1. Extract the body of `rpc_record_payment` after its authorisation/validation into an internal `app.post_payment(...)` (not callable by clients), keeping `rpc_record_payment` as a thin wrapper with identical behaviour. This is the only way to honour "do not duplicate receipt or ledger logic". Risk: re-creating a function that is already hosted-verified; mitigated by the existing 3A/3B/3C DB tests (must pass unchanged), a source diff, and hash comparisons on hosted.
2. A service-role-only `rpc_apply_gateway_result(...)` calls `app.post_payment` when — and only when — a verified captured result exists.
3. `payments` gains `source = 'gateway'` and a nullable `pg_transaction_id` (unique where not null; `source='gateway' ⇔ pg_transaction_id is not null`). `collected_by` for gateway postings = the user who created the order (so the existing unique key `(collected_by, idempotency_key)` works with `idempotency_key = pg_transactions.id`; no "system user" is invented). Payments stay immutable; the link lives on the payment row at insert time.
No new ledger/receipt/allocation tables.

## 3. Proposed test-mode lifecycle

```
1 Staff (Accounts) clicks "Pay Online" on a booked booking / instalment            (browser → server, session)
2 Server validates (permission, booking booked, amount, instalment remaining), inserts pg_transactions(created)
3 Server calls Razorpay Orders API (amount in paise, INR, receipt = our row id, notes = ids only) → stores order id
4 Server returns order id + public key id to the browser                              (secret never leaves server)
5 Browser opens Razorpay Checkout; the payer pays (card/UPI/netbanking never touch Signature)
6 Browser callback gets {order_id, payment_id, signature}: sent to the server as a HINT only
7 Server checks the checkout signature HMAC(order_id|payment_id, key secret) → marks the row pending ("proof of attempt")
  — still NOT a CRM payment
8 Success is posted only on a verified "captured" fact from either
     (a) the verified webhook payment.captured (signature on the RAW body, webhook secret), or
     (b) a server-side fetch of the payment from Razorpay (status = captured, order/amount match)
9 rpc_apply_gateway_result locks the order row and posts: payment + ledger + receipt (+ explicit allocation) + status success, one transaction
10 After commit: the server generates the receipt PDF (existing pipeline; failure never undoes the payment; retried lazily)
```
Four distinct things, never conflated: **order creation** (our request), **browser response** (untrusted hint), **signature verification** (server HMAC proof), **webhook / server fetch** (proof of capture), **posting** (the single SQL function). A valid checkout signature alone yields `pending` at most, because an authorised-but-uncaptured payment is not money received (FR-PGW-003 strictness; stricter than the minimum the SRS demands, to be confirmed at build).

## 4. Payment (gateway order) states

SRS visible states: P18 shows **success / failed / pending**. `created` is the internal "order exists, nothing seen yet". Two more are technical necessities, not business rules, and are flagged for confirmation: `needs_review` (money may have moved but posting is impossible/unsafe — §12) and the reason code that goes with it.

| From → To | Trigger | Allowed |
|---|---|---|
| created → pending | verified checkout signature (attempt in progress/authorised) | yes |
| created/pending → success | verified captured fact; all checks pass; payment posted | yes (terminal, immutable) |
| created/pending → failed | verified `payment.failed` (an attempt failed) | yes |
| failed → success | a later verified captured payment on the same order (Razorpay allows retries on one order) | yes |
| failed → pending | new attempt's checkout signature | yes |
| created/pending/failed → needs_review | captured but booking not `booked`, amount/currency/order mismatch, over-allocation, unknown reference | yes; no posting |
| success → anything | — | **never** |
| needs_review → success | only by a future manual resolution flow (not designed; needs client decision) | not in 3E |
No cancelled/refunded states (3D/OI-18). An abandoned checkout stays `created` (no timeout rule exists in the SRS; no cron job is added).

## 5. Data model (reviewing the old proposal; nothing is created)

**`pg_transactions`** (SRS Table 20) — one row per Razorpay order. Mutable only through guarded status transitions; never deletable.

| Column | Purpose / source | Mutable | Unique / index | Sensitive? |
|---|---|---|---|---|
| id uuid | our reference; sent to Razorpay as `receipt`; also the idempotency key of the posted payment | no | pk | no |
| booking_id, customer_id | what is being paid; composite FK like `payments` | no | idx (booking_id, created_at desc) | no |
| instalment_id null | explicit EMI target (must belong to the booking); null = booking-level payment | no | — | no |
| amount numeric(14,2) | the CRM's intended amount (server-set; client value only a request) | no | — | no |
| (paise) | derived = amount×100 (generated column) so it cannot drift | derived | — | no |
| currency 'INR' | check constant | no | — | no |
| gateway 'razorpay'; mode ('test','live') | which environment created it; prevents mixing | no | — | no |
| payment_type_id, payment_mode_id | master items the posted payment will use (CD-4) | no | — | no |
| gateway_order_id | Razorpay order id | set once | unique where not null | no (identifier) |
| gateway_payment_id | the **winning** Razorpay payment id, set at success | set once | unique where not null | no |
| status | §4 | guarded | idx (status, created_at) | no |
| verified_via null ('webhook','server_fetch') | evidence kept instead of a bare bool `signature_verified`; required when status=success | set once | — | no |
| review_reason null | enum code when needs_review (no free text from the gateway) | set once | — | no |
| failure_code null | short code only (truncated), not a payload | mutable | — | no |
| created_by, created_at, updated_at | audit/ownership | — | unique(created_by, idempotency_key) for duplicate checkout submits | no |
No signatures, no secrets, no card/UPI/bank details, no customer contact data, no raw payload are stored. The link to the CRM payment is `payments.pg_transaction_id` (not duplicated here).

**`pg_webhook_events`** — replay protection and evidence; append-only.

| Column | Purpose | Notes |
|---|---|---|
| event_id text | Razorpay's event id header | **unique** (dedupe) |
| event_type | e.g. captured / failed / ignored types | text |
| gateway_order_id, gateway_payment_id | routing | indexed |
| payload_sha256 | hash of the raw body for tamper/replay evidence | no raw body stored (contains contact data) |
| pg_transaction_id null | matched order | FK |
| outcome | posted / duplicate / recorded_failed / needs_review / unknown_order / ignored | check |
| received_at, processed_at | timing | — |
Only **signature-valid** events are stored. Invalid-signature requests write nothing to the DB (otherwise unauthenticated callers could fill the table).

Not carried over from the old proposal: separate `amount_paise` stored column, `signature_verified` boolean, `needs_review`/`amount_mismatch` as two statuses (merged into one status + reason code), `payments.installment_id` (the allocation table already exists).
Settings rows (flagged placeholders, none are business numbers): `payments.gateway_enabled` = false, `payments.gateway_mode` = 'test'. No keys in settings.

## 6. Idempotency and concurrency

| Hazard | Protection |
|---|---|
| Double-click / duplicate checkout submission | client idempotency key on order creation, unique `(created_by, key)`; same key + same details replays the same order; different details → 409. Technical guard (needs confirmation): at most one open (`created`/`pending`) order per instalment (or per booking-level payment) at a time, preventing two simultaneous payments for one due |
| Repeated browser callback | status-checked update; replays return current state |
| Repeated / retried webhook | unique `event_id`; duplicate → recorded as `duplicate`, HTTP 200 |
| Callback + webhook together, or two webhooks | `rpc_apply_gateway_result` locks the `pg_transactions` row `FOR UPDATE`; first posts, second sees `success` and returns the existing payment |
| Duplicate success posting | backstops: `payments` unique `pg_transaction_id`; unique `(collected_by, idempotency_key = pg_transactions.id)`; `ledger_entries` unique source; one receipt per payment; one allocation per payment |
A Razorpay payment therefore yields at most one CRM payment, one ledger entry, one receipt, one allocation. PGlite has one connection, so true parallelism is only provable on hosted (same limitation as 3A/3C).
Atomic in one transaction: webhook-event insert, order status change, payment, ledger, receipt number+row, allocation, audit. PDF rendering and Razorpay HTTP calls are outside any DB transaction.

## 7. Webhook security

- Route `POST /api/v1/pg/webhook` is public (no session) and the only such payment route; it is excluded from the cookie/CSRF logic but accepts nothing but a correctly signed body.
- Read the **raw** body bytes (no JSON re-serialisation), compute HMAC-SHA256 with the webhook secret, constant-time compare with `X-Razorpay-Signature`; any mismatch/missing → 400 before any DB access or parsing of business fields. Body size cap.
- Then: parse (zod), insert `pg_webhook_events` (unique `event_id`), call the service-role-only SQL function; always answer 2xx once the event is durably recorded (so Razorpay stops retrying), including for unmatched/ignored events.
- Secrets only in server env; the SQL function accepts only `service_role`; no anon/authenticated grant.
- Server logs: event id, type and outcome only — never the body, signature, or secret.
- Rate/size limiting and a body schema allow-list; unknown event types are stored as `ignored`.
- Replay safety = unique event id + state machine; clock/`created_at` of an old captured event cannot repost.
- Audit: invalid signatures are **not** audited per request (flood risk); a server log line is written. An aggregated/rate-limited audit entry can be added later if wanted.

## 8. Credentials and environment

Names only (add to `.env.example` as empty keys when built; **never paste values in chat**; owner puts them in `.env.local` / hosting env):
- `RAZORPAY_KEY_ID` (test key id, `rzp_test_…`) — returned to the browser in the order response (Checkout needs it); **not** a `NEXT_PUBLIC_*` variable.
- `RAZORPAY_KEY_SECRET` — server only (order creation, checkout-signature check, server fetch).
- `RAZORPAY_WEBHOOK_SECRET` — server only; set in the Razorpay dashboard webhook config and the env.
SRS contradiction: FR-SET-007 / P39 say keys are "configured in Settings", while SEC-07 says keys only in server environment variables. **Recommendation (CD-15): environment variables only.** Settings keeps `enabled`, `mode` and a read-only "configured?" indicator computed from the env, so the owner still sees status in the UI. A server guard refuses a live-prefixed key while mode is `test` and vice versa. No live keys are used in 3E.

## 9. Success posting design

`rpc_apply_gateway_result(p_order_id text, p_payment_id text, p_outcome text, p_amount_paise bigint, p_currency text, p_event_id text, p_verified_via text, p_paid_at timestamptz)` — service-role only, one transaction:
1. lock the `pg_transactions` row (by order id); unknown → record `unknown_order`, 200.
2. already `success` → replay (no new rows).
3. `failed` outcome → status `failed` + code; stop (no payment/ledger/receipt/allocation).
4. captured outcome: verify order id, **amount paise = stored amount×100**, currency INR, mode; mismatch → `needs_review`.
5. lock booking `FOR SHARE`; not `booked` → `needs_review`.
6. call `app.post_payment` with `collected_by = created_by`, key = row id, type/mode from the row, `payment_date` = IST date of capture, `txn_ref` = gateway payment id (≤100 chars), explicit `instalment_id` if any. Over-allocation or any guard failure → caught and turned into `needs_review` (the money exists at Razorpay, so the transaction must record it rather than roll back silently); the failed attempt leaves no payment/ledger/receipt/allocation.
7. set `success`, `gateway_payment_id`, `verified_via`; audit.
Authorisation: initiators were permission-checked at order creation (`accounts.add` + scope all, plus `emi.add` for an instalment); the posting function does not re-evaluate a user because there is none at webhook time, and relies on the stored, immutable order.
Receipt PDF: generated after commit by the server using the existing 3B service; "payment exists but PDF not ready" is already a supported state.
Notifications (PGW-004): not built (CD-20).

## 10. EMI online payment

- Explicit only: the order carries `instalment_id` chosen by the initiator; the allocation is inserted by the same posting path with the existing "cannot exceed remaining" guard. **No automatic / FIFO allocation.**
- Order creation checks `amount ≤ remaining due` of that instalment and the instalment belongs to the booking.
- Blocked/ambiguous: what amount a customer may pay online (any partial vs exact due; CD-6/CD-10), whether late payment attracts a penalty (CD-9), which payments may go online at all (OI-14), and a booking-level online "booking amount" (needs CD-1/CD-2 and a `booked` booking, since booking amounts for reserved bookings cannot be posted today).
- EMI colour/health are derived views: nothing to "update" beyond the allocation (FR-PGW-004 "updates the EMI status" satisfied by derivation).

## 11. Failure / pending behaviour

| Situation | Behaviour |
|---|---|
| Abandoned checkout | stays `created`; nothing posted; no timer |
| Payment failed (verified `payment.failed`) | status `failed`, code stored; no payment/ledger/receipt/allocation; may recover on retry |
| Pending / authorised, not captured | `pending`; waits for capture proof |
| Callback before webhook | callback only moves to `pending` (or triggers a server fetch); posting waits for captured proof |
| Webhook before callback | webhook can post directly; the later callback finds `success` and returns it |
| Invalid signature (webhook or checkout) | rejected, nothing written, no state change |
| Duplicate event | recorded once, 200 |
| Late success on a `failed` order | `failed → success` allowed if all checks pass, else `needs_review` |

## 12. Late success

Cases (all result in `needs_review`, **no posting, no invented financial resolution**): booking no longer `booked` (reservation released; cancelled once 3D exists); instalment already fully paid by a manual payment (over-allocation); amount/currency mismatch; unknown order; gateway disabled or mode mismatch at posting time (order already created: processing continues, only creation is gated by the toggle). Resolution (apply to something else, refund via Razorpay or bank) depends on CD-12/13 (3D, resolved), CD-17 (gateway refund vs manual) and CD-23 (the late-success rule itself) and is **not designed here**. Approved-Red case with the booking still `booked`: posts normally; whether a payment after a Red approval should stop cancellation is a 3D question (flagged). Money physically captured but not posted must be visible on the reconciliation screen with its reason.

## 13. Refund boundary

3E contains **no** gateway refund, no `refund.*` handling beyond storing such events as `ignored`, no cancellation states. `gateway_payment_id` is stored so a later refund can reference the captured payment. Manual refund is 3D. Independent of the 3D answers: everything in 3E except the late-success resolution policy.

## 14. Permissions (existing roles/actions only)

| Action | Proposed gate | Ambiguity |
|---|---|---|
| Start an online payment (staff, before the portal) | same as manual payment: `accounts.add`, scope all; plus `emi.add` for an instalment | SRS: "Customer / staff". Whether staff may initiate on behalf of a customer is unspecified → confirm. Customer initiation arrives with the portal (Week 5, own scope) |
| View gateway transactions (P18, `/pg/transactions`) | `online_payments.view` (seeded for Accounts, Management, Sales Admin, scope all) | Sales Admin seeing gateway status is seed-derived, not SRS-explicit |
| Re-check status / reconcile | special action `payment.reconcile` (seeded: Accounts; Super Admin implicit) | P18 says "Re-check Status (Edit)"; seed uses the action instead |
| Webhook / posting | service role only | — |
| Enable/disable, mode | Settings edit (existing settings permission) | CD-15 |
The module `online_payments` is released in 3E. No permission is added unless a gap is found; none is needed so far.

## 15. Audit (minimum)

`pg_transactions.created` (order created; ids and amount only), `pg_transactions.updated` (status change; before/after status only — no columns holding secrets exist), existing `payments.created` / `ledger_entries.created` / `receipts.created` / `emi_allocations.created` for the posting, `pg.needs_review` (explicit, with reason code), `pg.rechecked` (staff re-check). Webhook-event rows are themselves the evidence; no per-event audit. Never logged: secrets, signatures, raw payloads, customer contact data, full URLs.

## 16. UI (minimum, test mode)

- Booking / EMI instalment row: **Pay Online** action (only when the gateway is enabled and the user has the gate) → amount confirmation → Razorpay Checkout.
- States on return: Processing ("waiting for confirmation" — never "paid" until the server says success), Success (links to receipt), Failure (retry), Needs review (explains no payment was recorded).
- Payments › Online Payments (P18): list with status filter and reason, Re-check Status for pending/needs_review.
- Settings › Payment Gateway: enable toggle, mode (test), "configured?" indicator, Test Connection (needs credentials). Nothing else is redesigned.

## 17. Test plan

Local, no network (fake gateway adapter + HMAC computed with test secrets):
unit: signature verifier (valid / forged / wrong secret / altered body / missing header / wrong content-length), paise conversion, state machine; DB (PGlite): successful posting (payment+ledger+receipt+allocation counts, receipt numbering unchanged semantics), failed → nothing created, amount/currency/order mismatch → needs_review, booking not booked → needs_review, over-allocation → needs_review with no partial rows, duplicate event, duplicate callback, callback-then-webhook and webhook-then-callback orders, replay after success, `failed → success`, success immutable, constraint `source='gateway' ⇔ pg_transaction_id`, RLS per role (anon none, Customer none until portal, Accounts/Mgmt/Sales Admin view, only service role posts), no secret/signature columns, audit rows free of secrets; API: webhook route rejects bad signature without DB writes; e2e (Playwright fixtures): Pay Online states and P18 list (no real checkout). A guard that `rpc_record_payment` behaves identically after the helper extraction (all 3A/3B/3C tests unchanged).
Needs the real Razorpay test mode (not provable locally): real order creation, Checkout, real webhook delivery and signature format, event/header names, retry behaviour, capture timing, test card failure cases, server-fetch response shape, Test Connection. True concurrent webhook/callback overlap is provable only on hosted.

## 18. Blockers

- **A. Can implement without Razorpay credentials:** schema, state machine, posting core with simulated verified results, EMI explicit allocation, fake adapter, webhook verification (HMAC with test secrets), reconciliation list, settings toggle/indicator, all local tests.
- **B. Needs Razorpay test credentials:** real order creation, Checkout, server fetch/re-check, Test Connection, hosted smoke. (Owner creates a Razorpay account/test keys; secrets are entered locally, never in chat.)
- **C. Needs client/business decision:** OI-14 (which payments go online; fee bearer — if the customer bears the 2% + GST the order amount may differ from the due; 3E assumes the order amount equals the due, no fee added), who initiates before the portal, CD-4 (online mode/type masters), CD-15 (keys in env), CD-17/OI-18 (gateway refunds), CD-20 (notifications), CD-12/13 (resolved) and CD-23 for late-success resolution, OI-2 (investors), settlement-reconciliation scope.
- **D. Needs a public webhook endpoint:** a public HTTPS URL for the Razorpay dashboard webhook (hosted staging or a tunnel for local; CD-22 / OI-15).

## 19. Proposed sub-milestones (each: plan approval → local build/tests → migration review → push approval → hosted ZZ-TEST)

- **3E-A — Gateway foundation:** `pg_transactions`, `pg_webhook_events`, `payments` gateway source/link, settings rows, state-transition guards, RLS, audit, release `online_payments`. No credentials. One migration.
- **3E-B — Posting core:** extract `app.post_payment`, re-create `rpc_record_payment` as wrapper, `rpc_apply_gateway_result` (service role), needs_review handling, **explicit EMI allocation included here** (it is one parameter of the same function and is tested as its own cases). Second migration (separate concern).
- **3E-C — Server integration (fake adapter):** gateway port + fake, order-creation route, webhook route (raw body, HMAC), callback endpoint, settings toggle, env names. No migration, no credentials.
- **3E-D — UI:** Pay Online, processing/success/failure/needs-review, P18 reconciliation list, Settings panel.
- **3E-E — Real test-mode adapter and hosted smoke:** Razorpay adapter, Test Connection, hosted ZZ-TEST scenario with real test checkout and webhook. Needs credentials, public URL, CD-4 masters (ZZ-TEST masters on DEV).

## 20–23. Summary

- **Safe now:** 3E-A, 3E-B, 3E-C, 3E-D locally with a fake gateway (no network, no credentials).
- **Must wait:** real Razorpay calls and the hosted smoke (credentials + public URL), investor payments (OI-2), gateway refunds (OI-18), notifications (CD-20), customer-initiated Pay Now (portal), late-success resolution and production masters/fee decisions.
- **Migration now?** No. Write none until the plan is approved; 3E-A and 3E-B would be two separate reviewed migrations, and 3E-B re-creates an already-hosted function, so it needs its own review and hash checks.
- **Recommended next step:** approve this plan (and answer the C-list where possible, especially who initiates and OI-14); in parallel the owner creates a Razorpay test account and decides the webhook host (CD-22). Then build 3E-A→3E-D locally with no push; 3E-E waits for credentials.
