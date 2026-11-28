# Finance module: test evidence

Maps each requirement of the Finance BRD alignment plan (`brd.md`, plan `brd-md-read-all-the-proud-hopper.md`) to the test that proves it, the result, and where the artifact lives.
**Append-friendly:** later phases add rows to the tables below; never rewrite an old row, add a dated note instead.

**How the evidence is produced**

- `npm run test:e2e:finance` runs `tests/e2e/finance/**` through `playwright.finance.config.ts` on desktop 1280, tablet 768 and mobile 390. Every test keeps a screenshot, a video and a trace.
- Artifacts: `test-results/finance-evidence/<test>/` (screenshot, video, trace.zip), HTML report `test-results/finance-report/index.html`, machine-readable `test-results/finance-results.json`. (`test-results` is git-ignored; regenerate with the command above.)
- **Label: FIXTURE.** The e2e specs drive the `/dev-preview/fin-*` fixture screens: nothing real is read or written. They prove the browser behaviour (filter forms, URLs, pagination links, export links and downloads, empty states, read-only variants). They are **not** actual-account UAT and **not** a real-Supabase validation (`REAL SUPABASE VALIDATED: NO` is unchanged).
- SQL behaviour (filters, paging, views, RLS, audit registry) is proven by `npm test` (service unit tests with a recording query builder) and `npm run db:test` (PGlite). Those are labelled **UNIT** and **PGLITE**.

## Phase 0: bug fixes and hardening

| Req | Gap | Test file | Layer | Result | Artifact |
| --- | --- | --- | --- | --- | --- |
| B1 | Payments customer filter was a no-op | `tests/unit/payments.test.ts` ("INNER embed") | UNIT | PASS | vitest output |
| B2 | Ledger silently capped at 500 | `tests/unit/payments.test.ts` ("paginates the customer ledger"); UI: `tests/e2e/finance/ledger.spec.ts` | UNIT + FIXTURE | PASS | `test-results/finance-evidence/` |
| B3 | EMI list filtered in memory | `tests/unit/emi.test.ts` ("listEmi filters and pages IN SQL"), `tests/db/finance-list-views.test.ts` | UNIT + PGLITE | PASS. The due-date filter still resolves its booking set first (documented in `emi.ts`), everything else is SQL | vitest output |
| B4 | Cancellations GET needs accounts.view too | `tests/unit/finance-closure.test.ts` (existing), routes now 403 | UNIT | PASS | vitest output |
| B5 | `write_audit` allow-list re-created in 4 migrations | `tests/db/audit-registry.test.ts` | PGLITE | PASS: all 20 previous actions still accepted, unknown rejected, new action = one registry row | vitest output |
| B6 | Refund status missing in cancellations list | `tests/unit/finance-phase1.test.ts`, `tests/db/finance-list-views.test.ts`, `tests/e2e/finance/lists.spec.ts` (Cancellations) | UNIT + PGLITE + FIXTURE | PASS | `test-results/finance-evidence/` |
| B7 | `/pg/callback` scope assertion / `app` schema not exposed | verified by the plan owner before Phase 0 | n/a | not re-run here | n/a |

## Phase 1: missing pages, filters, search, exports

