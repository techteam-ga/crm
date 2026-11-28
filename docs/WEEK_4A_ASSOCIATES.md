# Week 4 / 4A — Associate Foundation (LOCAL)

Status: **4A HOSTED DEV VERIFIED (2026-10-06).** Migration `20270124100000_associates_foundation` is pushed to hosted DEV (27 migrations, local and hosted aligned). Actual-account UAT is still OPEN; Week 4 is NOT complete; 4B is NOT started. (Originally: 4A LOCAL COMPLETE, not pushed.) Plan: the approved read-only Week 4 plan; scope limited by the 4A instruction. Week 3 carry-forward items stay in `WEEK_3_CLOSURE_REGISTER.md` (unchanged).

## Model

- **Associate = business profile.** "Property Advisor" = a login / permission role. PA … CBP = business ranks. A rank never grants an application permission; no code or SQL reads a rank to decide access.
- An associate may be linked 1:1 to an existing **active advisor-panel** user (Figure 18). Linking never creates a login and never changes a user's role.
- **No hierarchy in 4A:** no sponsor, upline, downline, Sponsor Code, placement or closure table. `self_downline` resolves to SELF only.

## Migration `20270124100000_associates_foundation.sql` (one, additive)

| Object | Purpose |
|---|---|
| `associate_code_counters` | DEV placeholder numbering: series `default`, prefix `DEV-ASC-`, 6 digits, `is_placeholder = true`. Forward-only (guard trigger), row-locked per creation, rolled back with a failed creation. No end-user access. |
| `associates` | `associate_code` (citext, unique, immutable), `code_series` + `code_seq` (unique), `full_name`, `rank_id` (FK ranks), `joining_date`, `gst` (optional, FR-ACC-006), `status` active / inactive + `deactivated_at` / `deactivated_by`, `user_id` (nullable, unique, FK users), `idempotency_key` (unique per creator), `created_by` / `updated_by` / timestamps. |
| `associate_rank_history` | Append-only: `seq`, `from_rank_id` (NULL for the initial row), `to_rank_id`, `reason` (`initial` only in 4A; a later migration widens it for promotion / correction), `effective_at`, `actor_id`. UPDATE / DELETE / TRUNCATE refused for every writer. |
| Guards | `associates_guard` (no delete; new associate active with an ACTIVE rank; code, numbering, creator and request key immutable; rank immutable in 4A; active → inactive only, inactive is frozen; login must be an active advisor-panel user and only a Super Admin may change it). `associates_no_truncate`. Deferred constraint triggers `associate_rank_consistency` on both tables: at commit every associate has its `initial` row and its current rank equals the latest history row. |
| Scope | `app.associate_in_scope(user_id)`: `all` → every row; `own` / `self_downline` → only the associate whose `user_id` is the caller; otherwise nothing. |
| Write paths (SECURITY DEFINER, `search_path=''`) | `rpc_create_associate` (associates.add + scope all; code + associate + initial history atomically; idempotent replay; conflict on a reused key) · `rpc_update_associate` (associates.edit + scope all; name, joining date, GST only) · `rpc_deactivate_associate` (associates.delete + scope all; idempotent; never deletes; keeps history and login link) · `rpc_set_associate_login` (Super Admin only; link / unlink; per-user advisory lock + unique index ⇒ exactly one link). |
| RLS / grants | RLS on all three tables. `associates` and `associate_rank_history`: SELECT only for `authenticated` (history visible exactly when its associate is visible). Counter: no access. No INSERT / UPDATE / DELETE privilege for end users. anon: nothing. |
| Audit | Existing `audit_row_change` convention: `associates.created`, `associates.updated` (edit, deactivate, login link: before / after diff), `associate_rank_history.created`. |
| Existing objects touched | ONE data row: `permission_modules.associates.released = true` (`seed.sql` updated to match). No existing function, policy, table, view, trigger or grant is replaced or altered (proved by a definition fingerprint test and a populated-database safety test). `ranks` stays read-only and is only referenced. |

## Access (seeded Table 9 grants kept unchanged)

| Role | Pages / API | Database |
|---|---|---|
| Super Admin | view, add, edit, deactivate, link / unlink login | all rows |
| Management | view (read-only) | all rows |
| Sales Admin | view (read-only) | all rows |
| Property Advisor (linked) | view own profile ("My Associate Profile") | only its own row and history |
| Property Advisor (unlinked) | page opens, empty | nothing |
| Accounts · Investor · Customer | no menu, page redirects, API 403 | nothing |
| Anonymous | 401 | permission denied |

## API

