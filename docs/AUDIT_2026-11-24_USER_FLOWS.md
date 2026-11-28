# Audit — User-reported flows (2026-11-24)

**Status:** AUDIT ONLY. No code, migration, setting or commit was changed while producing this file.
**Scope (round 1):** the points raised by the owner on 2026-11-24 — associate creation + credentials, sponsor-link self-registration + approval, Payment Collect, top-bar quick actions, branch consolidation, login speed, 1-month session, admin creating downline associates + assigning plots, hierarchy tree (3D / scroll / expand), default sponsor code.
**Scope (round 2, same day):** associate application forms field-by-field (input types, validations, dropdowns, submit actions per role) · commission engine (direct / leadership / gap) · plots & projects forms · "BM login shows Property Advisor portal" · Rank & Promotion page · login credentials for customers / investors / associates · referral sign-up for customers & investors · approval workflows + notifications for new associates and plot assigning. Sections 10–16.
**Rule for fixing:** every fix goes into the EXISTING modules listed per item. No new modules. SQL changes are new forward-only migrations (`create or replace`), never edits to applied migrations. Business values go to `settings` labelled `PLACEHOLDER – client to confirm` (CLAUDE.md hard rules).

How to use this file: each finding has an ID (`AUD-<area>-<n>`), a status, a severity, evidence (file:line), the root cause, and the fix. Items marked **DECISION** change a business rule or an owner-approved design and must be confirmed before being built. Work them one goal at a time in the order of §19 (decisions in §18).

Severity: **Critical** (blocks a core flow) · **High** (wrong data / wrong behaviour users will hit) · **Medium** · **Low** · **Info**.
Status: **WORKS** · **PARTIAL** · **BROKEN** · **MISSING**.

---

## 0. Summary

| Area | Verdict | Top items |
|---|---|---|
| Branches / consolidation | Nothing to merge. Every branch is already in `main`. | AUD-GIT-1..3 |
| Top bar Wallet / Create User / Create Associate | **Never existed in any commit** (they were never built in this repo) | AUD-NAV-1..4 |
| Hierarchy tree 3D / scroll / expand | Expand / collapse / search exist; **3D, zoom/pan, horizontal scroll never existed** | AUD-TREE-1..5 |
| Admin creates downline associate | Only **Super Admin** can, by default; associates **cannot** create their own downline | AUD-ASC-1..3 |
| Login + temp password at associate creation | **MISSING** — login is a separate Settings › Users step, then a Super-Admin-only link | AUD-ASC-4..6 |
| Default sponsor code on Add Associate | **BROKEN** — form hard-codes an empty sponsor | AUD-ASC-7 |
| Admin assigns plot to associate | Booking-level seller attribution exists; plot-level assignment **MISSING**; non-Super-Admin roles lack grants | AUD-ASC-8..10 |
| Sponsor-link self-registration | **Works end to end** as owner-designed (OI-12); gaps in approver roles, notifications, rejected / stuck applicants | AUD-JOIN-1..10 |
| Payment Collect | Core posting is solid and atomic; EMI allocation default, reference format, open gateway orders, >200 bookings are real bugs | AUD-PAY-1..15 |
| Login speed | 4 sequential network calls per login + 2 Auth HTTP calls and 3 sequential DB trips per page; page rendered twice after login | AUD-AUTH-1..7 |
| 1-month session | **Not possible today**: 30-min idle timeout, hard cap 480 min, activity cookie dies on browser close | AUD-SES-1..7 |
| Build health | `npm run typecheck` PASS. `npm run lint` 259 errors — **all in generated `test-evidence/` files**, 0 in source | AUD-BLD-1..3 |
| Associate application forms (round 2) | 3-layer validation (client / zod / SQL) is consistent; **Assign-booking pop-up unmounts after approval**, Link-login offers applicant logins, join-form password rule hard-coded, no staff view of associate KYC docs, no post-activation bank/nominee edit | AUD-FRM-1..16 |
| Commission engine | Direct + leadership WORK and are tested; **gap/differential MISSING (Q-W4-20)**; **base uses `rate − discount` not total price**; **review flag can never be cleared and flagged lines can still be paid**; completed bookings drop out of sales counts | AUD-COM-1..12 |
| Plots / Projects | Forms consistent; **area / plot no. of booked or sold plots can be edited → changes outstanding**; project switch keeps stale plot in New Booking; "/" dropped in plot search; no bulk create; no associate plot-hold | AUD-PLT-1..15 |
| "BM sees Property Advisor portal" | **By design (rank ≠ role) but confusing**: every associate gets role "Property Advisor"; rank 1 is also named "Property Advisor"; rank shown nowhere in the shell | AUD-RNK-1..5 |
| Rank & Promotion page | **Exists** at `/career`, labelled "My Target & Rank" for advisors; rank history not on it; no promotion notifications; not pushed to hosted DEV | AUD-RNK-6..12 |
| Customer / investor logins | **MISSING**: no login creation at create time; customer link-login has API but **no UI**; investor link-only (Super Admin) | AUD-CRD-1..5 |
| Customer / investor referral sign-up | **MISSING**: `/join` is associate-only | AUD-REF-1..3 |
| Approvals + notifications | Admin-created associates auto-approved; **advisor reserve/book has no approval**; customer notification links **bounce to dashboard**; no notifications for payout next-stage / promotion / investment queues | AUD-APR-1..8 |

---

## 1. Git / branch consolidation

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-GIT-1 | WORKS | Info | All branches (`feature/associate-registration-and-uat-fixes` local + remote, `origin/Feature_Testing`, `origin/main`) are ancestors of `main`. `git log main..<branch>` is empty for each. Re-checked directly against GitHub with `git ls-remote origin`: the remote holds **only** `main`, `feature/associate-registration-and-uat-fixes`, `Feature_Testing` — no other branch or tag. **The "associate application" features are not on another branch: everything that exists is already in `main`** (audited in §10). No feature is stranded on another branch. (`gh pr list` timed out; PRs not checked.) | `git branch -a`, `git ls-remote --heads --tags origin` | None. |
| AUD-GIT-2 | PARTIAL | High | `main` is 1 commit ahead of `origin/main` (`a225844`, not pushed), and the working tree has 86 modified tracked files, 1 deleted test (`tests/e2e/ui-evidence/zz-console.spec.ts`) and 11 untracked items. | `git status` | Commit in logical groups (see AUD-GIT-3), then push. |
| AUD-GIT-3 | PARTIAL | High | Modified (uncommitted) files import UNTRACKED files. Committing the modified files without them breaks the build: `commissions/page.tsx` + `incentives/page.tsx` → `sales-team/commission-statement.tsx`; `payouts/page.tsx` → `sales-team/generate-payouts-button.tsx`; `payout-detail.tsx`, `payouts-view.tsx` → `sales-team/payout-tone.ts`. Modified `src/server/services/commissions.ts:70-200` calls RPCs from untracked migration `supabase/migrations/20270601100000_commission_earners_and_totals.sql` (falls back safely at runtime on PGRST202/42883). Committed HEAD is self-consistent. | `git show HEAD:` checks | Commit those untracked files in the same commit as their importers. Migration is not pushed to hosted DEV. |
| — | Info | — | Only lost work found: one dropped stash (`7b7d02e`) which **removed** the disabled header search + sidebar tagline (already applied in `eb349f8`). It contains no Wallet / Create buttons. | `git fsck --unreachable` | None. |

---

## 2. Top navigation bar

Current top bar (`src/components/layout/app-shell.tsx:298-399`, data from `src/app/(app)/layout.tsx`): mobile menu button · notification bell (`notifications.view`, layout.tsx:92-94) · profile dropdown (name, role, User ID, Change Password, Logout). Nothing else.

| ID | Status | Sev | Finding | Evidence | Fix (existing modules) |
|---|---|---|---|---|---|
| AUD-NAV-1 | MISSING | Medium | **Wallet** button: no Wallet page or feature exists anywhere (git history included). Every `wallet` hit in `src` is the lucide `Wallet` icon (Payments nav icon layout.tsx:31/50, dashboard `admin-finance.tsx:1`, Collected KPI `payment-collect-view.tsx:12,140`). Closest existing pages: `/commissions` (earnings statement), `/payouts` (My Payouts), `/incentives` — all gated by `commission_payout.view`. | grep `wallet` | **DECISION:** a "Wallet" quick action can link to `/payouts` (or `/commissions`) for advisor-panel users. A real wallet balance would be a new module — out of scope. |
| AUD-NAV-2 | MISSING | Medium | **Create Associate** quick action not in top bar. Target exists: `/associates?new=1` opens Add Associate dialog (`associates-view.tsx:113-140`, page `associates/page.tsx:43`). | — | Add permission-gated quick action (see design below). Gate on `associates.add` **and** scope `all` (SQL requires both, AUD-ASC-1). |
| AUD-NAV-3 | MISSING | Medium | **Create User** quick action not in top bar. Create User is only a local-state dialog (`users-view.tsx:152-156`, `setCreateOpen`), so no URL opens it. | — | Make `users-view.tsx` honour `?new=1` (same pattern as associates-view), then link `/settings/users?new=1`. Gate on `settings_users.add` (`settings/users/page.tsx:14`). |
| AUD-NAV-4 | BROKEN | Medium | `/profile` page exists but **nothing links to it** (not in sidebar, not in profile dropdown). | `src/lib/nav.ts`, app-shell.tsx:375 | Add "My Profile" to the profile dropdown at app-shell.tsx:375. |
| AUD-NAV-5 | PARTIAL | Low | Associate join approvals have no nav entry or badge; pending requests are only a card on `/team` (`team/page.tsx:40-44`) and `/team/sponsor` (`:94-98`). | — | Show pending count badge on the Team Tree nav item. |
| AUD-NAV-6 | Info | Low | Incentives nav item reuses the commissions icon (`nav.ts:320`). All 38 nav hrefs resolve to an existing `page.tsx`. | — | Cosmetic. |

**Quick-action design (no new module, no role names):** in `src/app/(app)/layout.tsx` compute `quickActions` with `can(session.access, …)` + `scopeOf(…)` + `session.role.panel`; pass via `src/app/(app)/shell-frame.tsx` into `AppShell` as a new prop; render compact buttons before the bell (app-shell.tsx:~310), icon-only below `sm`. Gold for "New …" actions, outline for Wallet (SRS Table 26). Pages/APIs already re-check permissions server-side.

---

## 3. Hierarchy / Team tree