| Req | BRD | Test file | Layer | Result | Artifact |
| --- | --- | --- | --- | --- | --- |
| G1 Refunds page P19 (list, status / project / customer / date filters, totals, link to case, record refund reuses the case flow) | CAN-002 | `tests/e2e/finance/refunds.spec.ts`; `tests/unit/finance-phase1.test.ts` (listRefunds); `tests/db/finance-list-views.test.ts` | FIXTURE + UNIT + PGLITE | PASS (92 passed / 4 skipped by design across 3 viewports) | `test-results/finance-evidence/refunds-*` |
| G2 Global Customer Ledger P21 (picker, date filter, pagination, Excel + PDF) | ACC-002 | `tests/e2e/finance/ledger.spec.ts`; `tests/unit/finance-phase1.test.ts` | FIXTURE + UNIT | PASS (92 passed / 4 skipped by design across 3 viewports) | `test-results/finance-evidence/ledger-*` |
| G3 Receipt list: project filter, BRD 10.3 linkage fields, Generate Receipt | ACC-003 | `tests/e2e/finance/receipts.spec.ts` | FIXTURE | PASS (92 passed / 4 skipped by design across 3 viewports) | `test-results/finance-evidence/receipts-*` |
| G4 Payments mode / type filters, total, export | P15 | `tests/e2e/finance/lists.spec.ts` (Payments) | FIXTURE | PASS (92 passed / 4 skipped by design across 3 viewports) | `test-results/finance-evidence/lists-*` |
| G4 EMI Record Payment + export | P16 | `tests/e2e/finance/lists.spec.ts` (EMI) | FIXTURE | PASS (92 passed / 4 skipped by design across 3 viewports) | same |
| G4 Red approvals filters + pagination + export | P17 | `tests/e2e/finance/lists.spec.ts` (Red approvals); `tests/unit/emi.test.ts` | FIXTURE + UNIT | PASS (92 passed / 4 skipped by design across 3 viewports) | same |
| G4 Online payments date / customer / project filters + export | P18 | `tests/e2e/finance/lists.spec.ts` (Online payments); `tests/unit/finance-phase1.test.ts` | FIXTURE + UNIT | PASS (92 passed / 4 skipped by design across 3 viewports) | same |
| G4 Cancellations project / customer / date filters | P14 | `tests/e2e/finance/lists.spec.ts` (Cancellations) | FIXTURE | PASS (92 passed / 4 skipped by design across 3 viewports) | same |
| G4 Expenses date filter | P32 | `tests/e2e/finance/lists.spec.ts` (Expenses) | FIXTURE | PASS (92 passed / 4 skipped by design across 3 viewports) | same |
| Shared export helper: xlsx + PDF, permission-checked, audited, "INR" text in PDFs | SEC-09 | `tests/unit/finance-phase1.test.ts` (export helpers, exportResponse); `tests/db/audit-registry.test.ts` (rpc_audit_export) | UNIT + PGLITE | PASS | vitest output |
| G17 nav entries (Refunds, Customer Ledger; permission-driven, admin panel only) | 8.2 | `tests/unit/access-and-nav.test.ts`, `tests/unit/finance-phase1.test.ts` | UNIT | PASS | vitest output |

## Seed data (all roles, hierarchy levels and projects)

| Req | BRD | Test file | Layer | Result | Artifact |
| --- | --- | --- | --- | --- | --- |
| Finance seed pipeline is idempotent (comprehensive, sales team, finance spread, finance extras run twice, no row changes) | SEC-09 | `tests/db/comprehensive-seed.test.ts` ("Finance seed pipeline") | PGLITE | PASS | vitest output |
| Finance data in all 4 projects (bookings, payments, receipts, EMI, online payments, cancellations, expenses) and refunds in 2+ projects | ACC, CAN | same | PGLITE | PASS | vitest output |
| Every payout stage (generated / verified / approved / payable / paid), every commission status and type, investor payment states | COM, PAY, INV | same | PGLITE | PASS | vitest output |
| Every live EMI colour (green / orange / yellow / red / CD-8 null) and every gateway status | EMI, PGW | same | PGLITE | PASS | vitest output |
| RLS isolation per seeded user: 9 advisor levels (own bookings / customers / commission / payouts, downline directory), customer A vs B, unlinked customer, investor, staff scope all | ROL-003, SEC-04 | same | PGLITE | PASS | vitest output |
| Money invariants: ledger = payments - refunds - reversals + penalties, receipts 1:1, payouts = lines, EMI = non-reversed allocations, outstanding view identity | SEC-13 | same | PGLITE | PASS | vitest output |

Seed layers are fixture data (PGlite), not actual-account UAT.

## Phase 5: reports, dashboards, gateway settings (G14 + G15)

