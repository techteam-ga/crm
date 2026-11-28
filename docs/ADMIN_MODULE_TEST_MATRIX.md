# Administrative module — BRD traceability for the real-stack Playwright suite

Run: `npm run test:e2e:admin` (config `playwright.realstack.config.ts`; hosted Supabase DEV; needs `.env.local` with
`SEED_USER_PASSWORD` and the comprehensive seed applied). STATUS: executed against STAGING (https://signature-crm-staging.vercel.app) with the accounts in `test_credentials.md`
(8 roles incl. SPA). Fixtures are `ZZ-QA*` records, deactivated after use.

## Results (2026-11-11)
- Desktop API+UI suite: 166 passed / 7 failed / 3 skipped on the first run. Of the 7: 5 were test errors (fixed), 1 network flake,
  1 REAL DEFECT (NUL character in a text field returned HTTP 500).
- Fix: `src/server/http/errors.ts` now maps Postgres 22P05 / 22021 to 422 (unit test `tests/unit/map-db-error-nul.test.ts`).
  **Staging still runs the old code: redeploy, then re-run `security.spec.ts` "SQL-injection-style..." to confirm.**
- Journeys (real UI login, every menu page per role, no console/page errors, no 5xx, no horizontal overflow): all 8 roles pass at
  desktop 1280, tablet 768 and mobile 390. 150 screenshots per viewport in `test-results/evidence/{desktop,tablet,mobile}/<role>/`.
- `investment.verify` is now grantable (Investors module shipped); CLAUDE.md text saying "ungranted until Week 5" is stale.
- Not exercised on staging: real Razorpay (credentials pending), email delivery of magic links, inactivity-timeout wait, limiter 429.


| BRD ID | Requirement | Spec file / test area |
| :-- | :-- | :-- |
| FR-AUT-001 | Login with User ID + password, all 7 roles | auth.spec — per-role login; generic 401 for every failure type |
| FR-AUT-002 | Hashed, never shown; policy | auth.spec — password policy, temp password shown once, no secrets in audit |
| FR-AUT-003 | Forced change on first login / after reset | auth.spec (must-change blocks API + pages); users-roles.spec (reset) |
| FR-AUT-004 | Reset password, deactivate / reactivate | users-roles.spec — reset, status, live-session kill |
| FR-AUT-005 / SEC-10 | Inactivity timeout, logout, token expiry | auth.spec — logout + cookie replay; config-audit.spec — settings bounds |
| FR-AUT-006 | Lockout after N failures | auth.spec — lock, unlock (Super Admin only) |
| FR-AUT-007 / SEC-09 | Audit of logins, failures, mutations | config-audit.spec — audit log tests |
| FR-AUT-008 / OI-12, OI-13 | BLOCKED by design | auth.spec — asserts no signup / forgot-password route exists |
| FR-ROL-001..004, FR-SET-005 | Dynamic roles, permission grid | users-roles.spec — roles & permissions |
| FR-ROL-005 | Super Admin creates users | users-roles.spec — create user |
| FR-SET-007 | Gateway settings (no secrets exposed) | config-audit.spec |
| FR-SET-008 | Masters add / edit / deactivate | config-audit.spec — all 4 master types + ranks |
| SEC-03 | Permission on every API call | rbac-isolation.spec — role × area matrix (7 roles × 12 areas), menu vs page |
| SEC-04 | RLS / data isolation | rbac-isolation.spec — IDOR, PostgREST anon, customer own-rows |
| SEC-07 / SEC-08 | Secrets, validation | security.spec |
| SEC-11 | Login rate limiting | auth.spec (opt-in via `E2E_LOGIN_RATE_LIMIT_MAX`) |

Known unverified points to check on first run (code read, not yet proven):
- `PATCH /api/v1/users/:id` has no route-level last-Super-Admin / self-demotion guard; the test checks whether the database enforces it.
- Malformed JSON returns 400 (handler.ts), not 422; tests accept both.