Component: `src/components/features/associates/team-tree.tsx` (158 lines) on `src/app/(app)/team/page.tsx`. Data: `teamTree()` in `src/server/services/associates.ts:414-456`, also `GET /api/v1/associates/tree`. RLS: `associates_select` → `app.associate_visible_v2` (`supabase/migrations/20270509100000_associate_onboarding.sql:190-203`). Closure trigger `associates_closure` (`20270131100000_associate_hierarchy.sql:63-81`).

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| — | WORKS | — | Nested node list (name → `/associates/[id]`, code, rank badge, inactive badge, direct-downline count), per-node expand/collapse, Expand all / Collapse all, search by name/code, total count. | team-tree.tsx:32-83, 106-112, 128-134, 151 | — |
| — | WORKS | — | Data scope: Super Admin / Management / Sales Admin (`all`) see whole tree; Property Advisor (`self_downline`) sees self + downline. New admin-created associates appear immediately under their sponsor; self-registered appear after approval. | seed.sql:74,89,95; associates.ts:449-454 | — |
| AUD-TREE-1 | MISSING | Medium | **3D view, chart/graph view, zoom/pan, view toggle** do not exist and never existed in git (`git log --all -S` for `perspective`, `rotateX`, `preserve-3d`, `react-flow`, `d3-hierarchy`: no hits; `-S"3D"` hits are sponsor codes / milestone "3D" comments). No chart/canvas library in `package.json`. | git history | **DECISION (new UI scope):** add a view toggle inside `team-tree.tsx` reusing the same `TreeNode[]`: List (today) and Chart (top-down boxes, CSS `transform: scale()` zoom/pan, optional CSS `perspective`/`rotateX` for "3D"). If the owner has this code elsewhere (another machine / repo), bring it in instead. |
| AUD-TREE-2 | MISSING | Medium | No horizontal scroll; indent caps at depth 8, so levels 9+ render flat and look like siblings. | team-tree.tsx:41 `Math.min(depth, 8)` | Wrap `<ul role="tree">` (:149) in `overflow-x-auto`, remove the depth cap. |
| AUD-TREE-3 | PARTIAL | Low | Whole tree loaded at once with `.limit(5000)`; silently truncated above 5000. No lazy loading of children. | associates.ts:414-422 | Show `TruncationNote` when the cap is hit (already used on the page). |
| AUD-TREE-4 | PARTIAL | Low | Approved-but-`profile_pending` associates show like active nodes. | associates.ts:414-422 | Select `onboarding_status`, show a "Profile pending" badge. |
| AUD-TREE-5 | PARTIAL | Low | Advisor login with no linked approved associate sees an empty tree with no explanation (`app.current_associate_id()` null, hierarchy.sql:101-103). | — | Explain in the empty state. |

---

## 4. Associate creation by Admin / associates, credentials, default sponsor, plot assignment

Roles in seed (`supabase/seed.sql:48-56`): Super Admin (system), Management, Accounts, Sales Admin, Property Advisor, Customer, Investor. **There is no role named "Admin"**; "admin" below means any admin-panel staff role. Associates grants (seed.sql:68-109): Management view/all, Sales Admin view/all, Property Advisor view/self_downline, Accounts none. **Nobody except Super Admin has `associates.add`.**

