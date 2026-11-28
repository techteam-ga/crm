# Commission module review — 2026-11-24

Scope: Commission Statement (`/commissions`), Incentives (`/incentives`), Payouts (`/payouts`, `/payouts/[id]`), Investors (`/investors`),
Settings › Commission Rules (`/settings/commission-rules`) and their `/api/v1` routes. Owner request: fix every issue found while exploring the
module, test all screens per user role, keep screenshot evidence.

No business rule was added or changed. Every value (percentages, targets, incentive amount, sponsor %) is still data in `ranks`,
`rank_criteria` and `settings`; placeholders keep their badge.

## Issues found and fixed

| # | Screen / layer | Issue | Fix |
|---|---|---|---|
| 1 | Statement, Payouts, Payout detail (DB) | **Accounts saw “—” instead of every associate name and code** (commission lines and payouts). The role has `commission_payout` but not the Associates module, and the lists embedded `associates` under associates RLS. The role that verifies and pays payouts could not see whom it pays. Associate search also matched nothing for that role. | New `public.commission_earners(p_ids, p_q)` (SECURITY DEFINER, narrow): returns only id + name + Associate Code, only for associates that earn a visible line, sold a visible line (leadership source) or own a visible payout, within the caller's `commission_payout` scope. The Associates module was NOT granted. |
| 2 | Statement, Incentives (performance) | Totals fetched up to **50,000 rows** into the app server on every page view and summed them in JS. | New `public.commission_totals(...)` SQL aggregate (SECURITY INVOKER, same RLS as the list, same filters). The app falls back to the old path while the function is missing on a database. |
| 3 | Incentives | No pagination (only the first 25 lines ever shown), no filters, no search. | Same statement component as the Commission Statement: search, status, date range, pagination; type fixed to Incentive. |
| 4 | Statement, Payouts, Investors | No associate / investor search; Payouts had no date filter; Investors had **no search, no filter and no pagination** (hard cap of 500 rows). | Inline filter row on each list (search + selects + date range), server-side filtering and pagination (25 per page), `Reset` only when a filter is active. |
| 5 | Statement, Payouts | “From” after “To” was accepted silently (empty result). | `DateRangeInput`: the browser refuses a reversed range with a message, the pickers follow each other. |
| 6 | All lists | A page number past the end (`?page=999`) showed an empty table under “Showing 197–197 of 197”. | The page redirects to the last real page with the same filters. |
| 7 | Commission Rules (validation) | Every setting accepted up to 100,000,000, so `Investor sponsor commission = 250 %` passed the UI and the API and only failed in the database with a generic message. | Per-key limits shared by the zod schema and the editor, mirroring `rpc_update_commission_setting`: percentages 0–100 (2 dp), active window 1–3,650 whole days, Sponsor Code rank level 1–9 whole, incentive 0–₹10 crore (2 dp). |
| 8 | Commission Rules (UX) | Raw keys shown (`commission.incentive_per_plot`), descriptions full of register codes (“PLACEHOLDER – client to confirm (OI-7): …”, “(FR-COM-009)”), page description with requirement IDs, a 960 px table that scrolled sideways on phones, Save always enabled. | Human labels and units; codes stripped from descriptions (the Placeholder badge stays); table on wide screens, one card per rank on tablets / phones; Save enabled only when a row changed and is valid; “Unsaved” marker. |
| 9 | Payouts | **Generate payouts ran on one click** (it creates a payout for every associate). It also sat inside the filter form. | Moved to the page header; confirmation dialog first. |
| 10 | Payout detail | The person who verified a payout was offered **Approve**, which the database always refuses (separation of duties). | Approve hidden for that person; the page says another person must approve. Other viewers see “Next step: …” instead of nothing. |
| 11 | Payout detail | An error from a previous attempt reappeared when a dialog was reopened; the reject reason was not trimmed and had no counter; Mark Paid could be submitted by Enter with an invalid reference. | Dialogs open clean; reason trimmed, required, 0/500 counter; Mark Paid validates on submit too. |
| 12 | Payout detail | A rejected payout said “Commission is generated when a booking … is confirmed”. | “A rejected payout releases its lines back to unpaid commission for a later payout.” |
| 13 | Investors | Verify / Link dialogs kept the previous investor's reference / selection when reopened for another investor. | Dialogs keyed per investor. |
| 14 | Statement (UX) | Letter icons “D / L / I / S” on the totals; status as plain text; Associate column without a mobile card title; `showEarner={… \|\| true}` dead code (the advisor always saw the column). | Icons, status badges, card titles on phones; the Associate column / search are hidden for own-scope viewers (“My Commissions”). |
| 15 | API security (defence in depth) | Payout stage routes and the investment verify route only checked `commission_payout:view` / `investors:view`; the action was enforced only inside the database function. | New `anyAction` route option: `payout.generate / verify / approve / pay`, `investment.verify` are checked in the route (403 before any database work); the database still re-checks. |
| 16 | Payout detail › Reject dialog | Found by the Playwright run: **two character counters** under the reason (“24/500” from the shared `Textarea`, plus “20/500” the dialog added to its hint, counting trimmed text). | The dialog's own counter removed; the shared `Textarea` counter (it counts what `maxLength` enforces) is the only one. The trimmed reason is still what is sent (asserted). |
| 17 | Commission Rules › whole-number cells | Found by the Playwright run: typing `90.5` into **Active associate window** (whole days) produced **905**: the live sanitiser dropped the “.” keystroke, so the next digit appended. 905 is inside 1–3,650, so it was savable: a silent 10× change. Same for every whole-number rule cell (review months, targets, counts). | A typed decimal now stays visible and the cell says “Enter a whole number (1–3,650).” with Save disabled; nothing is rewritten into another number. Unit test replays the keystrokes. |

