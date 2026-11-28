# Week 1 — Exit Report (Setup & Access Core)

Date: 2026-10-03 · Scope: SRS v1.2 FR-AUT-001..008, FR-ROL-001..005, FR-SET-005, FR-SET-008 + Plan §4.1 deliverables.

| | |
|---|---|
| **CODE COMPLETE** | **YES** — everything buildable in Week 1 is built, except items that are blocked on a client decision (listed below) |
| **VALIDATED ON REAL SUPABASE** | **NO** — the real-stack gate (`REAL_SUPABASE_VALIDATION.md`) has **not** been run and **not** passed. Docker was unavailable on the development machine. |
| Ready for client demo (look + login/roles) | After the real-stack gate passes and the client supplies logo assets |
| Ready to start Week 2 | Technically yes; see "Readiness" for the conditions |

## 1. Implemented Week-1 scope
Project foundation (Next.js 16 App Router, TypeScript strict, Tailwind v4, ESLint/Prettier, CI workflow, Vitest, Playwright) · Emerald Luxury design system and responsive shell (sidebar, drawer, top bar) · login by User ID · forced first-login password change · logout · inactivity timeout · failed-login tracking and temporary lock · Super Admin password reset, deactivate/reactivate, unlock · active-user and active-role enforcement · dynamic roles with module View/Add/Edit/Delete, data scope and special-action grants · "cannot grant what you do not hold" delegation rule · users management · masters · security settings screen · audit log · role-panel landing and permission-driven navigation · database foundation with RLS.

## 2. Requirement coverage (detail: `WEEK_1_REQUIREMENT_TRACEABILITY.md`)
| Result | Requirements |
|---|---|
| IMPLEMENTED (pending real-stack validation) | AUT-001, 002, 003, 004, 005, 006, 007 · ROL-001, 002, 004, 005 · SET-005 |
| PARTIAL | **ROL-003** (data-scope foundation only; no hierarchy/downline — Week 4) · **SET-008** (ranks view-only; payment-mode/payment-type/document-type lists empty pending client values) |
| BLOCKED — CLIENT DECISION | **AUT-008** (Open Item 12 — associate registration approval; not implemented) |

## 3. Test counts (all executed on this machine unless stated)
| Layer | Result |
|---|---|
| Unit (`tests/unit`) | 59 passed |
| PGlite database / flow / role-matrix (`tests/db`) | 397 passed — schema 26, access 52, escalation 27, auth 34, login-flow 40, masters 11, role-matrix 206, generated-types 1 |
| **Vitest total** | **456 passed, 14 TODO** (the TODOs are the pending real-stack integration tests; they are not passes) |
| Playwright (dev server, desktop + tablet + mobile) | **129 passed, 39 skipped** (skips: real-stack journeys needing Supabase, and device-specific scenarios) |
| Playwright (production build, desktop) | 4 passed (QA routes unreachable; hardening headers present) |
| Real Supabase stack | **0 run** |

Validation commands on the final tree: `npm run lint` clean · `npm run typecheck` clean · `npm test` 456 passed / 14 todo · `npm run build` passes · `npm run format:check` clean · `npm audit --omit=dev` 0 vulnerabilities.

**PGlite is not the real stack.** It runs the real migrations on PostgreSQL 18 behind a test-only shim; Supabase Auth is a fake. It does not prove GoTrue, PostgREST, live cookies/proxy behaviour, PG 17 differences, real default privileges or true concurrency.

## 4. Security controls in place
- **Authentication:** credentials only in Supabase Auth; User-ID login via a random internal email; one generic failure response for every failure mode; lockout counted in one row-locked SQL transaction with configurable limits; inactive user/role refused before Auth is contacted.
- **Session:** `HttpOnly` Supabase cookies (forced) + signed inactivity cookie; server enforces expiry; proxy and every page/API re-validate.
- **Authorization:** every API checks session → active user/role → forced-password-change gate → module/action permission → zod validation; pages use `requirePageSession`; database is the second wall (RLS default deny, `anon` has no privileges, `SECURITY DEFINER` helpers with pinned `search_path`).
- **Delegation safety:** non-Super-Admins cannot grant modules, scopes or actions they lack, cannot manage stronger roles or admin-panel roles, cannot assign/modify Super Admin accounts, cannot change their own role/status. Last active Super Admin protected for every caller (advisory-locked trigger).
- **Audit:** append-only (privileges + triggers, including for the service role); explicit auth events with frozen names; credential-looking metadata rejected.
- **Input/output:** zod allow-lists (no mass assignment), named RPCs only (no SQL strings), no raw-HTML rendering, same-origin enforcement on mutations, no open-redirect parameters, query filters sanitised.
- **Secrets:** service-role key and session secret read only in `src/server/env.ts`, never in client-reachable code (lint rule + tests); temporary passwords shown once, never persisted or logged.
- **Hardening:** production security headers; QA routes (`/dev-preview`, `/design-system`) return 404 in production and are bounced by the proxy.