`GET/POST /api/v1/associates` · `GET/PATCH /api/v1/associates/{id}` · `POST /api/v1/associates/{id}/deactivate` · `PUT /api/v1/associates/{id}/login-user` (Super Admin). zod: create and edit are `.strict()` (a code, status, rank change, login or sponsor field is refused with 422). Errors: 401, 403, 404 (invisible = missing), 409 (inactive, login already linked, request-key conflict), 422.

## UI

`/associates` (P22 directory: search name / code, rank and status filters, Associate Code, rank, joining date, status, login state; Add Associate dialog) and `/associates/[id]` (profile, rank history, Edit, Deactivate with confirmation, Super-Admin login card). Nav: "Associates" (group Sales Team), "My Associate Profile" for advisors. Responsive at 375 / 768 / 1280 (secondary columns move under the name). No sponsor, team, commission, payout, sales or KYC element.

## Tests

`tests/db/associates.test.ts` (40), `tests/db/associates-migrations.test.ts` (populated-database safety), `tests/unit/associates.test.ts`, `tests/e2e/associates.spec.ts` (42 across 3 viewports) + the dev-preview layout sweep. Concurrency (parallel code allocation, two associates racing for one login) is proven for the locking / uniqueness LOGIC on PGlite (single connection, interleaved); **true multi-connection concurrency must be proven on hosted DEV** during hosted validation.

## Carry-forward (not resolved by 4A)

- **Associate Code format:** DEV placeholder `DEV-ASC-000001` until the client gives the final format (changing it affects new associates only). Associate Code ≠ Sponsor Code until the client decides.
- **Associate KYC (FR-ASC-001):** NOT built. Associate document types are undefined; customer document types are NOT reused. Add later as its own step once the client lists the documents.
- **Contact fields:** none (the SRS lists none for the associate profile).
- **Rank changes:** none after creation (promotion = 4G; admin correction = client decision). History is ready for them.
- **Reactivation:** not built (P22 lists Deactivate only).
- **Linked-login lifecycle:** an inactive associate keeps its login link frozen; the user account itself is never changed by 4A.
- **4B questions** (sponsor code eligibility OI-8, placement rule, staff-added root associates, sponsor change, inactive sponsors) and everything in the Week 4 plan stay open.

## Hosted DEV validation — 4A HOSTED DEV VERIFIED (2026-10-06)

Pushed alone (dry run proposed only `20270124100000_associates_foundation.sql`, no seed). Hosted 26 → 27; local and hosted histories aligned; #27 recorded once; the pushed file is byte-identical to the reviewed one (sha256 `d50ec452…54165`).

