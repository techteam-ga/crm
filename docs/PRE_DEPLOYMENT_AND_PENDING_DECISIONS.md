# Pre-deployment and pending decisions — MASTER REGISTER

Date: 2026-10-06 · **Authoritative checklist** of everything still pending before client UAT and production go-live. It merges and deduplicates the open items; the detailed registers are kept and remain the source for history and wording:
`WEEK_3_CLOSURE_REGISTER.md` · `CLIENT_DECISIONS_REQUIRED.md` (sections A, B, B2–B5) · `WEEK_4A_ASSOCIATES.md` · `HOSTED_DEV_VALIDATION_LOG.md` · `VERCEL_STAGING_DEPLOYMENT.md` · SRS v1.2 §20 (open items) · Phase plan §4.4–4.6.

## 1. Where the project stands

| Area | Status |
|---|---|
| Weeks 1–3 | built; Week 3 development FROZEN; production readiness NOT complete |
| Week 4 / 4A Associate Foundation | LOCAL COMPLETE + HOSTED DEV VERIFIED (27 / 27 migrations aligned) |
| Week 4 / 4B onward | NOT started (needs the answers in §3) |
| Actual-account UAT | NOT done for any non-Super-Admin role |
| Deployment | none yet; Vercel **staging / UAT** prepared (see `VERCEL_STAGING_DEPLOYMENT.md`), connected to the **DEV** Supabase project — this is NOT production architecture |
| Production go-live | NOT ready (see §6, §7) |

Classification used below — a question is marked with every column that applies:
**STG** blocks the current staging deployment · **UAT** blocks client UAT of the affected feature · **W4** blocks a later Week 4 milestone · **PROD** blocks production · **DEFER** safe to defer.
A business-rule question does NOT block staging when its feature is not built / not exposed. **No question below blocks the staging deployment.**

## 2. Week 4 — associate questions (Q-W4)

### 4A carry-forward (4A is built with safe defaults)
| ID | Question | Current safe behaviour | STG | UAT | W4 | PROD |
|---|---|---|---|---|---|---|
| Q-W4-01 | What is the final Associate Code format? | `DEV-ASC-000001` development placeholder (changing it affects new associates only) | – | – | – | ✔ |
| Q-W4-02 | Is the Associate Code the same as the Sponsor Code, or are they two separate codes? | separate; no Sponsor Code exists | – | – | ✔ 4B | ✔ |
| Q-W4-03 | Which KYC documents / details are required for associates? | no associate KYC (customer document types NOT reused) | – | – | ✔ (later 4A step) | ✔ |
| Q-W4-04 | Should a manual rank correction ever be allowed? | not possible: rank is set once at creation | – | – | ✔ 4G | confirm |
| Q-W4-05 | Should an inactive associate ever be reactivated? | not possible: inactive is final | – | – | – | confirm |

### 4B hierarchy
| ID | Question | STG | UAT | W4 | PROD |
|---|---|---|---|---|---|
| Q-W4-06 | Who receives a Sponsor Code: all associates, SPA and above, or another rule? (OI-8) | – | – | ✔ 4B | ✔ |
| Q-W4-07 | Can every associate have juniors, or only SPA and above? (FR-ASC-003) | – | – | ✔ 4B | ✔ |
| Q-W4-08 | Can Admin create a top-level associate with no sponsor / upline? | – | – | ✔ 4B | ✔ |
| Q-W4-09 | Can an upline change after placement? If yes: who may change it, is approval required, and does historical commission keep the old hierarchy? | – | – | ✔ 4B | ✔ |
| Q-W4-10 | Can an inactive associate remain the upline of existing juniors? | – | – | ✔ 4B | ✔ |
| Q-W4-11 | Can an inactive associate sponsor NEW associates? | – | – | ✔ 4B | ✔ |
| Q-W4-12 | Does the Sponsor Code owner always become the new associate's direct upline, or are Sponsor and Direct Upline separate concepts? | – | – | ✔ 4B | ✔ |

