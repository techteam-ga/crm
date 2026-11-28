# Client decisions and inputs still required

Only unresolved items are listed. **Nothing here is a client-approved requirement**; the "current behaviour" column is a development default or a deliberate gap, not an agreement. Source: SRS v1.2 §20 and the Week-1 register (IMPLEMENTATION_PLAN §9). Date: 2026-10-03 · **updated 2026-10-06 (Week 3 closure: new section B5 and the CD-17 / CD-23 naming fix).**

## A. Needed now or before go-live (affect Week 1)

| # | Item | Current behaviour (NOT a client rule) | Needed from client |
|---|---|---|---|
| OI-11 | Final platform confirmation | Responsive web only; no native app, no PWA | Confirm responsive web, or request a native app (separate scope) |
| OI-12 | Associate self-registration (FR-AUT-008) | **Decided by the owner 2026-11-21, built locally** (`20270509100000_associate_onboarding`): the joiner sets a login on the Join Form, sees only the Application page until approved (sponsor / upline / staff) and the profile (KYC, bank, nominee, documents, joining fee) is completed, then becomes a Property Advisor | Client to confirm the owner decision, the joining fee amount and the required documents |
| OI-13 | Forgot password | Super Admin reset only; no email/OTP; no "forgot password" link | Keep Super Admin reset only, or add self-service (needs an email/SMS provider and its cost) |
| W1-01 | Lockout duration | **15 minutes — TEMPORARY DEVELOPMENT DEFAULT, awaiting client confirmation** (setting `security.lockout_minutes`, flagged `is_placeholder`, shown on Security Settings). The SRS gives no duration | Lock duration, and whether the Super Admin may unlock early (an unlock action exists) |
| — | Failed-login limit and inactivity timeout | 5 attempts and 30 minutes (SRS "Proposed", configurable) | Confirm or change |
| W1-02 | User ID format | 4–32 chars of a–z 0–9 . _ - , stored lower-case, set by the Super Admin | Confirm, or give the required format/rules |
| W1-03 | Temporary-password policy | Super Admin may type one or have it generated (12 chars, letters + digits), shown once, must change at first login | Confirm the process |
| W1-11 | Password rule | ≥ 8 characters (configurable), letters and numbers, different from the current password. No history/expiry/special-character rule | Confirm |
| W1-04 | **Payment-mode values** | Empty list | The list of payment modes |
| W1-04 | **Payment-type values** | Empty list | The list of payment types |
| W1-04 | **Document-type values** | Empty list | The list of KYC / customer document types |
| W1-10 | Official logo and assets | Replaceable text wordmark (`components/layout/brand.tsx`); no mockup images were provided | Logo files, "Building Better Tomorrow" artwork, mockups |
| W1-13 | Signed SRS and user list with roles | Not in the repository | Signed SRS; the first real users and their roles |
| W1-12 | Audit-log export / retention | View + filter only; no export; no retention limit | Required export format and retention period |
| W1-07 | Security settings screen | Built (Super Admin only by default) | Confirm who may change them |

## B. Open Items for later weeks (retained, NOT solved here)

| # | Item | Needed by (Plan) |
|---|---|---|
| OI-1 | Investor page format, return calculation, payout frequency | Week 5 |
| OI-2 | Investor payment mode (manual or gateway) | Week 5 |
| OI-3 | Commission for an investor who sells a property | Week 4–5 |
| OI-4 | Leadership commission when a rank is missing in the upline chain | Week 4 |
| OI-5 | Values of the targets marked * and EBP/CBP direct % (ranks show "Not configured") | Week 4 |
| OI-6 | Reading of the promotion criteria; sheet vs meeting value for SPA | Week 4 |
| OI-7 | Definitions: "active" associate, "eligible sale/plot", "develop eligible juniors"; incentive on all eligible plots? | Week 4 |
| OI-8 | Who gets a Sponsor Code (all ranks or SPA+) | Week 4 |
| OI-9 | Investor 5% on top-ups; payout workflow | Week 4–5 |
| OI-10 | Follow-ups, Customer Sources scope, Communication menu (top-bar Messages is hidden; no Communication page) | Week 2/5 |
| OI-14 | Payment-gateway details: which payments go online, who bears the 2% + GST, Razorpay account/KYC | Week 3 (tracked as CD-14 in B5; 3E-E skipped for now) |
| OI-15 | Hosting option and domain (also: where a distributed login rate-limit would live — W1-14) | Before Week 3 PDF work / go-live |
| OI-16 | Expected users / scale | Planning |
| OI-17 | Legacy data migration | Out of scope unless confirmed |
| OI-18 | Refund of online payments (manual or gateway) | Week 3 (tracked as CD-17 in B5; manual only today) |
| — | `investment.verify` permission: SRS Table 9 gives Accounts no Investor access, yet §14 lists "Accounts / Super Admin" as verifier. **Left ungranted and unimplemented** | Week 5 |
| — | Table 9 cells that cannot be expressed as View/Add/Edit/Delete (e.g. Reports "Accounts reports", "Sales / inventory", "Own / team"; Customer "Pay own dues") were **not seeded** | When each module ships |