| Req | BRD | Test file | Layer | Result | Artifact |
| --- | --- | --- | --- | --- | --- |
| G14 Reports P33: Collection / Outstanding / Accounts / Payout / Sales & Inventory: filters, totals, pagination, empty state, tabs by permission, Excel + PDF export links | RPT-001, 002 | `tests/e2e/finance/reports.spec.ts` | FIXTURE | see Run log | `test-results/finance-evidence/reports-*` |
| G14 Report visibility per permission (Super Admin / Management / Accounts / Sales Admin / Advisor / Customer / Investor), route + export gates, no service role, no role names | RPT-002 | `tests/unit/reports.test.ts` | UNIT | PASS 18/18 | vitest output |
| G14 Module release, default grants and `app.has_action` per role; source data isolation per role (payments, booking_outstanding, refund_payments, payouts, anon denied) | RPT-002 | `tests/db/reports-phase5.test.ts` | PGLITE | PASS 24/24 | vitest output |
| G14 Admin dashboard finance widgets (Total Revenue, Pending Payment, Payment Collection, Recent Bookings with payment status, Quick Actions gated by permission) and Advisor widgets | RPT-004, 005 | `tests/e2e/finance/dashboard-gateway.spec.ts`; `tests/unit/reports.test.ts` (quickActions) | FIXTURE + UNIT | see Run log | `test-results/finance-evidence/dashboard-gateway-*` |
| G15 Gateway settings: masked env status, working Test Connection (fake adapter self-check, audited), failure shown as failure, view-only disabled | PGW-006 | `tests/e2e/finance/dashboard-gateway.spec.ts`, `tests/e2e/gateway-settings.spec.ts`; `tests/unit/reports.test.ts`, `tests/unit/gateway-settings.test.ts`; `tests/db/reports-phase5.test.ts` (audit RPC) | FIXTURE + UNIT + PGLITE | see Run log | same |
| G15 Online Payments reconcile: action `payment.reconcile` only, note validation, once per transaction, append-only, audited, money and status unchanged | PGW-005 | `tests/db/reports-phase5.test.ts`; `tests/e2e/finance/dashboard-gateway.spec.ts` | PGLITE + FIXTURE | see Run log | same |

Not covered by an automated test here (stated plainly): the PostgREST query strings in `src/server/services/reports.ts` / `dashboard.ts` run only against a real PostgREST (hosted DEV), not PGlite; the source tables / views they read are proven by the PGlite RLS tests above.

## Run log

Append one line per run: date, command, counts, notes.

- 2026-11-11 `npx vitest run tests/db/comprehensive-seed.test.ts`: 18 passed (8 comprehensive-layer + 10 full finance pipeline), 0 failed, about 220 s on a loaded machine. Seed: 4 SQL layers (`comprehensive_seed.sql`, `sales_team_seed.sql`, `finance_spread_seed.sql`, `finance_extras_seed.sql`); about 97 bookings, 183 payments before extras, payouts in 6 states. No Docker, no hosted writes.

- 2026-11-11 `npm run test:e2e:finance` (fixture): 92 passed, 4 skipped (viewport-conditional by design), 0 failed, 11.6 min. 96 screenshots, 96 videos, 96 traces in `test-results/finance-evidence/`; HTML report `test-results/finance-report/index.html`.
- 2026-11-11 `npm run typecheck`: clean for Phase 0-1 code (only pre-existing errors in other agents files: `tests/db/sales-engine.test.ts`, `tests/e2e/admin/users-roles.spec.ts`). `npm run lint`: 0 errors (eslint now ignores `.next-*/**` build dirs). `npm run build`: PASS.
- 2026-11-11 `npm test` unit: new `tests/unit/finance-phase1.test.ts` 21/21, `tests/unit/emi.test.ts` and `finance-closure.test.ts` updated and passing. Remaining unit failures are Windows path-separator assertions in `cancellations.test.ts`, `gateway.test.ts`, `security-hardening.test.ts` (regexes use `/`), not caused by this phase.
- 2026-11-11 `npm run db:test`: new `audit-registry.test.ts` 25/25, `finance-list-views.test.ts` 4/4. Suite total 1105 passed / 24 failed: all failures are Week-4 drift (table / permission / settings counts in older migration-fingerprint tests, `schema.test.ts`, `role-matrix.test.ts`, `access.test.ts`, bookings advisor tests) except `expenses.test.ts` (fixed for the registry).