### 4B-2 public joining
| ID | Question | STG | UAT | W4 | PROD |
|---|---|---|---|---|---|
| Q-W4-13 | Can a public joiner log in immediately, or only after Super Admin approval? (OI-12 / FR-AUT-008) — **ANSWERED by the owner 2026-11-21:** the joiner chooses a User ID + password on the Join Form and can sign in at once, but sees ONLY the Application page (status → Complete Profile) until approved by the sponsor / an upline / staff and the profile is completed; then the login becomes a Property Advisor. See `WEEK_4_SALES_TEAM.md` § Self-registration. | – | – | ✔ 4B-2 | ✔ |
| Q-W4-14 | Does a public joiner enter the hierarchy before or after approval? | – | – | ✔ 4B-2 | ✔ |
| Q-W4-15 | What defines a duplicate associate: phone, email, PAN, another field, or a combination? | – | – | ✔ 4B-2 | ✔ |
| Q-W4-16 | Should Sponsor Code validation show the sponsor's name publicly, or only Valid / Invalid? | – | – | ✔ 4B-2 | ✔ |

### Advisor ownership / sales attribution
| ID | Question | Current safe behaviour | STG | UAT | W4 | PROD |
|---|---|---|---|---|---|---|
| Q-W4-17 / CD-21 | What does an Advisor's "own" business mean — separately for **own customers, own bookings, own EMI, own payments**? Source: selling associate, customer-introducing associate, or record creator? Does an Advisor also see the business of their downline? | Advisor bookings "own" = bookings the Advisor created; own customers / EMI / payments **fail closed** (sees none); Associates = own linked profile only | – | ✔ (Advisor UAT is limited to what is defined) | ✔ 4D | ✔ |
| Q-W4-18 | When staff create a booking, who is the selling associate? Is it mandatory? Can there be a Company / Direct sale with no associate, and does it generate zero commission? | bookings carry no associate | – | – | ✔ 4D / 4E | ✔ |