## B2. Week 2 — Projects & Plots (raised in Milestone 5; details in `WEEK_2_PROJECTS_PLOTS.md` §8)
| Item | Current behaviour (NOT a client rule) | Needed from client |
|---|---|---|
| Plot "Size" vs "Area"; units | `size` free text, `area` number, no unit shown | What each means and the unit(s) |
| Rate and Premium Charges | non-negative numbers, no currency/basis shown | Rate basis (per unit / total) and whether premium is an amount or a % |
| Facing values | free text | Allowed values (becomes a master list) |
| Mandatory plot fields | only plot number required | Which attributes are required |
| Project fields and status | only name + location; no project status | Any other project fields; does a project need a status (active/closed)? |
| Duplicate projects | same name + location rejected (assumption) | Confirm or relax |
| Project deletion | hard delete only when the project has no plots | Confirm vs. closing/archiving |
| Plot deletion | not provided | Is plot deletion ever required? |
| "Cancelled" plot status | unreachable; meaning undefined (FR-CAN-001 returns plots to Available) | Meaning and when it is used |
| Editing Reserved/Booked/Sold plots | unrestricted for users with Edit (none exist yet) | Which attributes may change after booking |
| Plot layout drawing | status-coloured tile grid; no spatial map | The layout drawing/format, if a spatial map is wanted |
| Status board grouping | all six statuses shown | How "booked / not booked / cancelled" should group statuses |
| Project / plot data | none loaded | Project list and plot data (number, size, rate, facing, corner, premium) — Plan §4.2 client input |

## B3. Week 2 — Customers & KYC (raised in Milestone 6; details in `WEEK_2_CUSTOMERS_KYC.md`)
| Item | Current behaviour (NOT a client rule) | Needed from client |
|---|---|---|
| **Document-type values** (also listed in A) | master is empty; uploads are disabled until configured | The KYC document types (and whether certain types are mandatory) |
| **Customer duplicate rule** | none: name/phone/email are not unique; no warning | Is a phone or email unique? How should duplicates be handled? |
| **Customer login-account timing** | no login is created automatically; a Super Admin can link an existing customer-panel user | When does a customer get a login (at creation, at booking, on request) and who creates it? |
| **KYC verification** | not implemented (no status, no approver); BRD Fig. 5 mentions a "KYC Verification" step | Is documents-uploaded enough, or is there a verify/approve step, status and approver? Is any document set mandatory before booking? |
| **Replace / remove KYC documents** | append-only; no replace or delete | May a document be replaced or removed, by whom, and is history kept? |
| **Upload size / type / extension policy** | technical safeguard only: PDF, JPEG, PNG, ≤ 5 MB, content-checked | Accepted formats, maximum size, whether a virus scan is required |
| **Who may see KYC documents** | anyone who can view the customer (no separate permission) | Should KYC have its own permission (e.g. Accounts can view customers but not documents)? |
| **Contact details structure** | optional phone, email, address (SRS only says "contact details") | Which contact fields (alternate phone, WhatsApp, PAN/ID numbers, …) and which are mandatory |
| **Nominee details** | name required; relationship and phone optional; several allowed; none removable | Required nominee fields, how many nominees, and whether they can be removed |
| **GST format** | free text ≤ 20 characters, never validated | GSTIN format validation wanted? |
| **Customer source mandatory** | required (FR-CRM-005 "for each customer") | Confirm it is mandatory |
| **Advisor "own customers"** | an Advisor sees no customers yet (needs the booking/associate relationship) | Who counts as an advisor's own customer: created by them, booked by them, or assigned? |
| **Customer search filters** | name (+ phone/email) and source only | Plot / project / associate filters arrive with Booking and Associates — confirm the expectation |
| **Customer deletion / deactivation** | none (P08 has no Delete) | Is deactivation or archiving of customers needed? |
| **Follow-ups (FR-CRM-006)** | not built | Open Item 10: confirm scope |
| **Personal data in audit log** | customer edits record before/after values (incl. phone/email/address) | Is that acceptable, or should personal fields be masked in the audit log? |

