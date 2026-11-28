# Associate self-registration — test evidence (2026-11-21)

Feature: Sponsor link → Join wizard (own login) → approval by sponsor / upline / staff → Complete Profile (KYC, bank, nominee, documents, joining fee) → activation as Property Advisor.
Migration `20270509100000_associate_onboarding` (LOCAL; not pushed to hosted DEV). Design: `WEEK_4_SALES_TEAM.md` § Self-registration.

## Results

| Layer | Suite | Result |
|---|---|---|
| Database rules (PGlite, all migrations + seed) | `tests/db/associate-onboarding.test.ts` | **21 / 21 passed** (incl. booking right after approval) |
| Server input validation (zod) | `tests/unit/sales-team.test.ts` — Join + Complete Profile schemas | **all onboarding cases passed** (the one failure in that file, "Mark Paid…", is the payout schema changed by the parallel UAT-fix work, not this feature) |
| UI end-to-end (Playwright, Chrome) | `tests/e2e/onboarding.spec.ts` × desktop-1280 / tablet-768 / mobile-375 | **90 / 90 passed** (30 cases × 3 viewports, incl. the Assign-a-booking pop-up B1–B7; run of 2026-11-21 17:00) |
| Existing Join tests (updated for the wizard) | `tests/e2e/sales-preview.spec.ts` (`-g "Join form\|join:"`) | **9 / 9 passed** |

**What the Playwright run is — and is not.** The public `/join` and `/login` pages run for real; the browser's API calls are answered by `page.route` (nothing reaches a database). The session-protected screens (`/application`, pending-requests card, associate profile) are rendered through dev-preview fixtures with the same components. The database behaviour behind those calls is proven by the DB suite. A true end-to-end run on hosted Supabase DEV was **not** done: the migration (and the parallel work's `20270503100000_identity_fields`) are not applied there, and pushing needs explicit approval. This is NOT actual-account UAT.

## Evidence files

- **Separate verification folder:** `test-evidence/registration-screenshots/` (open `index.html`; rebuild with `node scripts/build-registration-evidence.mjs`).
- Named full-page screenshots, one per step: `test-evidence/onboarding/screens/<desktop-1280|tablet-768|mobile-375>/<case>-<step>.png` (42 per viewport, 126 total).
- HTML report with every test, its screenshots and final-state screenshot: `test-evidence/onboarding/report/index.html` (`npx playwright show-report test-evidence/onboarding/report`).
- Machine-readable results: `test-evidence/onboarding/results.json`.

Re-run: `npx playwright test -c playwright.onboarding.config.ts` (own port 3115, placeholder Supabase env on purpose).

## Test cases

### Join wizard — public `/join`
| # | Case | Screenshots |
|---|---|---|
| J1 | Share Link pre-fills the Sponsor Code, verifies it and locks the field | `J1-join-step1-code-from-link` |
| J2 | Share Link with an invalid code: error, Continue disabled, field editable | `J2-join-invalid-code` |
| J3 | No link: typed code is upper-cased and verified on blur | `J3-join-manual-code` |
| J4 | Step 2: name + valid mobile required, invalid email flagged, Back keeps values | `J4-join-step2-errors`, `J4-join-step2-valid` |
| J5 | Step 3: User ID format (spaces stripped, lower-case), password ≥ 8, confirmation must match, show/hide password | `J5-join-step3-errors`, `J5-join-step3-valid` |
| J6 | Happy path: every field sent (payload asserted), success shows the chosen User ID, "Sign in" opens the login page with the new-associate hint | `J6-join-before-submit`, `J6-join-success`, `J6-login-after-join` |
| J7 | Server: User ID taken → back to step 3 with the field error | `J7-join-userid-taken` |
| J8 | Server: duplicate mobile → back to step 2 with the field error | `J8-join-duplicate-mobile` |
| J9 | Server: password policy (Settings minimum) → step 3 with the field error | `J9-join-weak-password` |
| J10 | "Already applied? Sign in" link opens Sign in | `J10-login-page-hint` |

### Application page — signed-in applicant
| # | Case | Screenshots |
|---|---|---|
| A1 | Waiting for approval: 4-step timeline (done / current / todo), sponsor name, info message, no form; Sign out returns to login | `A1-application-waiting` |
| A2 | Rejected: reason shown, review step marked failed, no form | `A2-application-rejected` |
| A3 | Complete Profile: submit disabled until complete; pre-filled city / account holder; invalid PAN / Aadhaar (checksum) / PIN flagged; 4 required documents uploaded; payload asserted (PAN / IFSC upper-cased, Aadhaar digits only, no fee when the setting is 0); navigates on to the dashboard | `A3-profile-empty`, `A3-profile-validation-errors`, `A3-profile-complete-ready` |
| A4 | Upload refused by the server: reason shown, slot stays "Not uploaded yet" | `A4-profile-upload-refused` |
| A5 | Joining fee > 0: fee section shown (₹2,500), submit blocked until mode / reference / date; fee sent | `A5-profile-fee-missing`, `A5-profile-fee-ready` |
| A6 | Server refusal on submit (e.g. missing document): message shown, page stays | `A6-profile-server-refusal` |