### Commission (nothing is built; nothing is assumed)
| ID | Question | STG | UAT | W4 | PROD |
|---|---|---|---|---|---|
| CD-2 | On exactly what amount is commission calculated? The exact formula over plot value, area, rate, discount, premium and final selling price. | – | – | ✔ 4E | ✔ |
| Q-W4-19 | What event generates commission: booking confirmed, first payment, each payment, full payment, booking completion / sale closed, or another? | – | – | ✔ 4E | ✔ |
| Q-W4-20 / OI-4 | Leadership commission when a rank is missing in the upline chain (e.g. PA directly under TM: TM's own 1 % or the 3 % difference?) | – | – | ✔ 4E | ✔ |
| Q-W4-21 | What happens when two uplines hold the same rank? | – | – | ✔ 4E | ✔ |
| Q-W4-22 | What happens when an upline's current rank is below the seller's rank? | – | – | ✔ 4E | ✔ |
| Q-W4-23 | How many upline levels are eligible for leadership commission? (SET-002 "the levels it applies to") | – | – | ✔ 4E | ✔ |
| Q-W4-24 | Do inactive associates earn leadership commission from existing downlines? | – | – | ✔ 4E | ✔ |
| Q-W4-25 | What happens to GENERATED BUT UNPAID commission if the booking is cancelled? **Confirmed rule kept: PAID commission is never automatically reversed (FR-CAN-003 / FR-COM-006).** | – | – | ✔ 4E / 4F | ✔ |
| Q-W4-26 | What makes generated commission Payable? | – | – | ✔ 4F | ✔ |
| Q-W4-27 | What rounding rule applies to commission amounts? | – | – | ✔ 4E | ✔ |
| Q-W4-28 / OI-5 | Direct commission % for EBP and CBP ("as per company policy") | – | – | ✔ 4C / 4E | ✔ |
| Q-W4-29 | Are GST / TDS or other deductions applied to associate commission or payouts? (FR-ACC-006 only says GST is an optional associate field) | – | – | ✔ 4F | ✔ |

### Sales, targets, promotion
| ID | Question | STG | UAT | W4 | PROD |
|---|---|---|---|---|---|
| CD-18 | Exactly what counts as a SALE (Reserved, Booked, Completed / Sold, a payment threshold, another rule)? Also what booking completion requires and whether the plot becomes Sold. | – | – | ✔ 4G / 4H | ✔ |
| Q-W4-30 / OI-5 | All missing target values (Team, Area, Business, Regional, Zonal targets marked *) | – | – | ✔ 4G | ✔ |
| Q-W4-31 / OI-6 | Confirm the reading of the promotion criteria (criteria are what a rank must meet to move up; the sheet's SPA row replaces the meeting value) | – | – | ✔ 4G | ✔ |
| Q-W4-32 / OI-7 | Define "active associate", "eligible sale", "eligible plot", "eligible / developed junior" | – | – | ✔ 4G | ✔ |
| Q-W4-33 | ₹3,000 incentive: every eligible plot of the achieved period, or another calculation? | – | – | ✔ 4G | ✔ |
| Q-W4-34 | Individual targets for ranks above PA | – | – | ✔ 4G | ✔ |
| Q-W4-35 | Review periods: rolling from the rank-effective date, or calendar periods? | – | – | ✔ 4G | ✔ |
| Q-W4-36 | Initial rank for a public joiner | – | – | ✔ 4B-2 / 4G | ✔ |
| Q-W4-37 | Are manual rank corrections allowed? (same as Q-W4-04) | – | – | ✔ 4G | ✔ |
| Q-W4-38 | Is demotion completely out of scope? | – | – | ✔ 4G | ✔ |

### Payouts
| ID | Question | STG | UAT | W4 | PROD |
|---|---|---|---|---|---|
| Q-W4-39 | How are payouts grouped: one per commission line, or one per associate per period? | – | – | ✔ 4F | ✔ |
| Q-W4-40 | Who marks a payout Payable? | – | – | ✔ 4F | ✔ |
| Q-W4-41 | Who marks a payout Paid? | – | – | ✔ 4F | ✔ |
| Q-W4-42 | Can the same person Verify and Approve? | – | – | ✔ 4F | ✔ |
| Q-W4-43 | Can a payout be rejected? | – | – | ✔ 4F | ✔ |
| Q-W4-44 | Can a payout return to an earlier stage? | – | – | ✔ 4F | ✔ |
| Q-W4-45 | Is there a minimum payout amount? | – | – | ✔ 4F | ✔ |
| Q-W4-46 | Are partial payouts allowed? | – | – | ✔ 4F | ✔ |
| Q-W4-47 | What is mandatory at Paid: payment date, reference / transaction number, bank / payment details, remarks? | – | – | ✔ 4F | ✔ |

**For the user (not the client):** should the confirmed Sheet percentages (direct and leadership % per rank, review months) enter through a reviewed data migration or be typed by the Super Admin on the Settings screen (4C)?

## 3. Which questions block which Week 4 milestone

| Milestone | Blocked by |
|---|---|
| 4B hierarchy + Sponsor Code | Q-W4-02, 06, 07, 08, 09, 10, 11, 12 |
| 4B-2 public join | Q-W4-13, 14, 15, 16, 36 |
| 4C commission / promotion settings | Q-W4-28 (EBP / CBP stay "not configured" until answered — not a hard block) and the user's data-entry choice above |
| 4D attribution + Advisor scope | Q-W4-17 (CD-21), Q-W4-18 |
| 4E commission engine + statement | CD-2, Q-W4-19 … 25, 27, 28 |
| 4F payouts | Q-W4-25, 26, 29, 39 … 47 |
| 4G targets / promotion / incentives | CD-18, Q-W4-30 … 38, Q-W4-04 |
| 4H sales views + Week 4 closure | CD-18 |

## 4. Existing Week 1–3 client decisions (brought forward; wording in `CLIENT_DECISIONS_REQUIRED.md` B5)

| ID | Short question | Current safe behaviour | STG | UAT | W4 | PROD | DEFER |
|---|---|---|---|---|---|---|---|
| CD-1 | Payment required before Booked; what keeps a reservation alive | nothing enforced | – | – | – | ✔ | |
| CD-2 | Price / rate / discount meaning; total price | no price, no outstanding | – | – | ✔ | ✔ | |
| CD-3 / 3b | Reservation hold period; automatic release | 48 h placeholder, manual release | – | – | – | ✔ | |
| CD-4 | Payment modes / types; is the reference mandatory | masters empty (ZZ-TEST values on DEV) | – | ✔ (payments UAT needs the real lists) | – | ✔ | |
| CD-5 | Receipt number format, company details | `DEV-RCPT-…` placeholder | – | – | – | ✔ | |
| CD-6 | EMI schedule generator inputs | explicit schedule typed in | – | – | – | ✔ | |
| CD-7 | KYC rule (verification, mandatory documents) | not enforced | – | – | – | optional | |
| CD-8 | EMI edge cases | colour NULL = "Needs a rule" | – | – | – | ✔ | |
| CD-9 | Late-penalty rule | none | – | – | – | ✔ | |
| CD-10 | Overpayment / advance | allocation cannot exceed what is due | – | – | – | ✔ | |
| CD-11 | Payment reversal / correction | none (append-only) | – | – | – | ✔ | |
| CD-14 | Razorpay account, fee bearer, methods (OI-14) | fake gateway only, disabled | – | – | – | ✔ | |
| CD-15 | Test / live key strategy (env-only recommended) | env-only, Test Connection disabled | – | – | – | ✔ | |
| CD-16a | Expense edit / void lifecycle | append-only | – | – | – | ✔ | |
| CD-16b | Expense heads list | master empty | – | ✔ (expenses UAT needs heads) | – | ✔ | |
| CD-16c | Extra expense fields | none | – | – | – | ✔ | |
| CD-16d | Expense role grants | provisional (Accounts view + add, Management view) | – | – | – | confirm | |
| CD-17 | Gateway refund vs manual (OI-18) | manual only | – | – | – | – | ✔ (while refunds stay manual) |
| CD-18 | Sale definition / booking completion | not built | – | – | ✔ | ✔ | |
| CD-19 | Ledger debit / credit convention | placeholder; no balance | – | – | – | ✔ | |
| CD-20 | Notifications now or Week 5 | not built | – | – | – | Week 5 | |
| CD-21 | Advisor "own" (= Q-W4-17) | fails closed | – | ✔ | ✔ | ✔ | |
| CD-22 | Staging host / webhook URL / PDF runtime | **staging host now proposed: Vercel** (see `VERCEL_STAGING_DEPLOYMENT.md`); webhook URL only needed for 3E-E | – | – | – | ✔ | |
| CD-23 | Gateway payment that succeeds after cancellation | `needs_review`, no automatic posting | – | – | – | ✔ | |
| 3D Q1 | One or two approvals for cancellation + refund | one approval (default) | – | confirm in UAT | – | confirm | |
| 3D Q4 | Cancellation reason: free text / list / both | free text, compulsory | – | confirm in UAT | – | confirm | |
| 3D Q5 | GST: typed amount / calculated / both | typed final amount | – | confirm in UAT | – | confirm | |
| 3D Q6 | Government-fee reference optional / compulsory | optional | – | confirm in UAT | – | confirm | |
| 3D Q7 | Wording for EMI instalments of a cancelled booking | "Closed — booking cancelled" | – | confirm in UAT | – | confirm | |
| 3D Q8 | What the Super Admin may do with an On Hold case | withdraw only | – | confirm in UAT | – | confirm | |
| 3D Q9 | Online payment in progress when cancelling | blocks Cancel & Release | – | confirm in UAT | – | confirm | |
| 3D Q10 | Extra details on each refund part | amount, date, optional reference | – | confirm in UAT | – | confirm | |

**RESOLVED — not reopened:** CD-12 (Super Admin only cancels; Reserved and Booked) and CD-13 (deductions typed in; parts by Super Admin or Accounts; each part a ledger Debit).

## 5. Week 1–2 items and SRS open items still pending (summary; full wording in `CLIENT_DECISIONS_REQUIRED.md` A, B, B2–B4)

| Item | Needed by | Class |
|---|---|---|
| W1-01 lockout duration (15 min placeholder); failed-login limit and inactivity timeout confirmation | production | PROD |
| W1-02 User ID format · W1-03 temporary-password process · W1-11 password rule | production | PROD (confirm) |
| W1-04 payment-mode / payment-type / document-type values (= CD-4; document types also gate KYC upload) | UAT of payments and KYC | UAT + PROD |
| W1-10 official logo and assets · W1-13 signed SRS and first real user list with roles | before UAT accounts / production | UAT (user list) + PROD |
| W1-12 audit-log export / retention | production | PROD |
| OI-11 platform (responsive web only) · OI-13 forgot password (Super Admin reset only) | production | PROD (confirm) |
| OI-12 associate self-registration (= Q-W4-13) | 4B-2 | W4 |
| OI-1, OI-2, OI-3, OI-9 investors | Week 5 | DEFER (Week 5) |
| OI-10 follow-ups / communication | Week 5 | DEFER |
| OI-15 hosting and domain (staging proposed: Vercel; production undecided) | production | PROD |
| OI-16 expected scale · OI-17 legacy data migration | production planning | PROD |
| Plots / projects (B2): size vs area units, rate basis, facing values, mandatory fields, project status, deletion, "Cancelled" plot status, editing after booking, layout drawing, real project / plot data | UAT with real data + production | UAT (data) + PROD |
| Customers / KYC (B3): duplicate rule, login timing, KYC verification, replace / remove documents, **upload size policy (see Vercel 4.5 MB note)**, KYC permission, contact fields, nominee rules, GST format, audit masking | production | PROD |
| Bookings (B4): early release of an active reservation, automatic expiry, investor booking grants, human-readable booking number | production | PROD |

## 6. Infrastructure / production hardening (not client decisions)

| Item | STG | UAT (public) | PROD |
|---|---|---|---|
| Real Supabase validation gate (`REAL_SUPABASE_VALIDATION.md`) | – | – | ✔ |
| Separate PRODUCTION Supabase project (staging uses DEV) + backups / restore test (SEC-12) | – | – | ✔ |
| 3E-E real Razorpay (credentials, HTTPS webhook URL, CD-14, CD-15, CD-22, signature / header / event compatibility, Test Connection) | – | – | ✔ (if online payments are in go-live scope) |
| `GATEWAY_TRUSTED_PROXY_HOPS` / Vercel `X-Forwarded-For` behaviour — verify on the deployment | – | verify | ✔ |
| Login limiter is per-process (per serverless instance on Vercel); account lockout in the database still applies | documented limitation | documented limitation | ✔ (shared limiter required) |
| Content-Security-Policy not set (other security headers are) | – | – | ✔ |
| `pg_cron` not active → no automatic EMI colour history / Red requests | – | understood | ✔ (approved automation) |
| KYC upload passes through a Vercel function (platform request limit ~4.5 MB vs app limit 5 MB) | – | documented limitation | ✔ (decide size policy or direct-to-storage upload) |
| Limiter key secret salt · helper-function ACLs | – | – | DEFER |
| PDF prints "INR" instead of "₹" | – | cosmetic | cosmetic |
| Production domain, DNS, email sender (not used today), monitoring / alerting, error tracking | – | – | ✔ |

## 7. Actual-account UAT (still OPEN — simulation is NOT UAT)

Live-proven so far: **Super Admin** and **anonymous** only. Each role below needs a real account on the staging deployment (created by the Super Admin; temporary password shown once; forced change at first login).

| Role | Week 1–3 checks | 4A checks |
|---|---|---|
| Accounts | sees Payments, Online Payments (view + reconcile), Receipts, EMI (full), Project Expenses (view + add), refund-part recording on a completed case; no Settings; no cancellation workflow | **Associates hidden** (no menu; `/associates` redirects; API 403) |
| Management | read-only finance, EMI, expenses, bookings, customers, plots; no writes | **Associate directory visible, read-only** (no Add / Edit / Deactivate / login link) |
| Sales Admin | full plots, bookings, customers; read-only finance / EMI; no expenses | **Associate directory visible, read-only** |
| Property Advisor | plots view, own bookings (created by them), "My Customers" empty (CD-21), no finance | **linked**: "My Associate Profile" shows only their own profile and rank history, other associates hidden / 404; **unlinked**: empty |
| Investor | plots view only; no bookings unless granted; no finance | **Associates hidden** |
| Customer | dashboard only (portal is Week 5) | **Associates hidden** |
| Super Admin (re-check on staging) | everything incl. cancellation, gateway settings (disabled) | add / edit / deactivate / link / unlink |
| Anonymous | every page → login, every API → 401 | `/associates` → login, API 401 |

## 8. Go-live checklist (summary — the Vercel-specific steps are in `VERCEL_STAGING_DEPLOYMENT.md`)

**Before client UAT**
- [ ] Staging deployed and smoke-tested (`VERCEL_STAGING_DEPLOYMENT.md` §8)
- [ ] X-Forwarded-For behaviour on Vercel verified and recorded
- [ ] Real payment modes / types (CD-4), document types (W1-04), expense heads (CD-16b) entered — or UAT scope excludes those features
- [ ] Real UAT user list from the client (W1-13); one account per role created on staging
- [ ] UAT scope note sent: placeholder receipt / associate codes, no price / outstanding / penalty, gateway disabled, no notifications, staging shares the DEV database
**Before production**
- [ ] Every PROD-classified decision in §2, §4, §5 answered and implemented
- [ ] Everything in §6 marked PROD resolved
- [ ] Actual-account UAT (§7) signed off per role
- [ ] Separate production Supabase project + production Vercel project / domain; backups and restore test
- [ ] Week 4 and Week 5 scope completed or formally excluded


## 2A. Week 4 / 4B–4H placeholder defaults now IN THE CODE (local only; each must be confirmed or changed by the client)

The Week 4 sales-team build (user decision: *placeholder defaults, labelled and registered*) answers the Q-W4 questions above with the defaults listed in `docs/WEEK_4_SALES_TEAM.md`
("PLACEHOLDER defaults" table). They are data (settings / `rank_criteria`) or clearly marked rules in SQL, never hidden constants. Until the client confirms them, commission, payout,
incentive and promotion results are **not production-valid**. Open items still not built: OI-10 follow-ups / Communication, associate KYC, notifications (FR-PAY-003, FR-NOT-005),
investor returns format (OI-1), gateway investor payment (OI-2).

### 2B. Associate self-registration placeholders (migration `20270509100000_associate_onboarding`, local only)
| Item | PLACEHOLDER default | Where |
|---|---|---|
| Joining fee amount | 0 = not collected (the fee section is hidden) | setting `associates.joining_fee_amount` |
| Joining fee payment modes | UPI, Bank transfer, Cheque, Cash; fee recorded as `recorded`, Accounts verification UI not built yet | setting `associates.joining_fee_modes`, table `associate_joining_fees` |
| Required onboarding documents | PAN card, Address proof, Photograph, Bank proof (all required) | `master_items` type `associate_document_type` (editable under Masters) |
| Who may approve a join request | staff with associates.edit + scope all, the sponsor, or any upline of the sponsor (owner decision 2026-11-21) | `app.can_decide_join`, `rpc_decide_join` |
| Activation | submitting Complete Profile activates at once (no second review; owner decision 2026-11-21) | `rpc_complete_onboarding` |
| Re-applying after rejection | not supported: the rejected applicant's User ID stays taken; the mobile number is free again | — |