## Not changed (needs a decision)

- **Dark mode does not exist in the application.** `globals.css` defines only the light Emerald Luxury palette (SRS §17, Tables 23–26);
  nothing switches theme. The commission screens use tokens only, so a dark palette can be added globally, but the colours are a design decision
  (not in the SRS) and the change touches every screen.
- **Migration not pushed.** `supabase/migrations/20270601100000_commission_earners_and_totals.sql` is local. Until it is on the hosted DEV
  database, Accounts still sees “—” for names there (fix #1) and totals use the old path (fix #2). The application works either way.
- **₹0 commission lines** (seen on hosted DEV): a booking confirmed with rate − discount = 0 creates direct / leadership lines of ₹0.00
  (`app.generate_commission` only skips a NULL rate). They clutter the statement, are never paid out (`amount > 0` filter), and they lock the
  booking's selling associate. Whether a zero base should generate a line depends on CD-2 (commission base); the engine is unchanged.
- **Transient 401 on hosted DEV**: when the Supabase auth / profile call fails on the network, `loadSession` reports “anonymous” /
  “unavailable” and the API answers 401 “Please sign in” to a signed-in user (seen twice during testing). A 503 for upstream failures would be
  more accurate; this is the shared auth layer, outside this module.
- Accounts has no Investors module by default, so it cannot use `investment.verify` (CLAUDE.md: `investment.verify` stays ungranted until Week 5).

## Evidence (run 2026-11-24)

| Suite | Result |
|---|---|
| Playwright, `playwright.commission.config.ts`, real UAT accounts on hosted DEV, **production build** (`next build` + `next start`) | **45 / 45 passed** (19.1 min, exit 0), after fixes #16 and #17. Access matrix: all 8 roles + anonymous (sidebar, every commission page, GET and mutation APIs). Screen specs (Statement, Incentives, Payouts, Payout detail, Investors, Commission Rules) at **desktop 1280, tablet 768 and mobile 375**. Nothing written to shared data: mutations go to a random id (403 proof) or are intercepted in the browser and their payload asserted. |
| `tests/db/sales-engine.test.ts` (PGlite, every migration incl. 20270601100000) | **31 / 31 passed**, including `commission_totals` (equals the RLS-visible row sums), `commission_earners` (name + code only, per data scope, never other associates) and anon refused on both. |
| `tests/unit/commission-module.test.ts` + `sales-team.test.ts` | **28 / 28 passed** (13 + 15), including the new key-by-key replay of a decimal typed into a whole-number cell (#17). |
| `npm run typecheck`; ESLint on every changed / new file | Clean. |

**Not verified on hosted DEV: fix #1 (and #2).** The Accounts name test passes because it tolerates a database without the migration and records it.
The run recorded **`pending-migration`: 25 / 25 names still “—”** on desktop, tablet and mobile (`INDEX.md`). Fix #1 is proven only on PGlite until
`20270601100000_commission_earners_and_totals.sql` is pushed. After pushing, rerun with `COMMISSION_MIGRATION_APPLIED=1` so a “—” fails the test.

**Failures outside this module (not caused by this work):**
- Unit: 12 tests in `cancellations`, `finance-closure`, `finance-phase1/2`, `gateway`, `security-hardening`. They fail identically on a clean checkout
  of HEAD: stale guards for features built later (expense edit / void, refund action route, finance totals RPCs) and Windows `\` vs `/` path assertions.
- DB (full `tests/db`): 39 of 1,270 tests in 22 files. They are snapshot guards pinning exact lists of modules / tables / functions / columns that later,
  committed work extended (every module list now includes `notifications`; self-registration added `associate_documents`, `associate_nominees`, …;
  expense edit / void columns), plus 5 PGlite 30 s timeouts during a concurrent PGlite run. None mentions `commission_earners`, `commission_totals`
  or migration 20270601100000. They need a separate clean-up pass.

**Run notes.** The first attempts ran against a `next dev` server started before `node_modules` was reinstalled. During this work a temporary git
worktree with a `node_modules` junction was removed, and that partly deleted the real `node_modules`; it was restored with `npm ci`. That dev server
hung on routes it had not compiled yet, which showed up as false “wrong page / not turned away” failures. The final evidence comes from a production build.

**Where the evidence is** (generated, git-ignored, cleared at the start of each run):
- `test-evidence/commission/INDEX.md`: table of contents (every test, result and notes, every screenshot by screen / role / viewport).
- `test-evidence/commission/<NN-screen>/<role>/<desktop|tablet|mobile>/<NN-step>.png`: **193 screenshots**, numbered in journey order.
  Screens: `00-access-matrix` (34), `01-commission-statement` (30), `02-incentives` (9), `03-payouts` (30), `04-payout-detail` (33), `05-investors` (36),
  `06-commission-rules` (21).
- `test-evidence/commission/html-report/index.html` (every screenshot attached to its test); `results.json`; `access-matrix.json` (per-role matrix).