### Approval — sponsor / upline / staff
| # | Case | Screenshots |
|---|---|---|
| T1 | Pending requests card lists the requests; Approve → confirmation → `POST /associates/{id}/decide {approve:true}` → success message | `T1-team-pending-requests`, `T1-approve-dialog`, `T1-approved` |
| T2 | Reject sends the reason shown to the applicant | `T2-reject-dialog`, `T2-rejected` |
| T3 | Server refusal (already decided / not allowed) is shown | `T3-decide-refused` |
| T4 | A viewer who may not decide sees the requests without buttons | `T4-team-pending-readonly` |
| T5 | Associate profile: the sponsor (no `associates.edit`) still gets Approve / Reject | `T5-associate-pending-sponsor` |
| T6 | Registration profile card: Aadhaar and bank account masked; PAN, nominee, fee, documents listed | `T6-associate-onboarding-card` |

### Assign a booking after approval (pop-up)
| # | Case | Screenshots |
|---|---|---|
| B1 | Staff approve → pop-up opens (3 available plots) → plot chosen (rate prefilled) → new customer → discount → Full Payment → saved; the exact calls are asserted: `POST /customers {origin:"associate_booking", associateId}` → `POST /bookings/reserve {plotId, customerId, associateId}` → `POST /bookings/bk-1/confirm {rate, discount, paymentPlan}`; "Open booking" links to the booking | `B1-popup-opened-after-approve`, `B1-popup-filled`, `B1-booking-assigned` |
| B2 | Existing customer chosen: no customer is created, reserve uses the existing id, EMI plan | `B2-popup-existing-customer` |
| B3 | Skip for now: pop-up closes, nothing is booked, request shown as approved | `B3-skipped` |
| B4 | Confirm fails once: error shown, customer section locked; retry succeeds — customer and reservation sent once, confirm twice | `B4-step-failed`, `B4-retry-succeeded` |
| B5 | Plot filter; switching project reloads the plots; a project with no free plots shows the empty state and keeps Save disabled | `B5-no-available-plots` |
| B6 | Associate profile page: staff Approve opens the same pop-up | `B6-associate-profile-popup` |
| B7 | Sponsor (advisor, no full booking access) approves: no pop-up | `B7-sponsor-no-popup` |

### Console health
| C1 | No browser console error or page error on any of the 11 onboarding screens | (assertion only) |

Every screen case also asserts **no horizontal scroll** at its viewport.

### Database cases (`tests/db/associate-onboarding.test.ts`)
Join v2 creates the restricted login + pending request + profile row, notifies sponsor and uplines, writes the audit row · service role only (anon / authenticated denied) · taken User ID, duplicate mobile, invalid Sponsor Code refused with no login left behind · applicant login sees no module data · sponsor and every upline see the pending request, sibling / downline do not · sibling, downline, Sales Admin, Accounts cannot decide; sponsor, upline, Super Admin can · approval issues the code, places it in the tree, moves to profile-pending, notifies the applicant; cannot be decided twice · reject needs a reason · no upload / completion before approval · completion needs every required document, PAN, Aadhaar, bank, nominee, and the fee when the setting is > 0 · only the applicant's own login can complete (service role only) · activation: Property Advisor role, login linked, identity saved, sponsor notified, the new advisor resolves as its own associate and appears in its sponsor's downline · an approved-but-incomplete applicant cannot approve others · **booking right after approval:** staff create a customer introduced by the new associate, reserve + confirm a plot with the new associate as seller → booking `booked`, plot `booked`, a direct commission line for the new associate plus upline lines, onboarding still `profile_pending`; the sponsor (advisor) cannot see that customer and, even with her own customer, "can only book as yourself" · legacy requests (no login) still approve to active · onboarding fields and documents are protected (forward-only / append-only).

## Notes
- In the full parallel run the Next.js dev server logged "The destination stream closed early" (requests aborted by sign-out / refresh in parallel tests). In dev mode Next forwards server errors to open tabs, which put an "Issue" badge into some screenshots. Replayed alone, the same screens log no errors (case C1).
- Not covered here: actual-account UAT on hosted DEV, the real Supabase Storage upload, and email/SMS delivery (none exists; notifications are in-app).