## B4. Week 2 — Booking & Reservation (raised in Milestone 7; details in `WEEK_2_BOOKINGS.md`)

| Item | What the software does now | Decision needed |
|---|---|---|
| **Reservation period** | PLACEHOLDER setting `bookings.reservation_hold_hours` = 48 (flagged `is_placeholder`); no UI edits it yet | How long a reservation holds a plot, and in which unit (hours/days) |
| **"Required payment" for a reservation** | not modelled; confirming a booking needs no payment (payments are Week 3) | What payment keeps a reservation alive / must precede "Booked" (Figure 5 steps 6–8) |
| **Rate and discount units** | stored exactly as entered (≥ 0, 2 decimals); nothing is calculated from them | Is rate per area unit or total? Is discount an amount or a percentage? Any maximum? |
| **Early release / cancel of an ACTIVE reservation** | not allowed: only an EXPIRED reservation can be released (FR-BKG-002); an expired one cannot be converted | May an authorised user release an active reservation, who, and may an expired one still be converted? |
| **Automatic expiry** | an unreleased reservation past its time shows as "Expired" and keeps holding the plot until an authorised user releases it | Should expiry release the plot automatically (needs a scheduled job)? |
| **Associate on a booking** | only the acting user is recorded (`created_by`); no associate column or filter | Which associate is credited; arrives with the Associates module (Week 4) |
| **Advisor visibility of customers** | an Advisor cannot see customers (still undefined), so cannot pick a customer to reserve for | See "Advisor own customers" above — blocks the Advisor booking flow |
| **KYC before booking** | not enforced (no verification rule exists) | Must KYC be complete before Booked? What counts as complete? |
| **Investor booking** | Investor panel can use Bookings only when the Super Admin grants the module (nothing granted by default) | Confirm default grants |
| **Booking number / reference** | none (UUID only) | Is a human-readable booking number required? |

## B5. Week 3 — Finance, EMI, Cancellation, Gateway (deduplicated at the Week 3 closure, 2026-10-06; see `WEEK_3_CLOSURE_REGISTER.md`)

Only UNRESOLVED items are listed. The "safe behaviour" column is a development default or a deliberate gap, **not** a client rule. "W4" = blocks Week 4 development; "Prod" = blocks production. None blocks Week 4 development.