Create path: `associate-form.tsx:192-218` → `POST /api/v1/associates` (`src/app/api/v1/associates/route.ts:13-19`, checks `associates.add`) → `createAssociate` (`src/server/services/associates.ts:280-306`) → `rpc_create_associate` (latest: `20270131100000_associate_hierarchy.sql:283-351`).

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-ASC-1 | PARTIAL | **High** | Only Super Admin can create associates by default. SQL requires `has_permission('associates','add') AND data_scope('associates')='all'`. Management / Sales Admin / any custom admin role are blocked until a Super Admin grants `associates` **add, scope all** in Settings › Roles. | hierarchy.sql:297 (verified) | **Config first:** grant `associates` add/all to the intended admin role (no code). Add a db test that a non-system role with that grant can create. |
| AUD-ASC-2 | BROKEN / MISSING | **High** | An associate (Property Advisor, scope `self_downline`) **cannot create their own downline**, even if given `add`: SQL rejects any scope other than `all`. Only path today is the Sponsor-Code join link (pending → approval). Test `tests/db/associate-hierarchy.test.ts:152-165` locks this in. | hierarchy.sql:297 | **DECISION (OI-8 / Q-W4-08):** new forward migration replacing `rpc_create_associate` to accept `self_downline` when `p_sponsor_id` is null (forced to `app.current_associate_id()`) or `app.associate_in_downline(p_sponsor_id)`; caller's own associate must be approved + active + onboarding-active. Grant `associates.add` (self_downline) to Property Advisor only after confirmation. Update the test. |
| AUD-ASC-3 | PARTIAL | Low | UI `canAdd` ignores scope; a `self_downline` role given `add` sees the button then gets 403. | `src/app/(app)/associates/page.tsx:33` | `canAdd = can(..,'associates','add') && scopeOf(..)==='all'` (or match AUD-ASC-2 once decided). |
| AUD-ASC-4 | MISSING | **High** | Add Associate creates **no login**. `associateCreateSchema` (`src/lib/schemas.ts:754-768`) and `rpc_create_associate` have no login fields. Login must be created separately in Settings › Users (`POST /api/v1/users`, `src/server/auth/admin-users-service.ts:38-80`), then linked on Associate detail. | — | Add optional "Create login" block in `associate-form.tsx` + schema; in `src/server/services/associates.ts` after create, reuse `createUser` (advisor-panel role) and link. Return `{ userId, temporaryPassword }` once. |
| AUD-ASC-5 | PARTIAL | Medium | Linking a login to an associate is **Super Admin only**: `PUT /associates/{id}/login-user` is `superAdminOnly` (`src/app/api/v1/associates/[id]/login-user/route.ts:9-13`); guard enforces it (hierarchy.sql:236-249); UI only when `session.role.isSystem` (`associates/[id]/page.tsx:49`). | — | **DECISION:** keep Super-Admin-only, or add a special action (e.g. `associates.link_login`) checked in the guard. |
| AUD-ASC-6 | PARTIAL | Medium | Temporary password is shown once in Settings › Users (`users-view.tsx:346-367`) — good — but there is **no Copy button and no login URL**, and no "share credentials" UI for associates. `must_change_password` defaults true (`20261002100200_users.sql:14`) and first-login forced change **WORKS** (`login-service.ts:66-67`, `page-guard.ts:23`). No email/OTP by design (OI-13). | — | In the existing secret dialog: Copy User ID, Copy password, Copy login link (`NEXT_PUBLIC_APP_URL` + `/login`), and "Share" (WhatsApp / copy, reuse `components/features/shared/share-link.tsx`). Never log the password. |
| AUD-ASC-7 | BROKEN | **High** | **Default sponsor code not pre-filled.** (a) Form hard-codes `sponsorId: ""` and the first option is "No sponsor (top level)". (b) Page loads only `listSponsorOptions`, never the creator's own associate (`mySponsorCard`, associates.ts:459-484). (c) Staff logins can never be linked to an associate (guard links advisor-panel only, hierarchy.sql:236-239), so staff have no "own" sponsor. (d) An advisor creator is offered as sponsor only if rank level ≥ `associates.sponsor_code_min_rank_level` (placeholder 2). (e) Sponsor chosen by name; Sponsor Code is never shown; hint text hard-codes "SPA" (:397) though level comes from settings. | associate-form.tsx:81 (verified), 392-408; associates/page.tsx:45-56 | In `associates/page.tsx` when adding, load the creator's associate and pass `defaultSponsorId` → `AssociatesView` → `AssociateFormDialog`; init `sponsorId: defaultSponsorId ?? ""` only if present in `sponsors`. Support `?sponsor=<id>` (e.g. "Add downline" button on an associate's detail page) for staff. Show Sponsor Code beside name. Replace hard-coded "SPA" with the rank name from settings. |
| AUD-ASC-8 | MISSING | Medium | **No plot-level assignment to associates** (no plot→associate column, hold, RPC or UI). Only seller attribution on reservations/bookings. | plots module | **DECISION / BLOCKED – CLIENT DECISION:** if "assign plot" means allocating inventory to an associate without a customer, it is a new business rule; register it in `IMPLEMENTATION_PLAN.md` §9 before any schema work. |
| AUD-ASC-9 | WORKS (Super Admin / Sales Admin) | — | Seller attribution: Associate detail "New booking" → `/bookings/new?associate=<id>` (`associate-detail.tsx:131-139`, `new-booking-flow.tsx:97,119`) → `POST /api/v1/bookings/reserve` → `rpc_reserve_plot` (`20270207100000_sales_attribution.sql:121-180`). Change seller via `booking-seller.tsx` → `PUT /bookings/{id}/associate` (`20270214100000_commission_engine.sql:359-389`), refused once commission exists. | — | — |
| AUD-ASC-10 | PARTIAL | **High** | Why "admin cannot assign": Management / Accounts have bookings **view only** (DB refuses, no UI). Seller dropdown `listSellerOptions` (associates.ts:498-516) reads under caller RLS, so a role without `associates.view` (Accounts, a custom Admin) gets an **empty list**. The optional booking section in Add Associate is gated by `canBook` (associates/page.tsx:35-41: associates.add + bookings.add all + customers view+add all) → only Super Admin by default. Hidden Bookings nav (`nav.ts:164`) also hides `/bookings/new`. | — | Config: grant the admin role `bookings` add+edit (all) and `associates` view (all). Code: none required for booking-level attribution. Add an e2e/db test per role. |

---

## 5. Sponsor-link self-registration (OI-12, owner-approved 2026-11-21)

Flow as BUILT (`docs/WEEK_4_SALES_TEAM.md:57-70`): sponsor shares `/join?code=SP-…` → applicant fills details **and chooses own User ID + password** → restricted "Associate Applicant" login, associate `pending` → sponsor / upline / staff (with associates edit all) approves → applicant logs in, completes own profile + documents → **submitting the profile activates the account automatically** (role → Property Advisor).

Owner's request on 2026-11-24 differs in two places: (1) Admin / Super Admin fills the remaining details and activates; (2) user logs in with a User ID + password **assigned** to them. **Both contradict the 2026-11-21 design → DECISION** (AUD-JOIN-8).

Latest SQL for all join functions: `20270509100000_associate_onboarding.sql` (`rpc_check_sponsor_code`, `issue_sponsor_code` from `20270131100000_associate_hierarchy.sql`). Tests run: `tests/unit/sales-team.test.ts` 15/15 pass; `tests/db/associate-onboarding.test.ts` 21/21 pass (PGlite).

| ID | Step | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|---|
| — | Link | WORKS | — | Param is `?code=`. Copy Code + Share Link (WhatsApp / email / copy / share sheet) on Sponsor Code & Join page. | `sponsor-card.tsx:32,57-70`; `team/sponsor/page.tsx:80-86`; nav `nav.ts:273-280` | — |
| AUD-JOIN-1 | Link | PARTIAL | Medium | Link origin prefers `window.location.origin` over `NEXT_PUBLIC_APP_URL`; a staff user on a preview/other host shares that host. | `sponsor-card.tsx:32` (verified), `associates-view.tsx:66` | Prefer `NEXT_PUBLIC_APP_URL` when set. |
| AUD-JOIN-2 | Link | BROKEN | Medium | "Open the Join Form" button links to `/join` **without** `?code=` → sponsor code not auto-applied from that button. | `sponsor-card.tsx:85` (verified) | `href={sponsorCode ? \`/join?code=${sponsorCode}\` : "/join"}` |
| AUD-JOIN-3 | Link | Info | — | Only rank level ≥ `associates.sponsor_code_min_rank_level` (PLACEHOLDER 2) gets a Sponsor Code. A newly activated associate (level 1) cannot refer anyone until promoted. | `app.issue_sponsor_code`; sponsor-card.tsx:80-82 | Config / client decision; mention in UAT script. |
| — | Open link | WORKS | — | Public paths `/join`, `/api/v1/associates/join`, `/api/v1/sponsor/[code]` (`src/proxy.ts:33-40`). Code pre-filled, upper-cased, verified on load, locked read-only when valid; invalid → message + Continue disabled. Check API: same-origin, DB throttle 30/min/IP, zod, `rpc_check_sponsor_code` (approved + active + rank). Sponsor name deliberately not shown (Q-W4-16). | `src/app/join/page.tsx:10-17`; `join-form.tsx:29-33,70-84,205-209`; `api/v1/sponsor/[code]/route.ts:9-24` | — |
| AUD-JOIN-4 | Open link | BROKEN | Low | A 429/503 from the code check is swallowed into "idle": no message, Continue stays disabled. | `join-form.tsx:65-66,77` | Set an error from `ApiError.message` in the catch. |
| — | Submit | WORKS | — | `publicRoute` same-origin + strict zod (`associateJoinSchema`, `schemas.ts:793-812`) + throttle (10/10 min/IP + global, fail-closed) → `associates-public.ts:42-83` (password policy, Auth account, `rpc_join_associate_v2`, rollback of Auth account on failure). Creates restricted user (`must_change_password=false`), pending associate, profile, audit, notifies sponsor + uplines. | migration :231-300, :285-286 (verified) | No CAPTCHA (hardening item). |
| AUD-JOIN-5 | Approve | PARTIAL | **High** | **Non-Super-Admin staff cannot approve.** `app.can_decide_join` (:207-216) = associates **edit** scope all, or sponsor / upline. Seeded Sales Admin / Management have associates **view** only → they see requests but get no buttons; DB refuses (test `associate-onboarding.test.ts:236`). | — | **DECISION:** grant associates edit/all to the admin role (config, also grants general edit) **or** new special action `associates.decide_join` checked in `app.can_decide_join` (forward migration). |
| AUD-JOIN-6 | Approve | MISSING | Medium | Staff are **not notified** of join requests: `app.join_request_recipients` (:219-224) = sponsor + uplines only. If the sponsor has no linked login, nobody is told. | — | Forward migration: also include active users who are `is_system` or hold associates edit/all (pattern of `app.notification_approvers`, notifications migration :77-82). |
| AUD-JOIN-7 | Approve | BROKEN | Low | Approve dialog says "A login is not created: link one afterwards" — wrong for self-registered applicants (they already have a login; linking another during `profile_pending` fails the `associates_onboarding_consistency` check, :54). | `associate-detail.tsx:419-421` | Pass `selfRegistered` through and change the text. |
| AUD-JOIN-8 | Complete + activate | MISSING (vs. owner's 2026-11-24 ask) | **High** | **Admin completes profile then activates: not built.** `rpc_complete_onboarding` (:388-478) is service-role only, keyed to the applicant's own session; staff have no "complete on behalf" / "activate" action. Activation is automatic on applicant submit. Applicant chose own password, so no temp password / forced change. | `associate-onboarding.ts:133-175`; `application-panel.tsx:226` | **DECISION (contradicts OI-12 design of 2026-11-21):** if confirmed, add staff variant of the RPC + route under existing `src/app/api/v1/associates/[id]/…` and an "Activate" step on Associate detail; optionally issue a staff-set temporary password with `must_change_password=true`. Record in `docs/WEEK_4_SALES_TEAM.md` and `CLIENT_DECISIONS_REQUIRED.md`. |
| AUD-JOIN-9 | After reject | BROKEN | Medium | Rejected applicant's login stays **active** forever, always redirected to `/application`; cannot re-apply (`applicant_user_id` unique, guard :80-82); needs a new User ID. | layout.tsx:82; `associate-onboarding.ts:50-59` | **DECISION:** deactivate the applicant user on reject (in `rpc_decide_join`, forward migration) or add a re-apply path. |
| AUD-JOIN-10 | Profile pending | MISSING | Medium | If the applicant never completes the profile, staff cannot remind, complete or cancel; associate keeps a code and a tree slot. | associates.ts:503-505 | Tie to AUD-JOIN-8 decision; at minimum show "Profile pending" (AUD-TREE-4) and list them for staff. |
| — | Login after activation | WORKS | — | Role switched to Property Advisor, `associates.user_id` linked, status active, audit + notify; lands on `/dashboard`; appears in sponsor's tree from approval. | `login-service.ts:67`; `(app)/layout.tsx:82-83` | — |

Not covered by tests: public rate limiter on join / code-check routes; proxy public-path list. `tests/e2e/onboarding.spec.ts` is mocked (not real-stack). No actual-account UAT; not pushed to hosted DEV.

---

## 6. Payment Collect

Trace: `src/app/(app)/payments/collect/page.tsx` → `PaymentCollectView` (`src/components/features/payments/payment-collect-view.tsx`) → `listCollections` (`src/server/services/payment-collect.ts`) → view `booking_collect_list` + rpc `collect_summary` (`20270530120000_payment_collect_list.sql`) → `booking_outstanding` (`20270411100000_booking_outstanding.sql`). Detail: `GET /api/v1/payments/collect/[bookingId]`. Record: `/payments/new` → `RecordPaymentForm` → `POST /api/v1/payments` → `recordPayment` (`src/server/services/payments.ts:326`) → `rpc_record_payment` → `app.post_payment` (latest `20261122100000_gateway_posting.sql:94,184`).

**Working well:** one transaction writes payment + ledger Credit + receipt (CD-5 placeholder number) + optional EMI allocation + audit + notification; real idempotency (advisory lock + unique (collected_by, key)); payments append-only; only `booked` bookings accepted (cancelled / released / reserved rejected); outstanding derived live net of reversals + penalties; instalment over-allocation rolled back; Indian rupee formatting; loading / error states. Accounts and Super Admin can record; Sales Admin / Management view only; Property Advisor blocked. Unit tests `payments`, `receipts`, `finance-form-rules` pass; typecheck clean. Uncommitted diff removes Export buttons from collect/payments/outstanding/ledger (intentional; e2e updated; export API routes remain URL-only).

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-PAY-1 | PARTIAL | **High** | **EMI allocation never defaulted.** Form defaults to "Not an instalment payment"; Collect's Record link never passes `instalment=`. For an EMI booking a Collect payment lowers `outstanding` but `overdue_amount` / `next_due_date` / `is_overdue` come from **allocations** → row stays "Overdue", EMI colour stays red/orange, and (once late penalty + `pg_cron` are on) a penalty is charged on a paid instalment. | `record-payment-form.tsx:201` (verified); `booking_outstanding.sql:40-55` | In `record-payment-form.tsx` / `use-open-instalments.ts`, for an EMI booking preselect the earliest open instalment (user can still change it — explicit allocation, CD-6 respected); Collect Record link passes `&instalment=<earliest open>`. |
| AUD-PAY-2 | BROKEN | **High** | **Reference field rejects cheque numbers.** `txnRef` uses the UTR rule (12-22 alphanumerics, ≥8 digits) for **every** mode incl. Cash / Cheque; a 6-digit cheque no. can never be saved. UPI/NEFT can be saved without any UTR. | `schemas.ts:404-405`, `validators.ts:248-251` (verified); modes `supabase/seeds/comprehensive_seed.sql:343-344` | Generic reference (1-100, `[A-Za-z0-9/-]`); UTR rule only for bank/UPI modes via a mode-code list in `settings` (PLACEHOLDER, CD-4). Use existing `isValidBankRef` for cheque. |
| AUD-PAY-3 | MISSING | Medium | **Open gateway orders don't block manual payment.** `post_payment` ignores `pg_transactions` in created / pending / needs_review → customer pays via Pay Now link while Accounts records cash = double collection. (Standing rule requires this block only for Cancel & Release, so a gap, not a regression.) | `gateway_posting.sql:94-…` | **DECISION (block vs warn):** forward migration raising conflict or returning a warning; at minimum surface open orders in the form. |
| AUD-PAY-4 | BROKEN at scale | Medium | `/payments/new?booking=X` only preselects if X is in the 200 newest booked bookings (`BOOKED_OPTION_LIMIT`); otherwise silently resets and the select has no search. | `services/payments.ts:286-311`; `record-payment-form.tsx:46-48` | `bookedBookingOptions(db, includeId?)` fetches the single booking (RLS-scoped) if missing; pass `sp.booking` from `payments/new/page.tsx`. Add search to the select. |
| AUD-PAY-5 | PARTIAL | Medium | SQL has no payment-date bounds; `rpc_record_payment` granted to `authenticated`, so a direct PostgREST call can post future dates / dates before booking / non-UTR refs (zod bypassed). | `gateway_posting.sql:210`; `schemas.ts:407` | Forward migration: `p_payment_date <= app.today_ist()`; lower bound ≥ booking date (**DECISION**). |
| AUD-PAY-6 | MISSING | Medium | No duplicate detection for same UTR / cheque (no index on `txn_ref`). | — | **DECISION (block vs warn):** check (mode, upper(txn_ref)) among non-reversed payments in `post_payment`. |
| AUD-PAY-7 | PARTIAL | Medium | Advisor calling `GET /api/v1/payments/collect` sees bookings they *created* but didn't *sell* with `total_paid=0` ("Not paid") — outstanding uses bookings RLS, payments use finance scope (sold-by). | `20270325100000_finance_own_scope.sql:15` | Forward migration: filter `booking_outstanding` base with `app.booking_in_finance_scope('accounts', …)`. |
| AUD-PAY-8 | MISSING (CD-10) | Medium | No over-payment check (CD-10 open) and the UI hides excess: form never shows remaining balance; Collect clamps `Math.max(outstanding,0)` and labels "Fully paid". | `payment-collect-view.tsx:319,462`; `record-payment-form.tsx:27` | Keep the block for CD-10. Show remaining balance in the form with a non-blocking "exceeds remaining" warning; show negative outstanding as "Excess ₹X". |
| AUD-PAY-9 | BROKEN | Low | Detail dialog caches `collect-detail:<booking>` 30 s and prefers cached summary over fresh row → stale Collected / Remaining after recording. | `payment-collect-view.tsx:400-412`; `record-payment-form.tsx:123` | `invalidateCached(\`collect-detail:${id}\`)` on success; prefer `row` for summary. |
| AUD-PAY-10 | PARTIAL | Low | Payment notification link `'/payments/'||id` is admin-panel → customer clicking it is refused. | `20270425100000_notifications.sql:86-98` | Link `/my/payments` for customer recipients (forward migration). |
| AUD-PAY-11 | PARTIAL | Low | UI `canRecord` ignores scope (SQL requires `all`). | `payments/collect/page.tsx:42`; `payments/new/page.tsx:66` | `&& scope==='all'`. |
| AUD-PAY-12 | PARTIAL | Low | Share Pay-Now link enabled although gateway is disabled / FAKE mode (and Pay Now is deferred to Week 5). | `payment-collect-view.tsx` | Pass `gatewayEnabled` from settings; set `disabledReason` when off. |
| AUD-PAY-13 | Cosmetic | Low | 5 KPI cards in `xl:grid-cols-3` → 2 orphans. | `payment-collect-view.tsx` | `xl:grid-cols-5`. |
| AUD-PAY-14 | Stale | Low | Stale comments: `src/lib/payments.ts:1-5`, `record-payment-form.tsx:27`. | — | Update. |
| AUD-PAY-15 | Test debt | Medium | 8 of 126 tests fail in `finance-phase1/2/closure` — stale tests, not runtime bugs: 2 mocks lack `db.rpc` (`paymentsFilteredTotal`, `outstandingTotals` moved to RPCs); 6 still assert pre-Phase-2 expense / EMI-filter scope. No unit test for `listCollections` / `collect_summary`. | `tests/unit/finance-phase1.test.ts`, `finance-phase2.test.ts`, `finance-closure.test.ts` | Fix mocks; update assertions to Phase 2-3 scope; add `listCollections` test with rpc-capable mock. |

"Wallet" on this page = only the lucide icon on the Collected KPI card (see AUD-NAV-1).

---

## 7. Login speed

Login: `src/app/api/v1/auth/login/route.ts:15-30` → `src/server/auth/login-service.ts:25-58`. No artificial delays / sleeps exist.

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-AUTH-1 | PARTIAL | **High** | **Every request makes 2 Supabase Auth HTTP calls:** proxy `supabase.auth.getUser()` on every non-static request (incl. prefetches and `/api/v1`), then `loadSession` calls `getUser()` again. | `src/proxy.ts:83`; `src/server/auth/session.ts:37` | Proxy → `getClaims()` (still refreshes). Optionally `loadSession` too (it re-reads `users` row each request; add revocation stamp, AUD-SES-5). **Note:** `getClaims` verifies locally only with asymmetric JWT keys; local config has none (HS256 → falls back to `getUser`). Switch hosted project to asymmetric signing keys (infra; not verifiable from code). |
| AUD-AUTH-2 | PARTIAL | Medium | `loadSession` does 3 sequential DB round trips (users → roles → permissions + action grants); `getSecuritySettings()` waits on `getUser` needlessly. | `session.ts:40-69` | One PostgREST select with embedded `roles(role_permissions, role_action_grants)` (check RLS on embedded tables); run settings in `Promise.all`. |
| AUD-AUTH-3 | BROKEN | Medium | **Page after login is rendered twice:** `router.replace(...)` then `router.refresh()` → second full server render (proxy + session + dashboard queries). Same in change-password form. | `login-form.tsx:23-24` (verified); `change-password-form.tsx:24-25` | Remove `router.refresh()` (dashboard is `force-dynamic`) or use `window.location.assign`. |
| AUD-AUTH-4 | PARTIAL | Medium | Login is 4 sequential network calls: precheck RPC → `auth.admin.getUserById` (only to fetch the random internal email) → `signInWithPassword` → `rpc_auth_record_success`. | `login-service.ts:48`; `supabase-adapters.ts:87-91` | Forward migration: `rpc_auth_login_precheck` also returns `auth.users.email`; drop the `getEmail` call. Same later for `password-service.ts:27`. |
| AUD-AUTH-5 | PARTIAL | Low | 2 service-role clients built per login. | `server/db/admin-client.ts:11`; `supabase-adapters.ts:61,112` | Module-level singleton (stateless: `persistSession:false`). |
| AUD-AUTH-6 | PARTIAL | Low | Layout awaits `hasOpenApplication` then `unreadCount` sequentially for advisor users. | `src/app/(app)/layout.tsx:82-93` | `Promise.all`. |
| AUD-AUTH-7 | Info | Low | Unknown-User-ID path: dummy sign-in + audit could be parallel; keep as-is (deliberate failure-path shape). | `login-service.ts:29-32` | None. |

---

## 8. 1-month session ("log in once, stay logged in ~30 days unless password changes / deactivated")

SRS: FR-AUT-005 (confirmed) "Session ends after a configurable inactivity period"; Auth table row (**Proposed**, not confirmed) "auto-logout after 30 minutes of inactivity (configurable)"; SEC-10; `docs/CLIENT_DECISIONS_REQUIRED.md:13` lists the 30 min as awaiting confirmation. → A 30-day value does not break a confirmed rule, as long as an inactivity limit stays configurable. **Record as PLACEHOLDER + client decision.**

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-SES-1 | BROKEN (vs ask) | **Critical** | Idle timeout `security.session_timeout_minutes` = **30**; enforced in proxy (`decideActivity` → `expireSession`), `loadSession`, and client `idle-guard.tsx`. | `supabase/seed.sql:158` (verified); `proxy.ts:87-121`; `session.ts:40-45`; `components/layout/idle-guard.tsx`; layout.tsx:97 | Forward migration: set value to 43200 (PLACEHOLDER). |
| AUD-SES-2 | BROKEN (vs ask) | **Critical** | **Hard cap 480 min (8 h)** — 30 days cannot even be configured. | `20261002110100_auth_functions.sql:323-324`; `src/lib/schemas.ts:222` (both verified); `src/lib/form-rules.ts:79` | Forward migration replacing `rpc_update_security_settings` with a wider range (e.g. 5-43200); update zod + form rules + `SECURITY_KEYS` / `parseSecuritySettings` in `server/settings/security.ts`. |
| AUD-SES-3 | BROKEN | **Critical** | **Activity cookie has no `maxAge`** → browser-session cookie; closing the browser logs the user out (missing cookie = expired, fail-closed) though Supabase cookies (400-day default) survive. | `src/server/auth/activity.ts:47-53` (verified) | Add signed login time `l` to the payload; `maxAge` = `security.session_max_age_days` (new setting, PLACEHOLDER 30); keep `l` when sliding (`proxy.ts:115-120`); reject when `now - l > maxAge`; cookie without `l` = expired (one re-login after deploy). |
| AUD-SES-4 | PARTIAL | Medium | `/login` is a public path, so the proxy doesn't refresh there; `peekSession()` → `getUser()` may rotate the refresh token in a Server Component where cookie writes are dropped → reuse-detection can revoke the session. Much more likely with month-long sessions (access token expires hourly). | `proxy.ts:33-34`; `page-guard.ts` `peekSession`; `user-client.ts` `setAll` | Non-refreshing check in `peekSession` (`getClaims`/`getSession` without persist), or let `/login` pass the proxy refresh step. |
| AUD-SES-5 | PARTIAL | **High** | Revocation: own password change → `signOut({scope:"others"})` **OK**. **Admin reset** → only sets `must_change_password`, sessions not revoked. **Deactivation** → ban + status check blocks requests, but refresh tokens remain, so **reactivation revives old device sessions**. | `password-service.ts:41`; `admin-users-service.ts:106,120`; `auth_functions.sql:215,268` | Forward migration: `delete from auth.sessions where user_id = …` in `rpc_auth_mark_password_reset` and `rpc_set_user_status` (inactive); add `users.sessions_valid_after timestamptz`, stamped on own change / reset / deactivation, compared to cookie `l` in `loadSession`. |
| AUD-SES-6 | PARTIAL | Medium | `signOut()` defaults to `scope:'global'` for logout **and** inactivity expiry → an idle laptop tab logs the phone out too. | `session-end.ts:15,31`; `supabase-adapters.ts:47-48` | `scope:"local"` for expiry. Logout global vs local = **DECISION**. |
| AUD-SES-7 | Info | Medium | `supabase/config.toml`: `jwt_expiry=3600`, refresh rotation on, reuse interval 10, `[auth.sessions]` commented out (refresh tokens never expire). Hosted settings must match — **cannot be verified from code**. Session timebox is a paid-plan feature. | `supabase/config.toml` | Optionally set `[auth.sessions] timebox` ≈ 30 days locally + hosted as a second wall; app setting stays authoritative. Keep `jwt_expiry=3600`. |

Recommended design: settings-only values (PLACEHOLDER) → activity cookie with login time + maxAge → revocation stamp + `auth.sessions` delete on reset / deactivate → `getClaims` in proxy → `/login` refresh fix → `scope:"local"` on expiry. Keeps generic login failure, settings-based lockout, server re-validation on every request.

---

## 9. Build / test health

| ID | Status | Sev | Finding | Fix |
|---|---|---|---|---|
| AUD-BLD-1 | WORKS | — | `npm run typecheck` exits 0 on the current working tree. | — |
| AUD-BLD-2 | BROKEN | Low | `npm run lint` exits 1: 259 errors / 2801 warnings, **all errors are in generated Playwright report files** under `test-evidence/uat/html-report/trace/**` (minified JS). Application source has 0 lint errors (a few unused-var warnings in `tests/e2e/admin/*.spec.ts`, `tests/unit/finance-phase2.test.ts`). | Add `"test-evidence/**"` to `globalIgnores` in `eslint.config.mjs`. |
| AUD-BLD-3 | BROKEN | Medium | 8 stale unit tests (AUD-PAY-15). | See AUD-PAY-15. |

---

## 10. Associate application forms — field by field (round 2)

Latest SQL: `rpc_create_associate` / `rpc_update_associate` → `20270131100000_associate_hierarchy.sql`; `rpc_decide_join`, `rpc_join_associate_v2`, `rpc_complete_onboarding`, `rpc_save_onboarding_document`, `associates_select` → `20270509100000_associate_onboarding.sql`; `rpc_set_associate_identity` → `20270503100000_identity_fields.sql`; `rpc_deactivate_associate`, `rpc_set_associate_login` → `20270124100000_associates_foundation.sql`. Tests run: `tests/unit/associates.test.ts` + `validators.test.ts` 133/133 pass; `tests/db/associate-onboarding.test.ts` 21/21 pass.

**What holds everywhere (WORKS):** every identity/contact field uses `ValidatedField` (`src/components/ui/validated-input.tsx:7-41`) with the same validators as zod (`src/lib/validators.ts` ↔ `src/lib/schemas.ts:44-112`): mobile `type=tel` numeric 10 digits; email `type=email`; Aadhaar numeric + Verhoeff; PAN / GSTIN / IFSC upper-case with max 10/15/11; PIN numeric 6; bank account numeric ≤20. Mobile 16px inputs (`globals.css:161-172`). SQL checks are never stricter than zod. Audit on every associate / profile / nominee / document write.

**Who can do what by default (seed.sql:72-104):** Add / Edit / Deactivate associate = Super Admin only. Approve / reject join = Super Admin + sponsor / any active onboarded upline (`app.can_decide_join`); Management / Sales Admin see requests but get no buttons (no dead buttons). Link login = Super Admin only. Process promotion = `career.edit` scope all = Super Admin only.

### 10.1 Forms

| Form | Field | Input | Client / zod / SQL | Status |
|---|---|---|---|---|
| Add/Edit Associate (`associate-form.tsx`, zod `schemas.ts:754-782`) | Full name | text, max 120, autocomplete `name` | 2-120 / `nameField` / 1-120 | WORKS (Low: `autocomplete=name` can fill the staff user's own name → use `off`) |
| | Rank (Add only) | select, required, no default | `z.uuid` / active rank | WORKS; options `listRankOptions` never empty; rank not editable after save (by design) |
| | Profession | select (`PROFESSIONS`) | enum / CHECK | WORKS |
| | Joining date | `type=date`, min 1900, max today | `pastOrTodayDate` (no lower bound) / not null | PARTIAL Low (AUD-FRM-8) |
| | GSTIN | text, max 15 | checksum / `optGstin` / ≤20 | PARTIAL Low (AUD-FRM-9) |
| | Sponsor (Add only) | select, default "No sponsor" | uuid / guard | PARTIAL (AUD-ASC-7, AUD-FRM-5) |
| | Mobile / Email / Aadhaar / PAN | as above | as above; mobile unique | WORKS (Low: duplicate mobile 409 shown only in top alert, not on the field) |
| Join form (`join-form.tsx`, zod `schemas.ts:793-812`) | Sponsor code | text, max 11, locked when valid | format + server check | WORKS (AUD-JOIN-4 silent 429) |
| | Name / Mobile / Email / DOB (18+) | as above | consistent | WORKS |
| | City / State | free text max 80 | `optPlace` | WORKS (no state dropdown — free text everywhere) |
| | User ID | text max 32, lower-case | `^[a-z0-9._-]{4,32}$` / unique | WORKS |
| | Password / Confirm | password max 128 | **client hard-codes ≥8** / zod min 1 / server uses Settings policy | PARTIAL Med (AUD-FRM-3) |
| Complete Profile (`application-panel.tsx`, zod `schemas.ts:814-836`) | Address | text max 300, no `required` marker | 1-300 / required CHECK | WORKS (Low: no inline message) |
| | City / State / PIN / DOB / PAN / Aadhaar / Profession | as above | consistent | WORKS (Low: PIN autocomplete should be `postal-code`) |
| | Bank holder / account / IFSC / bank name | as above | consistent | WORKS |
| | Nominee name / mobile | as above | consistent | WORKS |
| | Nominee relationship | **free text** max 60 | no master | WORKS (no relationship master exists; customers also free text) |
| | Fee mode | select from setting `associates.joining_fee_modes`, first preselected | free text / 1-40, **not checked against list** | PARTIAL Low (AUD-FRM-10) |
| | Fee reference / paid on | bankRef 6-30 / date ≤ today | consistent | WORKS |
| | Documents | `accept=pdf/jpeg/png`; type from master `associate_document_type` | server: 5 MB, magic bytes, private `kyc-documents` bucket | WORKS (Low: no client-side size check before upload) |

### 10.2 Findings

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-FRM-1 | BROKEN | **High** | **"Assign a booking" pop-up disappears right after approval.** `decide()` opens the dialog then immediately `router.refresh()`; on `/team` and `/team/sponsor` `booking` is only computed while `pending.decidable.length > 0`, so after approving the last request the refreshed props give `booking=null` and `{booking && <AssignBookingDialog/>}` unmounts. On the profile page `AssociateDetailWithBooking` renders only while the associate is pending → lost every time. E2E uses static dev-preview props, so it cannot catch this. | `pending-requests.tsx:63-66,166` (verified); `team/page.tsx:24-26` (verified); `team/sponsor/page.tsx:24-26`; `associates/[id]/page.tsx:79-89`; `associate-detail.tsx:104` | Skip `router.refresh()` in `decide()` when `approve && booking` (dialog `onClose` already refreshes); compute `booking` from `canAssignBookingAfterApproval(access)` regardless of pending count. Add a real-stack e2e. |
| AUD-FRM-2 | BROKEN | Medium | Link-login list (`listLinkableUsers`) offers **"Associate Applicant" logins**; guard allows it → applicant later fails `rpc_complete_onboarding` on unique `user_id` and is stuck. Link button also shows while profile is pending → violates `associates_onboarding_consistency`. | `associates.ts:212-238`; `hierarchy.sql:229-245`; `associate-detail.tsx:319-375` | Exclude applicant users; hide Link while `profile_pending`; same refusal in `rpc_set_associate_login` (forward migration). |
| AUD-FRM-3 | PARTIAL | Medium | Join form password min length **hard-coded 8** (CLAUDE.md forbids literals); differs from Settings policy; "letters and numbers" hint not checked client-side. | `join-form.tsx:93` (verified) | Pass `passwordMinLength` from `getSecuritySettings()` via `/join/page.tsx`; mirror `validateNewPassword` on the client. |
| AUD-FRM-4 | MISSING | Medium | Staff **cannot open uploaded associate KYC documents** (only file names listed; no signed-link route for associate docs — customers have one). | `onboarding-card.tsx:47-50` | Reuse the customer KYC 60 s signed-link pattern for associate documents (permission-gated). |
| AUD-FRM-5 | PARTIAL | Medium | Sponsor dropdown (`listSponsorOptions`) capped at 500 silently, no search; reads `associates.sponsor_code_min_rank_level` under caller RLS — non-Super-Admin can't read settings → falls back to 2 and may offer sponsors the guard refuses. | `associates.ts:385-410` | Security-definer helper (or filter `sponsor_code is not null`); server search; truncation note. |
| AUD-FRM-6 | MISSING | Medium | **Bank / address / nominee cannot be edited after activation** (by staff or associate); only write path is `rpc_complete_onboarding`. Admin-created associates have no path to bank details at all → payouts blocked by a typo. | — | **DECISION:** who may edit; then an edit RPC + form on Associate detail (reuse Complete Profile fields). |
| AUD-FRM-7 | PARTIAL | Medium | Add / Edit / Deactivate / Promote buttons shown on `can(module, action)` only; every RPC also needs scope `all` → custom role with own/self_downline scope sees buttons then 403 (default seed unaffected). | `associates/page.tsx:32`; `[id]/page.tsx:73-74`; `career-view.tsx:36-53` | Also check `scopeOf(access,"associates")==="all"` (as `canBook` does). |
| AUD-FRM-8 | PARTIAL | Low | Joining date: server accepts any year (no `MIN_YEAR`). | `schemas.ts` `pastOrTodayDate` | Add min-year refine. |
| AUD-FRM-9 | PARTIAL | Low | Legacy free-text GST stored earlier fails the client checksum on Edit → Save disabled; message only after blur. (unverified at runtime) | `associate-form.tsx` | Show error immediately on Edit open. |
| AUD-FRM-10 | PARTIAL | Low | Fee mode not checked against the settings list in SQL; empty list + fee > 0 makes the form unsubmittable. | `application-panel.tsx`; onboarding.sql | Validate against list; guard empty list. |
| AUD-FRM-11 | PARTIAL | Low | Add Associate saves profession / Aadhaar / PAN in a **second transaction** (`rpc_set_associate_identity`); if the user edits Aadhaar/PAN after a failure, a new idempotency key can create a duplicate associate (when no mobile entered). | `associates.ts:302-308`; `associate-form.tsx:193-203` | Pass identity fields into `rpc_create_associate` (one transaction). |
| AUD-FRM-12 | PARTIAL | Low | Approve dialog / pending alert say "no login until approved / link one afterwards" — wrong for self-registered. | `associate-detail.tsx:222-223,419-421` | Choose text by `selfRegistered`. (= AUD-JOIN-7) |
| AUD-FRM-13 | DECISION | Low | Assign-booking pop-up books with a just-approved (profile pending) applicant as seller (DB allows, test :473), but `listSellerOptions` hides non-`active` onboarding → same associate can't later be picked in New Booking / Change seller. | `associates.ts:503` | Align once decided. |
| AUD-FRM-14 | PARTIAL | Low | Deactivating an approved-but-not-completed applicant leaves them on `/application` with a form that always fails. | `rpc_complete_onboarding` :420 | Show "inactive" in `getMyApplication`, or block deactivation before activation. |
| AUD-FRM-15 | MISSING (by design) | — | No reactivate; no manual rank correction / demotion. | `hierarchy.sql:215,218-221` | **DECISION** (open items). |
| AUD-FRM-16 | MISSING | Low | Joining fee "verified" status unreachable (dormant while fee = 0 placeholder). Sponsor card copy-failure uses success tone; `joinUrl` reads `window` during render (possible hydration warning, unverified). | `sponsor-card.tsx:34` | Minor fixes. |

---

## 11. Commission engine — direct / leadership / gap (round 2)

Engine: `app.generate_commission`, `app.evaluate_incentive`, `app.flag_commission_on_cancel`, `rpc_update_rank_rules`, `rpc_update_commission_setting`, table `commissions` — all defined once in `20270214100000_commission_engine.sql`. Only generation path: `rpc_confirm_booking` (:330-343) + seller reassignment (:386). `20270601100000_commission_earners_and_totals.sql` (untracked) adds read functions only. Tests: `tests/unit/commission-module.test.ts` + `sales-team.test.ts` 27/27; `tests/db/sales-engine.test.ts` 31/31; `tests/db/sales-seed.test.ts` 7/7 (run with `--pool=forks --maxWorkers=1` on Windows; parallel run hit an OS read error).

**Confirmed rule values (client sheet, Table 7/8):** direct % PA 4 · SPA 6 · TM 7 · AGM 8 · BM 8.5 · RBM 8.75 · ZBM 9 (EBP/CBP NULL, OI-5); leadership % SPA 2 · TM 1 · AGM 1 · BM 0.5 · RBM/ZBM/EBP/CBP 0.25; ₹3,000 incentive at 100% target; 5% investor-sponsor; paid commission never reversed. **PLACEHOLDER:** base (CD-2), trigger (Q-W4-19), leadership model (Q-W4-20..24), flagged-line outcome (Q-W4-25), rounding (Q-W4-27), sale definition (CD-18), payouts (Q-W4-39..47), any total cap.

**Worked example (SQL as written):** PA sells → SPA sponsor → BM above. Rate 10,00,000, discount 50,000 → base 9,50,000.
| Earner | Rule | % | Amount |
|---|---|---|---|
| PA | direct | 4.00 | 38,000.00 |
| SPA | leadership | 2.00 | 19,000.00 |
| BM | leadership | 0.50 | 4,750.00 |
| **Total** | | 6.50 | 61,750.00 |
Gap model (not built): BM would earn 8.5 − 6 = 2.5% = 23,750 → total 80,750 (8.5%). Full PA→CBP chain today = 9.5%. On a complete chain both models pay the same (leadership % = direct-% step); they differ only when a rank is missing in the chain (test `sales-engine.test.ts:299` pins today's choice).

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-COM-1 | BROKEN | **High** | **Commission base ≠ booking total price.** Commission uses `round(greatest(rate − discount, 0), 2)` (rate treated as total price); finance uses `app.booking_total_price` = **area × rate − discount** (`finance.total_price_basis`). If rate is per unit area, every commission line ≈ ₹0 (matches ₹0 lines seen on hosted DEV, `docs/COMMISSION_MODULE_REVIEW.md:37`). | `commission_engine.sql:301` (verified); `booking_outstanding.sql:3-31` | Forward migration: `v_base := app.booking_total_price(b.plot_id, b.rate, b.discount)`. Must land **before real lines exist** (lines are immutable). CD-2 still to confirm. |
| AUD-COM-2 | BROKEN | **High** | **Review flag can never be cleared.** Cancel flags unpaid lines `review = true`; no RPC / service ever sets it back → flagged `generated` lines are excluded from payouts forever. | `commission_engine.sql:346-356` (only writer, verified); `20270221100000_payouts.sql:9` | Audited `rpc_commission_resolve_review(id, decision, note)` (Super Admin / Accounts). Decision options = **DECISION Q-W4-25**. |
| AUD-COM-3 | BROKEN | **High** | **Flagged lines can still be paid.** Trigger also flags lines already `in_payout`; `rpc_payout_paid` (and verify / approve / payable) never check `review`. | `payouts.sql:215-241` (verified) | Refuse stage changes while a payout holds a `review = true` line, or pull such lines out. |
| AUD-COM-4 | MISSING | — | **Gap / differential commission not implemented.** | — | **DECISION Q-W4-20** (send the client the worked example). If gap chosen: in `app.generate_commission` credit `upline.direct_pct − max direct % already paid`; needs EBP/CBP direct % (OI-5). |
| AUD-COM-5 | BROKEN | Medium | **Completed bookings drop out of sales counts**: `associate_sales`, incentive loop, career and sales count only `status = 'booked'`; `completed` (added in `20270418100000_booking_completion.sql:16`) removes the sale from targets / incentives / promotion. | `commission_engine.sql:216,274` (verified); `career_promotion.sql:109,132,136`; `sales_booking_groups.sql:18` | Use `status in ('booked','completed')` consistently (CD-18 to confirm). |
| AUD-COM-6 | PARTIAL | Medium | Dead settings `commission.base_rule` and `commission.trigger` are never read by the engine and not editable. | `commission_engine.sql:25-28,127` | Remove or make the engine read them. |
| AUD-COM-7 | MISSING | Medium | No total % cap / cross-rank check in the rules editor (each rank 0–100 independently). | `commission_engine.sql:99` | Non-blocking warning showing full-chain total and leadership ≠ direct-step; cap = **DECISION**. |
| AUD-COM-8 | PARTIAL | Low-Med | Statement totals mix all statuses incl. flagged lines; no Earned / Under review / In payout / Paid split. | `commission_totals` | Add review breakdown or exclude flagged. |
| AUD-COM-9 | PARTIAL | Low | `rpc_update_commission_setting` never clears `is_placeholder` → "Placeholder" badge can't be removed after client confirms. | — | Add a confirm action. |
| AUD-COM-10 | DECISION | Low | Zero base still inserts ₹0.00 lines (and locks the seller); inactive upline checks `status` only (not `approval_status`); seller inactive between reserve and confirm still earns. | `commission_engine.sql:309-324` | Client decisions. |
| AUD-COM-11 | DECISION | Medium | One Accounts user can generate, verify and pay (only approval needs a second person) (Q-W4-42). Cancelling one booking doesn't re-check incentive lines; CAN-003 deduction is a typed amount not linked to commission lines. | `seed.sql:114-116`; `20261213100000_cancellation_foundation.sql:114-116` | Client decisions; re-verify CAN-003 (CLAUDE.md asks for it). |
| AUD-COM-12 | WORKS | — | Idempotency (unique booking/associate/type + `on conflict do nothing`), immutability, rounding (numeric(14,2) half-up), rank snapshot at confirmation, payout stages with verifier ≠ approver, Commission Rules editor (Super Admin only, 3-layer validation, audited), statement per-type totals. | — | — |

---

## 12. Plots / Projects (round 2)

Uncommitted diffs in plots files are formatting only. Tests: unit `projects-plots`, `bookings`, `plot-emi`, `customer-plot-forms` 70/70; db `projects-plots`, `bookings`, `plot-emi` 78/79 (run with `--no-file-parallelism`; parallel run ran out of memory).

**Who can do what:** create/edit/delete project & plot, block/unblock, release expired reservation, complete (→ Sold), change seller = Super Admin + Sales Admin. Reserve / confirm = Super Admin, Sales Admin, linked Property Advisor. Cancel = Super Admin only. Management / Accounts / Investor view only; Customer blocked. Plot status only via `plot_status_transitions` + `app.plots_guard` (WORKS). Admin can create bookings with a selling associate (`bookings/new/page.tsx:61-64`, `new-booking-flow.tsx:119`) — WORKS for scope `all`.

**Forms (all consistent across client / zod / SQL unless listed):** Project name (2-120, unique name+location → 409 on field) · location. Plot no. (1-30, unique per project case-insensitive → 409 `DUPLICATE_PLOT`) · size (free text, no unit — open) · area (numeric(12,2) > 0) · rate (money ≥ 0, no unit — open) · facing (8 directions + Other, fixed list in code `plot-facing.ts:27`, not from masters; API accepts any text) · corner · premium (amount or %? open) · status (Available ⇄ Blocked only). Booking: plot tile grid (available only, `FOR UPDATE` lock, one active booking per plot) · customer radio · selling associate select · rate / discount · plan EMI/full. Layout tiles, status board and EMI-005 dot: WORKS (Table 25 tokens; CD-8 NULL shows empty ring).

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-PLT-1 | BROKEN | **High** | **Editing a booked / sold plot silently changes the booking's total price, outstanding and completion gate.** `booking_total_price` reads the plot's *current* area; `app.plots_guard` checks status + project only; `updatePlot` allows area / plot_no edits at any status; Edit button shown for every status. Plot no. can be renamed after receipts were issued. | `booking_outstanding.sql:19-35`; `projects_plots.sql:64-95` (verified: no area / plot_no lock); `plots.ts:122-153`; `plots-view.tsx:257`; `plot-detail.tsx:97` | Forward migration: lock `area`, `plot_no` (and maybe `rate`, `premium`) unless status is available/blocked — or snapshot area on the booking at confirm. Disable those fields in UI. DB test. Which fields lock = **DECISION**, register in §9. |
| AUD-PLT-2 | BROKEN | Medium | New Booking keeps the previous project's plot when the project is switched (`plotId`, `rate` survive; Next stays enabled; summary blank). | `new-booking-flow.tsx:76,82,101-105,201` | `key={project?.id}` in `bookings/new/page.tsx:76`, or reset on change. |
| AUD-PLT-3 | PARTIAL | Medium | Booking copy says nothing is calculated / "EMI schedules arrive in a later release"; total price is actually computed and never shown on Review; plot with no area confirms but outstanding unknown and completion blocked, no warning. | `new-booking-flow.tsx:48,321`; `booking-price-fields.tsx:44,57`; `booking_completion.sql:104` | Show computed total price (PLACEHOLDER basis) on Review; warn when area missing; update copy. |
| AUD-PLT-4 | PARTIAL | Medium | Advisor login not linked to an associate sees Reserve / New Booking, then 403 only at final submit. | `sales_attribution.sql:145` | Block early in `bookings/new/page.tsx` with an alert. |
| AUD-PLT-5 | PARTIAL | Medium | Expired reservations stay Reserved (pg_cron off; advisor lacks `bookings.edit` to release own). | `rpc_release_reservation` | **DECISION** (can reserver release?); "expired" marker on tiles. |
| AUD-PLT-6 | BROKEN | Medium | Plot search drops "/" → "B/7" searches "B7" and finds nothing (plot-no regex allows "/"). | `plots.ts:37` (verified) | Allow "/" and escape `%`/`_`. |
| AUD-PLT-7 | PARTIAL | Medium | Seller dropdown: `.limit(1000)`, no search, silent empty for a role without `associates.view` (`.catch(() => [])`), filter `onboarding_status='active'` disagrees with `rpc_reserve_plot` (approved + active). | `associates.ts:498-516`; `new-booking-flow.tsx:285`; `booking-seller.tsx:58` | Searchable combobox; warn on permission-empty; align filter. (Relates to AUD-ASC-10.) |
| AUD-PLT-8 | PARTIAL | Low | Area: no 2-decimal check server-side (silently rounded via API). | `schemas.ts:298` | Reuse decimal refine. |
| AUD-PLT-9 | PARTIAL | Low | Booking rate / discount: no client max → 422 only at confirm, after the plot is already reserved. | `booking-price-fields.tsx:8-11,37` | `sanitizeMoney` + `isValidMoneyInput`. |
| AUD-PLT-10 | BROKEN | Low | Project delete: any FK error reported as "has plots" (also expenses / investments); no deactivate / closed state. | `projects.ts:98` | Correct message; hide Delete on any reference; status column = **DECISION**. |
| AUD-PLT-11 | PARTIAL | Low | Customer picker in New Booking shows first 25 with no "25 of N" hint (search works). | `new-booking-flow.tsx:409` | Hint / load more. |
| AUD-PLT-12 | MISSING | Low | Plot detail has no link to current booking / customer; plot list has no Reserve action. | `plot-detail.tsx:116-137` | Add links. |
| AUD-PLT-13 | PARTIAL | Low | One invalid filter param drops all filters; no facing / area / price filters. Project list unpaged (cap 1000). | `plots/page.tsx:24-25`; `projects.ts:49` | Validate per param. |
| AUD-PLT-14 | Test debt | Low | `tests/db/projects-plots.test.ts:294` expects 7 transition rows; real count is 8 (completion row added in `20270418100000_booking_completion.sql:67`). | — | Update expectation to 8. |
| AUD-PLT-15 | MISSING | — | No bulk plot create / import; no "assign / hold plot for an associate" (only customer reservation, hold `bookings.reservation_hold_hours` = 48 PLACEHOLDER). | — | **DECISION** (= AUD-ASC-8); needs an approved plan. |

---

## 13. Ranks, BM portal, Rank & Promotion page (round 2)

### 13.1 "When I log in as a BM it shows the Property Advisor portal"

**Root cause (verified):** BM is a **rank** (`supabase/seed.sql:130` `(5,'BM','Business Manager')`), not a role. Every associate login has the **role** "Property Advisor" (panel `advisor`): `rpc_complete_onboarding` looks the role up by the literal name `'Property Advisor'` (`associate_onboarding.sql:445`, verified) whatever the rank; seed BM login `seed.advisor.mid` also has that role (`supabase/seeds/comprehensive_seed.sql:223,311`). The associate guard links only advisor-panel logins (`associates_foundation.sql:166-169`, `associate_hierarchy.sql:234-237`), so a BM cannot hold an admin-panel role and keep the associate link. The shell picks panel by `roles.panel`; nav by panel + module permission (`src/lib/nav.ts:432-445`); dashboard prints `"${role.name} · ${PANEL_TEXT[panel]} panel"` with `PANEL_TEXT.advisor = "Property Advisor"` (`dashboard/page.tsx:20-23,55`, verified) → a BM sees **"Property Advisor · Property Advisor panel"**. Rank 1 is also named "Property Advisor" (`seed.sql:126`) — the name clash makes it look like the system treated the BM as a PA. Rank appears nowhere in shell / dashboard (`dashboard.ts:178-222`, `sales-kpis.tsx`). This follows CLAUDE.md "ranks never grant permissions" — **by design, but confusing**.

What a BM already gets (data-scoped): My Team tree + downline associates (`self_downline`), Career with downline picker, approve joins under them. Not available (scope `own`): downline bookings / customers / collections / EMI / team reports.

| ID | Status | Sev | Finding | Fix |
|---|---|---|---|---|
| AUD-RNK-1 | PARTIAL | Medium | Rank not shown anywhere in shell / dashboard; panel text "Property Advisor". | Show "BM – Business Manager" in top bar + dashboard (rank join via own associate); `PANEL_TEXT.advisor` → "Associate" / "Sales Team"; add Rank KPI to `advisorDashboard`. No business-rule change. |
| AUD-RNK-2 | PARTIAL | Medium | Role name = rank-1 name ("Property Advisor"). | **DECISION (wording):** rename role (Settings › Roles) e.g. "Associate (Sales)". |
| AUD-RNK-3 | PARTIAL | Medium | `rpc_complete_onboarding` finds the activation role by literal name `'Property Advisor'` — hard-coded role name (CLAUDE.md smell); renaming the role would break activation. | Move to a setting `associates.activation_role_id` (forward migration). Must be done **before** AUD-RNK-2. |
| AUD-RNK-4 | MISSING | Medium | Leaders (BM etc.) have no team-level bookings / customers / collections view. | **DECISION:** separate role (e.g. "Associate Leader", `self_downline` on bookings / customers / accounts) assigned manually by Super Admin — never automatically from rank. Verify `self_downline` RLS exists for those modules first. |
| AUD-RNK-5 | DECISION | — | Per-rank automatic role mapping (rank picks a role) would break "ranks never grant permissions". | Only with explicit client + owner approval; mark BLOCKED / CLIENT DECISION in §9. |

### 13.2 Rank & Promotion page

**EXISTS and WORKS (PGlite-verified, `tests/db/sales-engine.test.ts` 31/31 incl. career block :594-710)** at `/career` (`src/app/(app)/career/page.tsx`, `src/components/features/sales-team/career-view.tsx`, `src/server/services/career.ts`, SQL `20270228100000_career_promotion.sql`; APIs `POST /api/v1/associates/[id]/promote`, `POST /api/v1/promotions/[id]/decide`, `GET /api/v1/promotions`). Property Advisor has `career` view `self_downline` (`seed.sql:97`); Management view all + `promotion.approve`. **Likeliest reason it "isn't there": the advisor nav label is "My Target & Rank", not "Rank & Promotion"** (`nav.ts:292-302`, verified); and career migrations (`20270131…20270307`) are **NOT pushed to hosted DEV**, so on staging the page cannot work.

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| — | WORKS | — | (a) current rank (card title `Target progress — {rank.code}`); (b) next rank + criteria + progress % (sales vs target, juniors developed / active / eligible), "Needs a rule" when NULL; (d) "Eligible / Not eligible yet" badge + pending request date. Super Admin processes promotions; ZBM / EBP / CBP via Management approval request; rank history append-only; RLS self / downline correct. | `career_promotion.sql:78-168,182-279`; `career-view.tsx:59,114-151` | — |
| AUD-RNK-6 | PARTIAL | Medium | Nav label differs by panel ("My Target & Rank" for advisors). | `nav.ts:297` | One label, e.g. "Rank & Promotion" / "My Rank & Promotion". |
| AUD-RNK-7 | PARTIAL | Medium | **Promotion history not on `/career`** — only on Associate detail "Rank history" card; career page doesn't link to it. | `associate-detail.tsx:302-304`; `associates.ts:157-177` | Factor `rankHistory(db,id)`; add "Rank history" card to career page. |
| AUD-RNK-8 | PARTIAL | Medium | Associate can't see own approved / rejected promotion requests (section titled for Management). | `career-view.tsx` `PromotionRequests` | "My promotion requests" section; retitle per audience; show full rank name. |
| AUD-RNK-9 | MISSING | Medium | No promotion notifications (request created → approvers; decided / promoted → associate + upline). FR-NOT-005. | `app.notify` call sites | Forward migration adding `app.notify` in `rpc_process_promotion`, `rpc_decide_promotion`, `apply_promotion`. Recipients = **DECISION**. |
| AUD-RNK-10 | MISSING | Medium | No "eligible for promotion" list for admins (must open associates one by one; `pg_cron` off). | `career/page.tsx:24-36` | Read-only RPC over `app.career_progress` for active associates (career view all). |
| AUD-RNK-11 | PARTIAL | Low | Staff picker limited to 500 approved + active; inactive can't be picked. | `career/page.tsx:24-36` | Search + note. |
| AUD-RNK-12 | DECISION | — | Sale definition (CD-18), review window, team definition, active-junior window, approval-required ranks, no demotion (Q-W4-31..38, OI-5/6/7) — all PLACEHOLDER. Deploy career migrations to hosted DEV (separate approval). | `career_promotion.sql:4-11`; `PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md` §2A | Client. |

---

## 14. Login credentials for customers, investors and associates (round 2)

Requirement (owner): every customer, associate or investor, when created, gets a User ID + temporary password that staff can share; they log in and must change it immediately. OI-13 forbids email / OTP → sharing is manual (copy / WhatsApp).

| ID | Status | Sev | Finding | Evidence | Fix (existing modules) |
|---|---|---|---|---|---|
| AUD-CRD-1 | MISSING | **High** | **Customer:** `createCustomer` never creates a login. `PUT /customers/[id]/login-user` can only LINK an existing user, is `superAdminOnly`, and **no screen calls it** (only a "Portal login linked" badge). Comment: "timing of customer logins is an open client decision". | `customers.ts:174-192,258-267`; `api/v1/customers/[id]/login-user/route.ts:18-26`; `customer-detail.tsx:73`; grep `login-user` in components → only associates + investors (verified) | `POST /customers/[id]/login` reusing `createUser` (admin-users-service) with the Customer role + `must_change_password=true`, link `customers.user_id` in one server step, return temp password once. "Create portal login" button on Customer Detail; optional "Create login now" on the customer form. |
| AUD-CRD-2 | MISSING | **High** | **Investor:** `rpc_create_investment` creates / reuses investor by mobile, no user. Link-only dialog (Super Admin) lists existing unlinked investor-panel users; else "create a user in Settings › Users first". | `investors.sql:129-188,225-238`; `investors-view.tsx:222-224,506-556`; `investors/page.tsx:60`; `career.ts:230-251` | Same pattern: `POST /investors/[id]/login` + "Create portal login". |
| AUD-CRD-3 | MISSING | **High** | **Associate:** see AUD-ASC-4/5 (no login at creation; link Super Admin only). | — | Same pattern inside Add Associate. |
| AUD-CRD-4 | MISSING | Medium | One shared **credentials dialog** (User ID + temp password + login URL, Copy buttons, WhatsApp share) is needed for Users, Customers, Investors, Associates — today only Users shows the password, without copy. | `users-view.tsx:346-367` | Build once in the existing users secret dialog, reuse everywhere. Never log the password. |
| AUD-CRD-5 | DECISION | — | Who may create portal logins (Super Admin only today) — widen via a special action (e.g. `customer.login_create`), never by role name. | — | Client / owner. |

First-login forced change WORKS for staff-created users (`must_change_password` default true, `login-service.ts:66-67`, `page-guard.ts:23`).

---

## 15. Referral sign-up for customers and investors (round 2)

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-REF-1 | MISSING | **High** | **No public customer / investor registration.** `/join` is associate-only ("Register with the Sponsor Code…"), always calls `rpc_join_associate_v2` → Associate Applicant. `src/app` has only `join`, `application`, `login`, `change-password`, `(app)` (verified). | `src/app/join/page.tsx:8-17`; `associate_onboarding.sql:231-300` | **DECISION (OI-12 covers associates only):** `/join?code=SP-…&type=customer|investor` (extend the existing join page, not a new module) → pending registration row (no login yet, OI-13) → notify sponsor + staff → staff approve on a queue → convert to customer with `associate_id` = sponsor → staff fill remaining details + booking (reuse `bookingAfterApproval` pop-up, `associate-onboarding.ts:321-328`) → "Create portal login" (AUD-CRD-1). |
| AUD-REF-2 | PARTIAL | Medium | Customer form has **no introducing-associate picker** (`customers.associate_id` exists; advisor's customers auto-stamped; staff can set it only via API). | `customer-form.tsx` (no "associate"); `sales_attribution.sql:15,95-117`; `schemas.ts:336` | Add picker for scope `all`. |
| AUD-REF-3 | PARTIAL | Low-Med | Booking seller does **not default** to the customer's introducing associate. Investors: staff can type a Sponsor Code on the investor form; advisor sees "My Investor Referrals". | `new-booking-flow.tsx:96-119,278-287`; `investors.sql:168-174` | Default seller to `customers.associate_id`. |

---

## 16. Approvals and notifications (round 2)

| ID | Status | Sev | Finding | Evidence | Fix |
|---|---|---|---|---|---|
| AUD-APR-1 | MISSING (by design) | DECISION | Admin-created associates are **auto-approved** (guard forces `source='admin'` → `approved`); no maker-checker. | `associate_hierarchy.sql:174-176,283-298` | **DECISION:** add approval step or keep. |
| AUD-APR-2 | MISSING | **High** | **Advisor reserve / book has no approval step**: Property Advisor (bookings view+add own) reserves directly (`rpc_reserve_plot`) and confirms directly with **free rate, discount and plan** (`rpc_confirm_booking` needs only `bookings.add`), which also generates commission immediately. No booking approval action exists (seeded actions: `emi_red.approve`, `payout.*`, `promotion.approve`, `investment.verify`, `report.*`). | `seed.sql:32-39,92`; `sales_attribution.sql:131-178`; `20261018100000_bookings_reservations.sql:168-208`; `commission_engine.sql:335` | **DECISION** (which steps need approval, discount threshold, approver = staff or upline): booking states `reservation_requested` / `booking_requested` (or `booking_approvals` table like `emi_red_approvals`), special action `booking.approve`, upline via closure pattern; plot status only after approval via `plot_status_transitions`; queue under `/bookings/reservations`. |
| AUD-APR-3 | BROKEN | **High** | **Customer notification links bounce to `/dashboard`:** `payment_received` → `/payments/<id>` (admin-only), `emi_missed` / `plot_decision` → `/bookings/<id>`, `plot_released` → `/cancellations/<id>`, `online_payment_failed` → `/online-payments/<id>`. Page guard redirects to landing when panel not allowed. View pushes `n.link` unchanged. | `notifications.sql:94,110,134,150,168` (94 verified); `page-guard.ts:24-25` (verified); `notifications-view.tsx:87` | Per-recipient link: SQL helper `app.notification_link(user, kind, entity)` mapping customers to `/my/receipts`, `/my/bookings`, `/my/emi`, `/my/pay` — or resolve at read time in `listNotifications` (`notifications.ts:34-52`) from `entity_type` + session panel. (Supersedes AUD-PAY-10.) |
| AUD-APR-4 | MISSING | Medium | No notifications for approval queues: payout next stage (verifier / approver not told; only the associate), promotion (none), investment verify (none). Investor panel never receives any notification. | `notifications.sql:177-190`; `career/page.tsx:23` | Triggers reusing `app.notify` + recipients helper (holders of the action + system role), like `app.notification_approvers`. Recipients are PLACEHOLDER (`notifications.sql:5-13`) → **DECISION**. |
| AUD-APR-5 | BROKEN | Low | Join decision notification to the applicant is unreadable: Associate Applicant role has no `notifications.view`; `/application` is outside the shell (no bell). | `associate_onboarding.sql:21,341-353`; `notifications.sql:230-231`; layout.tsx:82-83 | Grant applicant `notifications.view` own + bell on `/application`, or stop emitting. |
| AUD-APR-6 | MISSING | Medium | `join_activated` goes only to uplines; staff never told of joins (= AUD-JOIN-6). | `associate_onboarding.sql:472-475` | See AUD-JOIN-6. |
| AUD-APR-7 | PARTIAL | **High** | **Portals:** customer `/my/*` and investor `/investors` show data only after a manual Super-Admin link → today a new customer login sees "No customer profile linked… contact the office". Investor dashboard has no investment summary. | `portal.ts:29-41`; `customer-home.tsx:9-17`; `my/bookings/page.tsx:15-27`; `investors/page.tsx:34`; `dashboard/page.tsx:34-47` | Solved by AUD-CRD-1/2 (create + link in one step). Investor summary widget (Low). |
| AUD-APR-8 | WORKS | — | Red EMI approval queue + notifications; join approve / reject by sponsor / upline; bell + `/notifications` for admin / advisor / customer / investor panels. | `notifications.sql:117-140` | — |

---

## 17. Schema / API / component index (where fixes land)

**SQL (new forward migrations only):** `rpc_create_associate` (AUD-ASC-2) · associate login-link guard (AUD-ASC-5) · `app.can_decide_join`, `app.join_request_recipients`, `rpc_decide_join` (AUD-JOIN-5/6/9) · staff complete/activate variant of `rpc_complete_onboarding` (AUD-JOIN-8, if approved) · `app.post_payment` (AUD-PAY-3/5/6) · `booking_outstanding` (AUD-PAY-7) · `payments_notify` (AUD-PAY-10) · `rpc_auth_login_precheck` (AUD-AUTH-4) · `rpc_update_security_settings` + settings rows (AUD-SES-1/2/3) · `rpc_auth_mark_password_reset`, `rpc_set_user_status`, `users.sessions_valid_after` (AUD-SES-5).

**API routes:** `src/app/api/v1/associates/route.ts` · `associates/[id]/login-user/route.ts` · `associates/[id]/decide/route.ts` · `associates/join/route.ts` · `sponsor/[code]/route.ts` · `payments/route.ts` · `payments/collect/[bookingId]` · `auth/login/route.ts` · `users/route.ts`.

**Server:** `src/server/services/associates.ts` (createAssociate 280, listSponsorOptions 385, teamTree 414, mySponsorCard 459, listSellerOptions 498) · `associates-public.ts` · `associate-onboarding.ts` · `payments.ts` · `payment-collect.ts` · `src/server/auth/{login-service,session,activity,page-guard,password-service,admin-users-service,session-end,supabase-adapters}.ts` · `src/server/settings/security.ts` · `src/server/db/admin-client.ts` · `src/proxy.ts`.

**Round 2 SQL:** `app.generate_commission` base (AUD-COM-1) · new `rpc_commission_resolve_review` + `rpc_payout_*` review checks (AUD-COM-2/3) · `associate_sales` / incentive / career / sales status filter (AUD-COM-5) · `app.plots_guard` attribute lock (AUD-PLT-1) · `rpc_set_associate_login` applicant refusal (AUD-FRM-2) · `rpc_complete_onboarding` activation role from setting (AUD-RNK-3) · `rpc_process_promotion`, `rpc_decide_promotion`, `apply_promotion` notifications (AUD-RNK-9) · `app.notification_link` / notification triggers (AUD-APR-3/4) · booking approval states (AUD-APR-2, if approved).
**Round 2 API / server:** `api/v1/customers/[id]/login-user`, `api/v1/investors/[id]/login-user` (+ create-login) · `api/v1/promotions/**` · `api/v1/associates/[id]/promote` · `src/server/services/{customers,career,commissions,plots,projects,notifications,dashboard,associate-onboarding}.ts`.
**Round 2 components:** `features/onboarding/{pending-requests,assign-booking-dialog,application-panel,onboarding-card}.tsx` · `features/associates/join-form.tsx` · `features/customers/{customer-form,customer-detail}.tsx` · `features/sales-team/{investors-view,career-view,rank-rules-editor,commission-table}.tsx` · `features/plots/{plots-view,plot-detail,plot-form}.tsx` · `features/bookings/{new-booking-flow,booking-price-fields,booking-seller}.tsx` · `features/notifications/notifications-view.tsx` · `app/(app)/{career,team,team/sponsor,dashboard,bookings/new,plots}/page.tsx`.

**Pages / components:** `src/app/(app)/layout.tsx` · `shell-frame.tsx` · `components/layout/app-shell.tsx` · `idle-guard.tsx` · `features/auth/login-form.tsx`, `change-password-form.tsx` · `features/associates/{associate-form,associates-view,associate-detail,sponsor-card,team-tree,join-form}.tsx` · `features/users/users-view.tsx` · `features/payments/{payment-collect-view,record-payment-form}.tsx` · `app/(app)/associates/page.tsx`, `associates/[id]/page.tsx`, `payments/collect/page.tsx`, `payments/new/page.tsx`, `team/page.tsx` · `src/lib/{schemas,validators,form-rules,nav}.ts` · `eslint.config.mjs`.

---

## 18. Decisions required before building (owner / client)

| # | Decision | Items |
|---|---|---|
| D1 | May associates (Property Advisor) create their own downline directly (not only via join link)? | AUD-ASC-2/3 |
| D2 | Which admin role(s) get associates add / edit (all), bookings add+edit (all)? (config in Roles & Permissions) | AUD-ASC-1, AUD-ASC-10, AUD-JOIN-5 |
| D3 | Create login inside Add Associate? Who may link logins (Super Admin only or a special action)? | AUD-ASC-4/5 |
| D4 | Self-registration: keep owner design of 2026-11-21 (applicant completes + auto-activates, chooses own password) or change to staff completes + activates with assigned temp password? | AUD-JOIN-8/10 |
| D5 | Rejected applicant: deactivate login or allow re-apply? | AUD-JOIN-9 |
| D6 | "Wallet" = link to existing Payouts / Commissions, or a new wallet module (out of scope)? | AUD-NAV-1 |
| D7 | Tree Chart / 3D view: approve as new UI inside `team-tree.tsx`, or provide the existing code if it lives outside this repo? | AUD-TREE-1 |
| D8 | "Assign plot to associate" without a customer — new business rule? | AUD-ASC-8 |
| D9 | Session: 30-day max age + idle value (PLACEHOLDER); logout = this device or all devices? | AUD-SES-1..6 |
| D10 | Payment: block or warn on open gateway order / duplicate UTR / overpayment (CD-10); payment-date lower bound; which modes need UTR (CD-4). | AUD-PAY-2/3/5/6/8 |
| D11 | Commission: own-% leadership (today) vs **gap / differential** (Q-W4-20) — send the worked example in §11; commission base = booking total price (CD-2); what happens to flagged lines (Q-W4-25); total % cap. | AUD-COM-1..4,7 |
| D12 | Which plot fields lock once reserved / booked / sold (area, plot no., rate, premium)? Can the reserver release an expired reservation? | AUD-PLT-1/5 |
| D13 | BM / leaders: rename the "Property Advisor" role? Give leaders a separate team-scope role (assigned manually)? | AUD-RNK-2/4/5 |
| D14 | Promotion notification recipients; eligible-for-promotion list for admins. | AUD-RNK-9/10 |
| D15 | Portal logins for customers / investors / associates: created at creation time or on demand; who may create them. | AUD-CRD-1..5 |
| D16 | Public referral sign-up for customers and investors, and its approval chain (admin fills remaining details + booking). | AUD-REF-1 |
| D17 | Approval step for admin-created associates? For advisor reservations / bookings / discounts — approver staff or upline, discount threshold? | AUD-APR-1/2 |
| D18 | Notification recipients for payout next stage, promotion, investment verify queues. | AUD-APR-4 |
| D19 | Who may edit associate bank / address / nominee after activation; reactivation; manual rank correction. | AUD-FRM-6/15 |

---

## 19. Suggested fix order (goal by goal)

1. **Session & login speed** — AUD-SES-1/2/3/5/4/6, AUD-AUTH-3/1/2/4/5/6 (after D9).
2. **Default sponsor + share credentials** — AUD-ASC-7, AUD-ASC-6, AUD-JOIN-2/1/4/7.
3. **Admin can create associates + approve joins + assign seller** — config D2, then AUD-ASC-1/3/10, AUD-JOIN-5/6 (+ tests per role).
4. **Associate creates own downline / login at creation** — AUD-ASC-2/4/5 (after D1, D3).
5. **Self-registration flow change** — AUD-JOIN-8/9/10 (after D4, D5).
6. **Payment Collect** — AUD-PAY-1, 2, 4, 9, 11, 13, 14, 15, then 3/5/6/7/8/10/12 (after D10).
7. **Top bar + nav** — AUD-NAV-2/3/4/5, AUD-NAV-1 (after D6).
8. **Tree** — AUD-TREE-2/3/4/5, then AUD-TREE-1 (after D7).
9. **Git hygiene** — AUD-GIT-2/3, AUD-BLD-2.

Round 2 goals (slot by priority; the first three are data-safety bugs and should go early):

10. **Commission data safety** — AUD-COM-1 (before any real commission lines exist), AUD-COM-2/3, AUD-COM-5, then AUD-COM-6..9; AUD-COM-4 after D11.
11. **Plot data safety** — AUD-PLT-1 (after D12), AUD-PLT-14, AUD-PLT-2, 6, 3, 4, 7, 8, 9, 10..13.
12. **Associate forms** — AUD-FRM-1, 2, 3, 7, 5, 4, then the Low items; AUD-FRM-6 after D19.
13. **Portal logins + credentials dialog** — AUD-CRD-4, AUD-CRD-1/2/3, AUD-APR-7 (after D15).
14. **Notifications** — AUD-APR-3 (customer links), AUD-APR-5, AUD-APR-4 (after D18), AUD-RNK-9 (after D14).
15. **Rank & BM** — AUD-RNK-1, 6, 7, 8, 10, 3; AUD-RNK-2/4 after D13.
16. **Approval workflows** — AUD-APR-2 and AUD-APR-1 (after D17).
17. **Customer / investor referral sign-up** — AUD-REF-2/3, then AUD-REF-1 (after D16).
18. **Test debt** — AUD-PAY-15, AUD-PLT-14; add real-stack e2e for join → approve → assign booking.

Every goal: unit + RLS/db tests per role + Playwright journey where applicable; record migrations in the register (`docs/IMPLEMENTATION_PLAN.md` §9) and placeholders in `docs/PRE_DEPLOYMENT_AND_PENDING_DECISIONS.md` / `docs/CLIENT_DECISIONS_REQUIRED.md`. Not pushed to hosted DEV; no actual-account UAT yet.
