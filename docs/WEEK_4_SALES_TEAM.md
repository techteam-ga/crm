# Week 4 / 4B → 4H — Sales & Sales Team (LOCAL; PGlite-verified; hosted DEV NOT yet applied)

Status: built to the BRD (SRS v1.2 §5, §9.8–9.14, Table 9, Table 14 P22–P31, P37–P38) with **PLACEHOLDER defaults** for every open item (user decision: *placeholder defaults,
labelled and registered*). **Nothing here is a confirmed business rule until the client answers the questions in `PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md` §2.**
Migrations 20270131 … 20270307 are local only (forward-only; hosted DEV push needs explicit approval). Test evidence: `docs/WEEK_4_SALES_TEAM_TEST_REPORT.md`.

## What was wrong before (audit)
| Finding | Fix |
|---|---|
| Bookings and customers had no associate: nothing outside `associates` read `associates.user_id` | `bookings.associate_id` (selling associate), `customers.associate_id` (introducing associate) |
| An Advisor saw **0 customers** ("own" compared the customer's portal login with the advisor) and could not add one, so could not book | `app.customer_visible` (own associate / created by me / downline); Advisor gets `customers.add` (own); customer stamped with his associate |
| "Own" bookings = created-by-me only; staff-made bookings for an advisor were invisible to him | `app.booking_in_scope(created_by, customer, associate)`: own / downline / all; all payment / receipt / EMI / gateway / refund readers rewritten to the same rule |
| No sponsor, upline, Sponsor Code, join, tree, "My Team" | 4B-1 |
| No sales tracking, commission, payouts, promotion, investors | 4D–4H |
| Ranks had no %/targets; no commission settings | 4C: sheet loaded as data (`app.load_rank_sheet()`), `rank_criteria`, Settings editors |
| Receipts printed no associate | snapshot builder fills the selling associate |

## Milestones and objects
| # | Migration | Objects |
|---|---|---|
| 4B-1 | `20270131100000_associate_hierarchy` | `associates.sponsor_id / sponsor_code / mobile / email / approval_status / source / decided_*`, `associate_closure` (trigger-maintained, no end-user access), `app.current_associate_id / associate_in_downline / associate_visible`, `rpc_create_associate` (sponsor, contact), `rpc_join_associate` + `rpc_check_sponsor_code` (service role only), `rpc_decide_join`, setting `associates.sponsor_code_min_rank_level` |
| 4B-2 | `20270207100000_sales_attribution` | `bookings.associate_id`, `customers.associate_id`, `rpc_reserve_plot(plot, customer, associate)`, `rpc_set_booking_associate`, customer / booking scope functions and policies |
| 4C + 4E | `20270214100000_commission_engine` | `rank_criteria`, `commissions`, `app.generate_commission / evaluate_incentive / review_window`, `rpc_update_rank_rules`, `rpc_update_commission_setting`, confirm-booking hook, cancel flag |
| 4F | `20270221100000_payouts` | `payouts`, `payout_stage_history`, `rpc_generate_payouts / payout_verify / approve / payable / paid / reject`, actions `payout.generate`, `payout.pay` |
| 4G | `20270228100000_career_promotion` | `promotion_requests`, `app.career_progress`, `rpc_career_progress / process_promotion / decide_promotion`, rank history reason `promotion` |
| 4H | `20270307100000_investors` | `investors`, `investments`, `rpc_create_investment / verify_investment / set_investor_login / my_referrals` |

Pages: `/associates` (sponsor, approval), `/team` (P23 Team Tree / My Team), `/team/sponsor` (P24), public `/join`, `/sales`, `/career` (P25), `/commissions` (P29), `/incentives` (P30),
`/payouts` + `/payouts/[id]` (P31), `/investors` (P26–P28; advisor = referrals, investor = own), `/settings/commission-rules` (P37 + P38), advisor dashboard KPIs.
API: see `src/app/api/v1/{associates,sponsor,sales,commissions,incentives,payouts,promotions,investors,investments,settings/commission}`.

## PLACEHOLDER defaults (all to be confirmed — register)
| Open item | Default | Where it lives |
|---|---|---|
| OI-8 / Q-W4-06,07 | Sponsor Code from rank level 2 (SPA) | setting `associates.sponsor_code_min_rank_level` (editable) |
| Q-W4-08..12 | root associates allowed; sponsor = direct upline; immutable; inactive keeps juniors but cannot sponsor | guard trigger |
| OI-12, Q-W4-13/14/36 | public joiner = PENDING until Super Admin approves; starts at the lowest rank; no login created | `rpc_decide_join` |
| Q-W4-15/16 | duplicate = same mobile; sponsor check valid / invalid only | unique index, `rpc_check_sponsor_code` |
| CD-21, Q-W4-17/18 | advisor books as himself; staff choose seller; none = company sale (no commission); own = own associate, self_downline = + downline | `app.booking_in_scope` |
| CD-2, Q-W4-19/27 | base = rate − discount (rate read as total price); generated on confirmation; half-up 2 dp | setting `commission.base_rule` (doc), `app.generate_commission` |
| OI-4, Q-W4-20..24 | leadership: each upline of strictly higher rank than every closer upline earns his own leadership %; inactive earn nothing | `app.generate_commission` |
| Q-W4-25 | paid never reversed; unpaid lines of a cancelled booking flagged `review` | trigger |
| OI-5/6/7, Q-W4-30..35 | sheet loaded; `*` targets and EBP/CBP direct % empty = "Needs a rule"; active = sale in 90 days; eligible = booked & not cancelled; incentive per eligible plot at 100%; rolling windows; promotion INTO ZBM/EBP/CBP needs approval | `rank_criteria`, settings `commission.*` |
| Q-W4-39..47 | per-associate payouts; verifier ≠ approver; Accounts generate / payable / paid; reject with reason; paid needs date + reference | payout functions |
| OI-1/2/3/9 | manual investor payment; returns "format pending"; investor-seller earns nothing; 5% sponsor, once per investment, only after verification | `commission.sponsor_investor_pct` |
| OI-10 | follow-ups and Communication not built | — |
| (not built) | notifications (FR-PAY-003, FR-NOT-005) are Week 5; EMI-linked automation unchanged; no associate KYC | — |

## Security
Server pipeline unchanged; all new tables RLS default-deny with SELECT-only policies; writes only through SECURITY DEFINER functions (`search_path=''`); closure table has no end-user
privilege; public `/join` + `/sponsor/{code}` are same-origin, strict-zod, DB-throttled (fail closed) and use service-role-only RPCs; invisible rows are 404; audit triggers on every new table.

## Tests
`tests/db/associate-hierarchy.test.ts` (16), `tests/db/sales-engine.test.ts` (27), `tests/db/sales-seed.test.ts`, existing DB suite re-run; `tests/e2e/sales/*.spec.ts` (real stack, `npm run test:e2e:sales`).
Seed: `supabase/seeds/sales_team_seed.sql` (after the comprehensive seed; idempotent; ZZ-SALES names).

## Self-registration through a Sponsor link (owner decisions 2026-11-21; LOCAL, PGlite-verified, not pushed)
Migration `20270509100000_associate_onboarding` (additive; builds on `20270503100000_identity_fields` for PAN / Aadhaar / profession).

| Step | What happens | Code |
|---|---|---|
| 1. Register | `/join?code=SP-…` — 3-step wizard (Sponsor verified + locked → details → User ID + password). Creates a login with the no-permission role **Associate Applicant** and a PENDING request under the sponsor (one transaction; Auth account removed again if it fails). Sponsor + uplines notified. | `join-form.tsx`, `POST /associates/join`, `rpc_join_associate_v2` |
| 2. Status | The applicant signs in; the app shell sends any login that owns a not-yet-active application to `/application` (status timeline / rejection reason). | `(app)/layout.tsx`, `src/app/application`, `GET /me/application` |
| 3. Approve | Staff (associates.edit + all) **or the sponsor / any upline** approve or reject from My Team, Sponsor Code & Join, or the associate profile. Approval = Associate Code + initial rank history + Sponsor Code (if the rank qualifies) + tree position (unchanged 4B semantics). Uplines now see pending requests placed under their downline (`app.associate_visible_v2`). | `rpc_decide_join` (replaced), `app.can_decide_join`, `rpc_can_decide_join`, `GET /associates/pending`, `pending-requests.tsx` |
| 3b. Assign a booking (pop-up) | Right after **Approve**, staff with full booking + customer access get an optional **"Assign a booking"** pop-up: project → available plot → new or existing customer → rate / discount / payment plan, with the newly approved associate as the **selling associate** (a new customer gets that associate as the introducing associate). Same building blocks, APIs and idempotent sequence as the Add Associate booking section (customer → reserve → confirm; a failed step retries without duplicates); **Skip for now** closes it. Sponsors / uplines (advisors) do not get it: the database lets an advisor book only as himself. Commission for the associate and uplines follows the normal rules; the applicant still completes the profile. | `assign-booking-dialog.tsx`, `associate-approval.tsx`, `canAssignBookingAfterApproval`, `bookingAfterApproval`; APIs `GET /bookings/available-plots`, `POST /customers`, `POST /bookings/reserve`, `POST /bookings/{id}/confirm` |
| 4. Complete profile | Address, PAN, Aadhaar, profession, bank (payouts), nominee, required documents (private `kyc-documents` bucket, `associates/<id>/…`), joining fee if the setting is > 0. | `application-panel.tsx`, `POST /me/application/documents`, `POST /me/application/complete` |
| 5. Activate | On submit: login role → Property Advisor, `associates.user_id` linked, `onboarding_status = active`; sponsor + uplines notified. From here the associate is like any other (commission, payouts, career, Sponsor Code, team). | `rpc_complete_onboarding` |

New objects: `associates.applicant_user_id / onboarding_status / profile_completed_at`, `associate_profiles`, `associate_nominees`, `associate_documents`, `associate_joining_fees` (RLS: the person + associates scope all; SELECT only), audit actions `associates.join_submitted / document_uploaded / onboarding_completed`, master type `associate_document_type`, settings `associates.joining_fee_*`. Approved-but-incomplete associates are hidden from the staff seller picker. Old pending requests without a login still approve exactly as before.
Tests: `tests/db/associate-onboarding.test.ts` (18), updated `associate-hierarchy` / `access` / `schema` / `comprehensive-seed` expectations, `tests/unit/sales-team.test.ts` (join + Complete Profile schemas).

## Sales Team fix & UX pass (2026-11-24; local code, hosted DEV data)
**Root cause of the broken pages.** All 56 migrations are applied on hosted DEV and `associates_sponsor_id_fkey` exists there, but hosted PostgREST does not resolve the *self-referencing* embed `sponsor:associates!associates_sponsor_id_fkey(...)` (PGRST200; a schema-cache reload did not help, other FK-name hints work). Associates, Team Tree, Sponsor Code & Join and the associate profile threw on the server. Fix (no migration): the sponsor is read with ONE batched query under the caller's RLS (`sponsorsByIds` in `src/server/services/associates.ts`, also used by `associate-onboarding.ts`); an upline outside the viewer's scope stays `null`, as before.

Other changes: distinct sidebar icons (Team Tree = network, Sponsor Code = user-plus, Sales = handshake); Sales **Export CSV** now calls `/api/v1/sales?…&format=csv` (it pointed at the page and downloaded HTML); `salesQuerySchema` rejects From > To (422 on the API, a message on the page); Add-Associate option lists (ranks / sponsors / projects) load only while the dialog is open (`?new=1`); Rank & Promotion shows a "Select an associate" placeholder for staff and the approvals card only when there are requests or the viewer may decide; rank codes no longer hard-coded in copy; Sponsor Code & Join is one card; badges / codes / dates no longer wrap.
Demo data: `node scripts/seed-sales-team-demo.mjs` (through the real API, idempotent) — Aarav Sharma (CBP) → Rahul Mehta (TM) → Sneha Reddy (SPA) → Karan Singh / Pooja Iyer (PA); Imran Khan (PA) under Rahul.
Evidence: `npx playwright test -c playwright.sales-team-ui.config.ts` → `test-evidence/sales-team/<viewport>/NN-<screen>-<role>-<state>.png` + HTML report; API isolation checks in test 10.