### Security review (Milestone 4)
| Area | Finding | Action |
|---|---|---|
| Ranks writable by any `masters` editor through the API | could enter unconfirmed percentages | **Fixed:** migration `…ranks_read_only_week1` (+ tests) |
| Session cookies readable by JavaScript | token theft via XSS | **Fixed:** forced `HttpOnly` |
| No security headers | clickjacking/sniffing | **Fixed:** production headers (`next.config.ts`) |
| No login throttling | brute force / audit growth | **Mitigated for development only:** abstraction + in-memory limiter (W1-14, see §6) |
| Accessibility defects | low-contrast coloured text, unassociated errors, drawer/menu semantics, hidden table actions on tablet/mobile | **Fixed** (see §5) |
| Authorization bypass, privilege escalation, inactive user/role bypass, forced-password-change bypass, user enumeration, CSRF, open redirects, XSS, SQL/RPC misuse, mass assignment, audit mutation, service-role leakage, secret/password logging | reviewed | no further defects found; each covered by tests (`escalation`, `role-matrix`, `login-flow`, `security-hardening`, `access`) |

## 5. UI / accessibility
Screens: Login · Change Password · Dashboard (role landing placeholder) · Users · Roles & Permissions (matrix dialog) · Masters (Ranks, Payment Modes, Payment Types, Customer Sources, Document Types) · Security Settings · Audit Log · Design System (dev only).
Visual QA done with real Chrome at 1280 / 768 / 390 px (screens, dialogs, drawer) and enforced by Playwright (one `h1`, no horizontal page overflow, named controls, table actions reachable). Defects found and fixed: hidden action columns on tablet/mobile (Users, Roles, Masters, Audit), `sr-only` labels widening the page, mid-word wrapping of audit actions. Accessibility: field errors/hints linked with `aria-describedby`, `aria-invalid`; darker text shades for tinted badges/alerts (derived, ≥ 4.5:1); gold focus ring on the dark sidebar; modal drawer with Escape and focus return; skip link; table captions; `h2` card headings; loading and error boundaries; native `<dialog>` for modals. The official logo remains a replaceable text wordmark.

## 6. Known limitations
- **Not validated on the real Supabase stack** (gate not run).
- **W1-14 rate limiting is a production/staging infrastructure item.** Only a development-grade, in-memory, per-process limiter exists; it is not distributed and resets on restart. No provider has been chosen. Unknown-ID login attempts are audited, so without real rate limiting the audit log can be filled by an attacker.
- Timing: locked/inactive accounts skip the Auth call, so response time can differ slightly.
- Direct PostgREST calls by a user holding `settings_users.edit` can change a user's status without the explicit `users.deactivated` event or the Auth ban (the profile check still blocks the user, and the trigger audit row `users.updated` is written).
- No Content-Security-Policy (hosting-dependent). Next.js default favicon is still present (not branding). Hosted Auth settings must be matched manually to `config.toml`.
- Settings cache is per instance (30 s). Reset does not revoke the target's open sessions (the forced password change blocks them).
- Audit log has no export or retention (W1-12). Real-stack Playwright journeys exist but have never run.
- Next.js dev appended its own agent-rules block to `CLAUDE.md`.

## 7. Blocked requirements
**FR-AUT-008** (Open Item 12). Also not built by explicit decision: self-service password recovery (Open Item 13), native app/PWA (Open Item 11), Messages/Communication (Open Item 10).

## 8. Client decisions required
See `CLIENT_DECISIONS_REQUIRED.md`. Highest priority: Open Items 11/12/13, the **lockout duration (15 min is only a temporary development default)**, User ID format, temporary-password policy, payment-mode / payment-type / document-type values, official logo/assets, signed SRS and user list.

## 9. Real Supabase validation still required
Yes — mandatory before staging. Steps and sign-off sheet: `REAL_SUPABASE_VALIDATION.md` (status: NOT RUN).

## 10. Readiness for Week 2 (Projects, Plots, Customers, Bookings)
- Foundation available: roles/permissions, `data_scope` helpers (`own` works; `self_downline` fails closed), masters (customer sources, document types), audit trail, protected-route and RLS patterns, test harness.
- Conditions: (1) run the real-stack gate — strongly recommended **before** Week 2 builds more tables on an unverified base; (2) Week 2 needs the **document-type** list (KYC) and Open Item 10 (follow-ups) from the client; (3) Week 2 adds Storage (private buckets, signed URLs) — also unvalidated; (4) decide the rate-limiting/hosting approach (OI-15) before public forms appear in Week 4.
- Nothing from Week 2+ has been started.