| ID | Question (plain English) | Affected feature | Current safe behaviour | W4 | Prod |
|---|---|---|---|---|---|
| CD-1 | What payment (amount or %, type) must exist before a booking becomes Booked, and what keeps a reservation alive? | booking amount, confirm gating | nothing enforced; no booking-amount concept | NO | YES |
| CD-2 | What do rate and discount mean (per area, total, amount, %), and how is the total booking price derived (premium, rounding)? | outstanding balance, ledger debits, overdue report, completion | no price and no outstanding shown anywhere | **SOFT** (commission base) | YES |
| CD-3 / 3b | Final reservation hold (value and unit)? Should expiry release the plot automatically, with a grace period? | reservations | 48 h placeholder; manual release only | NO | YES |
| CD-4 | Which payment modes and payment types exist; is the transaction reference mandatory per mode? | Record Payment | masters empty (ZZ-TEST values on DEV only) | NO | YES |
| CD-5 | Receipt number format (prefix, series, gapless?), company details, logo, signature, layout | receipts | **Layout / logo / signature SUPPLIED** (SwapnaBhoomi Booking Amount Receipt + Money Receipt, receipt layout v2, IMPLEMENTATION_PLAN §9.7). Still open: the number format (`DEV-RCPT-000001` placeholder; changing it affects only new receipts) and a print-quality logo file (the current one is cropped from the reference image) | NO | YES |
| CD-6 | EMI schedule inputs: number of instalments, amount rule, first due date, frequency, down payment, interest or none | schedule generator | explicit schedule typed in; no generator | NO | YES |
| CD-7 | KYC rule: verification step, mandatory documents, which actions it blocks | KYC gating | not enforced | NO | optional |
| CD-8 | EMI edge cases: does a partial payment count as missed; does paying an old instalment reset the colour; "consecutive" when a later instalment is paid first; cut-off timezone | EMI colours | colour NULL shown as "Needs a rule"; never guessed | NO | YES |
| CD-9 | Late-penalty rule (flat / % / per day, grace, cap, waiver) | penalty | nothing built, not even a flag | NO | YES |
| CD-10 | Overpayment / advance payment: allowed, refunded, or applied to later dues? | payment validation | unspecified; allocation cannot exceed what an instalment needs | NO | YES |
| CD-11 | Payment correction: who may reverse a payment, reason, approval? | reversal / correction | none built; ledger and receipts are append-only | NO | YES |
| CD-14 | Razorpay account, test / live keys, which payments go online, who bears the 2% + GST fee, methods, capture mode | gateway | fake gateway only; gateway disabled | NO | YES |
| CD-15 | FR-SET-007 "keys in Settings" vs SEC-07 "keys only in environment variables": confirm env-only (recommended), Settings shows enable / mode / "configured?" | gateway settings | env-only; read-only status; Test Connection disabled | NO | YES |
| CD-16a | Expense "Delete": hard delete or a void that keeps history? May an expense be edited after creation? | expense lifecycle | append-only; no edit / delete / void | NO | YES |
| CD-16b | The list of expense heads; may Accounts add heads or only the Super Admin? | expenses | master empty (ZZ-TEST heads on DEV only) | NO | YES |
| CD-16c | Extra expense fields beyond project / head / amount (date, description, reference, payment mode) | expenses | none | NO | YES |
| CD-16d | Who may view / add / edit / void expenses? | expense permissions | provisional: Accounts view + add, Management view | NO | confirm |
| CD-17 | When an online payment is refunded, is the refund paid by the gateway or by manual transfer (OI-18)? | gateway refunds | manual refund only | NO | NO if manual stays |
| CD-18 | What does "booking completed / registration complete" require, and does the plot then become Sold? | booking completion, sales counts | not built (no FR id) | **SOFT** (sales count) | YES |
| CD-19 | Confirm the ledger convention: debit = amount owed by the customer, credit = amount received | ledger, balance | placeholder mapping (payment = credit, refund = debit); no balance | NO | YES |
| CD-20 | Build notifications now or defer all to Week 5? | EMI-003, PGW-004, FR-NOT | not built | NO | Week 5 |
| CD-21 | Whose customers are an Advisor's "own" (created, booked, assigned)? | Advisor access to customers, bookings, EMI, payments, receipts | **PLACEHOLDER (Finance Phase 4, migration `20270325100000_finance_own_scope`; client to confirm):** finance "own" = bookings the Advisor SOLD (`bookings.associate_id` = his associate), evaluated per booking; scope `self_downline` adds bookings sold by his downline (existing hierarchy); an Advisor login not linked to an associate sees nothing; read-only (My Payments / Receipts / EMI). Customers table visibility is unchanged (a customer introduced by another advisor shows as "Not visible" on his payment rows) | **SOFT** | YES |
| CD-22 | Staging host and public HTTPS webhook URL; hosting for the production PDF runtime | real gateway test, hosting | none | NO | YES |
| CD-23 | What should happen to a gateway payment that succeeds **after** the booking was cancelled? (renamed from the duplicate use of CD-17) | late gateway success | `needs_review`, no automatic financial posting while unresolved; Cancel & Release is blocked while an order is created / pending / needs_review | NO | YES |

### 3D provisional / default-in-use questions (`WEEK_3D_CLIENT_DECISIONS.md`; the defaults below are in use)

| ID | Question | Default in use | W4 | Prod |
|---|---|---|---|---|
| Q1 | One Super Admin approval for cancellation and refund amount, or two? | one approval; Cancel & Release is a separate action | NO | confirm |
| Q4 | Cancellation reason: free text, a list, or both? | free text, compulsory | NO | confirm |
| Q5 | GST: typed final amount, calculated from a rate, or both? | typed final amount (rate / base optional notes) | NO | confirm |
| Q6 | Government-fee supporting reference: optional or compulsory? | optional | NO | confirm |
| Q7 | Wording for EMI instalments of a cancelled booking | "Closed — booking cancelled", history kept | NO | confirm |
| Q8 | What may the Super Admin do with an On Hold case? | only withdraw and open a corrected case | NO | confirm |
| Q9 | Online payment in progress when cancelling | blocks Cancel & Release (created / pending / needs_review) | NO | confirm |
| Q10 | Extra details on each refund part | amount, date, optional reference only | NO | confirm |

**RESOLVED — do not reopen:** CD-12 (who may cancel and from which states: Super Admin only; Reserved and Booked) and CD-13 (source of the deductions: commission and GST typed in by the Super Admin; several government fees and other deductions allowed; refund approved by the Super Admin, recorded in parts by the Super Admin or Accounts; each part is a ledger Debit). Recorded in `WEEK_3D_CLIENT_DECISIONS.md`.

**Naming note:** CD-17 means only "gateway refund vs manual refund". An earlier cancellation document also used "CD-17" for the late-success case; that is now **CD-23**. Naming change only; behaviour is unchanged.