- **Preflight (read-only):** 26 aligned migrations, the only pending one #27; `associates` module present and unreleased with the seeded grants (Management view all, Sales Admin view all, Property Advisor view `self_downline`); 9 ranks; no associate / hierarchy / commission objects; gateway disabled / test; `pg_cron` absent; 0 limiter rows.
- **Migration-time effect:** a row-level snapshot of all 37 existing tables (1,085 rows) and a definition fingerprint of 1,154 existing objects (102 functions, 51 policies, 111 triggers, 293 constraints, 114 indexes, 424 columns, 47 table ACLs, 10 views) showed exactly ONE existing row changed (`permission_modules.associates.released` false → true) and ZERO existing definitions changed or removed; all 106 added definitions are 4A objects. (Evidence note: the pre-push snapshot files were lost when the local session restarted; the comparison had completed before that and its output is recorded in the validation transcript. A fresh post-push baseline was taken immediately and used for every later comparison.)
- **Structure:** the three tables, columns, checks, FKs, unique constraints, 11 indexes, 12 triggers (2 deferred), RLS on, SELECT-only policies, ACLs (authenticated: SELECT on `associates` / `associate_rank_history`, nothing on the counter; anon: nothing), 10 functions with `search_path=''` (RPCs SECURITY DEFINER, EXECUTE for `authenticated` / `service_role` only; trigger helpers not executable by end users) — all as designed.
- **Role / RLS (HOSTED CLAIM SIMULATION, rolled back — NOT actual-account UAT):** Super Admin sees all and may create / edit / deactivate / link; Management and Sales Admin see all, every write refused; Accounts, Investor, Customer see nothing and write nothing; linked Property Advisor sees only its own profile and history; unlinked Property Advisor and an inactive (linked) login see nothing; anon is denied at the privilege level. Direct INSERT / UPDATE / DELETE and counter access are refused for every role including Super Admin.
- **Live (Super Admin session through the application, local dev server on hosted DEV):** create (201), idempotent replay (200, same associate), reused key with another body (409), refused creations with unknown rank / client code / client status / blank name / impossible date (422, no code consumed), safe edit (200), rank / code / status / login in an edit (422), deactivate (changed) and repeat (no change), edit or link an inactive associate (409), link a non-advisor login (422), unknown / malformed id (404). Anonymous: API 401, page 307.
- **True concurrency — Associate Code:** 52 simultaneous creations in four races (30, 10, 6, 6), every one 201; codes and sequences unique and contiguous (4–55); counter = before + successes; each associate has exactly one `initial` history row matching its rank. Start skew 3–13 ms, all requests in flight together for 1.1–2.1 s. A database-side sampler on the last race saw 6 distinct backend PIDs, up to 4 transactions at once and 22 samples waiting on row locks (`transactionid` / `tuple` on the counter row): real contention, correctly serialised, no deadlock, no error.
- **Failed creation:** a creation that fails after allocating a code (forced, rolled back) and a refused creation (invalid rank) both leave the counter unchanged; the next valid creation received exactly the next code.
- **True concurrency — login link:** two races with two different DEV advisor logins (2 associates, then 4 associates, simultaneous requests, start skew 2–5 ms): each ended with EXACTLY ONE link (one 200, the others 409 "already linked"); losers have no link; the `public.users` row and the auth user are byte-identical before and after; the only audit rows on the users are their creation; exactly one link audit row per race. No deadlock.
- **Rank-history / protected-field invariants (rolled back):** creation atomic; an associate without history and a history row with a different rank are refused at commit; history UPDATE / DELETE / TRUNCATE and associate DELETE / TRUNCATE refused by the guards, also for the table owner; owner-level code / rank change, status change outside the workflow, reactivation and linking a non-advisor user refused; inactive associate cannot be edited or linked.
- **Advisor self scope with the real DEV logins (claims, rolled back):** linked `zz.test.adv1` sees 1 of 61 associates (its own) and 1 history row, cannot fetch another by code; unlinked `zz.test.adv2` sees 0 / 0.
- **Audit:** 133 append-only rows, all accounted for (61 associate creates, 61 rank-history creates, 5 associate updates: 1 edit, 1 deactivate, 2 links, 1 unlink; 2 user creates, 2 user deactivations + 2 user updates). Actor recorded (Super Admin); updates carry only the changed fields; no-op repeats wrote nothing; no password, token or secret anywhere.
- **Week 1–3 integrity after validation:** every invariant 0 (payments ↔ credit ledger, receipts ↔ payments, duplicate receipt numbers, refund parts ↔ Debits, refund cap, EMI allocations ↔ payments, gateway success ↔ posted payment, cancelled booking ↔ plot release, cancelled bookings excluded from EMI health / open amounts). Finance counts identical to the Week 3 closure (53 payments, 64 ledger rows, 53 receipts, 11 refund parts, 32 cases, 9 allocations, 22 gateway transactions, 20 webhook events, 0 expenses, receipt counter 53). Row comparison baseline → final: no Week 1–3 row modified or removed; the only changed pre-existing row is 4A's own counter.
- **Final hosted state:** 27 migrations aligned; gateway disabled / test; `pg_cron` absent; 0 limiter rows; no hierarchy / sponsor / commission / payout / promotion object; 3E-E still skipped.

### Permanent hosted DEV fixtures (ZZ-TEST, DEV only; associates cannot be deleted by design)
| Fixture | Code(s) | State |
|---|---|---|
| ZZ-TEST Associate Normal (edited) | DEV-ASC-000001 | active, SPA, edited once |
| ZZ-TEST Associate Replay | DEV-ASC-000002 | active (idempotent-replay proof) |
| ZZ-TEST Associate Inactive | DEV-ASC-000003 | inactive (deactivated once; frozen) |
| ZZ-TEST Concurrency 01–52 | DEV-ASC-000004 … 000055 | active; ranks PA / SPA / TM; also a pagination fixture (> 25 rows) |
| ZZ-TEST Link Race A | DEV-ASC-000056 | active, LINKED to `zz.test.adv1` |
| ZZ-TEST Link Race B … F | DEV-ASC-000057 … 000061 | active, unlinked (C was linked, then unlinked) |
| DEV advisor logins `zz.test.adv1`, `zz.test.adv2` | — | Property Advisor role, created through the Super Admin user API (temporary passwords discarded unread), now **inactive** |
Counter `default` last_seq = 61. No real person data, phone, email, PAN or GST was used. The real Super Admin identity was not changed.

### Still OPEN after 4A hosted validation
- **Actual-account UAT** for Management, Sales Admin, Accounts, Property Advisor (linked and unlinked), Investor and Customer: their results above are rolled-back claim simulation, NOT live sessions. Super Admin and anonymous are live-proven.
- Associate Code final format (placeholder), Associate Code vs Sponsor Code, associate KYC documents, rank correction / reactivation policy — client decisions.
- 4B (hierarchy) and later Week 4 milestones are not started.
