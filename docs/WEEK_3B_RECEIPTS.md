# Week 3 · Sub-milestone 3B — Money receipts

Status: **code complete locally; migration `20261101100000_receipts.sql` NOT pushed to hosted DEV (awaiting approval).** Source of truth: `WEEK_3_FINANCE_PLAN.md`.

> **Later status (2026-10-06, Week 3 closure):** `20261101100000_receipts.sql` is PUSHED to hosted DEV and hosted-verified (3B CLOSED). The receipt number format remains a placeholder (CD-5). The line above is the status when this note was written and is kept as history. Current status: `WEEK_3_CLOSURE_REGISTER.md`.

## Built
FR-ACC-003: one uniquely numbered, immutable receipt per payment (snapshot of the Fig. 6 fields), server-rendered PDF in a PRIVATE bucket with 60-second signed links (SEC-05), audited access, receipt list / detail / download UI, explicit issuance for payments recorded before 3B.

## CD-5 stays open
The receipt number format is **not** decided. `receipt_counters` ships ONE flagged DEV PLACEHOLDER (`DEV-RCPT-` + 6 digits, scheme `dev-placeholder-v1`). Each receipt stores its own number and scheme, so replacing the format (update the counter row: new prefix/width/scheme, `is_placeholder=false`) affects new receipts only and never rewrites history. The PDF prints a red "DEV PLACEHOLDER" notice while the placeholder scheme is in use.

## Database (one migration)
`receipts` (unique per payment, unique number, composite FK proving payment/booking/customer/amount, required-snapshot-keys check, immutable), `receipt_documents` (PDF metadata, append-only), `receipt_counters`; `app.issue_receipt` (advisory lock per payment, then counter row lock — no wasted numbers), `rpc_record_payment` re-created so payment → ledger → receipt commit atomically (deferred `payments_receipt_required`), `rpc_issue_receipt` (authorised, idempotent), service-only `rpc_register_receipt_document` / `rpc_audit_receipt_access`, `receipts.accessed` added to the explicit audit events, private bucket `receipts`.
Pre-3B payments (2 ZZ-TEST on hosted DEV) are NOT backfilled by the migration: they get a receipt only through `rpc_issue_receipt` (Accounts "Issue receipt" button), recorded with `origin='backfill'`.

## Not built
Reversals (CD-11), tax/GST fields, customer portal, EMI, cancellation/refund, gateway. PDF limitation: standard fonts only (Latin text; other characters print as "?"; amounts print as "INR").

## Update — receipt layout v2 (SwapnaBhoomi Township layouts)
Supersedes the PDF design above (see `IMPLEMENTATION_PLAN.md` §9.7). The first payment of a booking prints a **BOOKING AMOUNT RECEIPT**; every later payment prints a **MONEY RECEIPT** with Total Plot Value / Previous Payment / Current Payment / Total Received / Outstanding and the EMI number. The snapshot is now `schema_version` 2 (migration `20270502100000_receipt_layout_v2`); v1 snapshots render as a Money Receipt with "-" for figures they never recorded, and PDFs already stored are not regenerated. Amounts print with the rupee sign; Indic-script characters still print as "?".