## B6. Finance Phase 2-3 placeholders now IN USE (built with PLACEHOLDER values on the owner's instruction; the client must still confirm each)

| ID | Question | Placeholder in use (where) |
|---|---|---|
| CD-2 | How is a booking's total price derived (units of rate / discount)? | `finance.total_price_basis` = plot area x booking rate - discount |
| CD-9 | Late penalty: on / off, rule, value, grace | `finance.penalty_enabled` = false; `finance.penalty_rule_type` = flat; `finance.penalty_value` = 0; `finance.penalty_grace_days` = 0 (Settings > Late Penalty) |
| CD-11 | Who may reverse a payment, and when | action `payment.reverse` (Accounts); reason required; manual payments of non-cancelled bookings only |
| CD-16a-d | Expense edit / void / who | void = soft with reason; Accounts may edit, only Super Admin may void |
| CD-19 | Debit / credit sides and the ledger balance | payment = credit; reversal, refund, penalty = debit; balance = running debit - credit |
| CD-6 / CD-2 | When is a full-payment booking due | `finance.full_payment_due_days` = 30 |
| BKG-006 | When may "Mark Registration Complete" be used, and what happens to the plot | `finance.completion_requires_zero_outstanding` = true; plot becomes Sold |
| CD-20 | Notification recipients and events | see IMPLEMENTATION_PLAN section 9.6 (P2-8) |

## B7. UAT bug-fix placeholders (branch `fix/uat-associates-payments-validation`, 2026-11-21; built on the owner's UAT request, the client must still confirm each)

| ID | Question | Placeholder in use (where) |
|---|---|---|
| UAT-1 | Is the Bookings menu hidden for every role? | Hidden for all panels (`hidden: true` in `src/lib/nav.ts`); booking pages stay reachable by link |
| UAT-2 | Profession list on Add Associate | Salaried, Business, Self-employed, Professional, Real-estate agent, Retired, Homemaker, Student, Other (`PROFESSIONS` in `src/lib/associates.ts` + DB check) |
| UAT-3 | UTR format | 12-22 upper-case letters / digits with at least 8 digits, not one repeated character (UPI 12, NEFT 16, RTGS 22); optional on Record Payment (`src/lib/validators.ts`) |
| UAT-4 | Bank / cheque reference format (payouts, investment verify, refunds, cancellation fees) | 6-30 letters, digits, `/` or `-` |
| UAT-5 | Mobile / Aadhaar / PAN / GSTIN rules | Mobile 10 digits starting 6-9 (+91 / 0 tolerated); Aadhaar 12 digits + Verhoeff; PAN AAAAA9999A; GSTIN 15 chars + check character. Old rows are not re-validated until edited |
| UAT-6 | Customer Source for a customer added from the Add Associate booking section | Not asked; stored as NULL and shown as "Associate referral" |
| UAT-7 | Payment Collect status rule | Price not set → Overdue → Fully paid (outstanding ≤ 0) → Not paid (nothing paid) → Partially paid; amounts from `booking_outstanding` (CD-2 placeholder price) |
| UAT-8 | What the associate Share button sends | Join link with the Sponsor Code when the associate holds one; otherwise the staff profile link |
| UAT-9 | Shared validation rules (owner-approved 2026-11-23; PLACEHOLDERS until the client confirms) | UTR stays as UAT-3 (12-22 letters / digits, at least 8 digits). Person names (customer, nominee, user, associate, join form, investor, bank account holder): letters of any script + space `.` `'` `-`, 2-120 characters after trimming, at least one letter, no digits / symbols / emoji (a company name with `&` or digits is refused). City / state: same characters, 2-80. Date of birth: from 1900, not in the future, at least 18 years old. Payment / expense / refund / payout / joining-fee dates cannot be in the future (India time). Joining-fee reference, when given, uses the UAT-4 format. Email: no leading / trailing / double dot in the local part, TLD of 2+ letters (`src/lib/validators.ts`, `src/lib/schemas.ts`). Old rows are not re-validated until edited |

## C. Infrastructure decisions (not client business rules)
- **W1-14 Rate limiting:** only a development-grade, per-process, non-distributed limiter exists. A production-grade, shared limiter (and bot protection) must be chosen with the hosting decision (OI-15). See `WEEK_1_EXIT_REPORT.md`.
- **Content-Security-Policy:** not set (needs nonce handling that depends on the hosting setup).
- **Week 3 carry-forward (infra / external):** `pg_cron` not active (the EMI daily check is off), trusted-proxy hop count, real Razorpay (3E-E skipped for now), the login limiter is still in-process. See `WEEK_3_CLOSURE_REGISTER.md` sections 4-B, 4-C and 4-E.
