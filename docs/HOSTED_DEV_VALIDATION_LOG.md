# Hosted DEV project — post-migration validation log

Date: 2026-10-04 · Project: hosted Supabase **DEV** (linked via CLI, no Docker) · PostgreSQL 17.11, PostgREST v14.18, GoTrue v2.197.0, Storage v1.77.5.
This log records **manual, read-only verification** performed with the Supabase CLI (`db query --linked`, `db advisors --linked`) and read-only HTTP calls. It is **NOT** the real-stack validation gate: none of the automated tests in `tests/integration/real-stack.todo.test.ts` has been executed, and nothing here is counted as a passed test. `docs/REAL_SUPABASE_VALIDATION.md` remains NOT PASSED.

> **Scope note (2026-10-06):** this log describes only the first 12 migrations (Weeks 1–2) as of 2026-10-04. Hosted DEV now has 26 migrations; the later validations are recorded in `WEEK_3D_LOCAL.md`, `WEEK_3E_GATEWAY_LOCAL.md` and `WEEK_3F_LOCAL.md`, and the current state in `WEEK_3_CLOSURE_REGISTER.md`.

## What was applied
- 12 migrations pushed by the user (`supabase db push --linked`); remote history = local (20261002100000 … 20261011100000).
- `supabase/seed.sql` applied once with `supabase db query --linked -f supabase/seed.sql` (Management API, Docker-free, no DB password). Idempotent (`on conflict do nothing`).

## Verified (read-only)
| Check | Result |
|---|---|
| 17 expected application tables exist, no unexpected tables | OK |
| RLS enabled on all 17 | OK (policies: SELECT-only where no writes are intended; no DELETE policy on plots/customers/documents) |
| Views `customer_kyc_summary`, `project_plot_status_counts` | OK, `security_invoker=true` |
| Functions: `app` 29 / `public` 12; every SECURITY DEFINER function pins `search_path` | OK |
| `anon` table privileges | none; anon `GET` on every table/view and `POST` on rpc_* → HTTP 401 / 42501 |
| `rpc_auth_*` and `rpc_audit_document_access` | service_role only |
| `app` schema | not exposed by PostgREST (`PGRST106`); anon has no USAGE |
| `audit_logs` privileges for service_role | INSERT/SELECT/REFERENCES/TRIGGER only (no UPDATE/DELETE/TRUNCATE); append-only triggers present |
| Triggers | all expected guard/audit/stamp/touch triggers present |
| `users.id → auth.users(id)` FK, `on delete restrict` | OK |
| `citext`/`pgcrypto` in `extensions` | OK |
| Storage bucket `kyc-documents` (SQL **and** Storage API) | exists, `public=false`, `file_size_limit=5242880`, MIME = pdf/jpeg/png; only bucket in the project; 0 objects; `storage.objects` RLS on with **no policies**; unsigned/public object URL → 400; anon object list → `[]` (bucket empty, so this alone is not proof — re-test after the first real upload) |
| Seed content | permission_modules 17, permission_actions 6, roles 7 (one protected system role), role_permissions 45, role_action_grants 5, ranks 9 (all % / review periods NULL), master_types 4, master_items 5 (customer sources only), settings 4 (`security.lockout_minutes` = 15, `is_placeholder = true`); identical counts to the PGlite run |
| Business tables after seed | users, projects, plots, customers, nominees, documents, audit_logs, auth.users all **0** |
| Empty masters | payment_mode, payment_type, document_type = 0 items |
| Plot status rules | exactly available⇄blocked (manual) |

## Findings
1. **Public signup is ENABLED** on the hosted project (`/auth/v1/settings` → `disable_signup: false`). Must be disabled manually before creating any user (the app never uses self-signup; Open Item 12/13 unresolved).
2. **Hosted password policy cannot be read remotely**; must be set manually (min 8, letters + digits) to match `supabase/config.toml`.
3. Security advisor: 4 WARN `authenticated_security_definer_function_executable` for `rpc_assignable_roles`, `rpc_replace_role_permissions`, `rpc_set_user_status`, `rpc_update_security_settings` — **intentional** (each re-checks permission inside; anon cannot call them). No ERROR-level findings.
4. Trigger functions in `app` are executable by PUBLIC (default) — harmless (they only run as triggers; `app` is not exposed and anon has no schema USAGE). Optional hardening: revoke in a later migration.
5. **Unverified risk:** the internal Auth email domain `@users.signature.invalid` may be rejected by hosted GoTrue. It will be exercised by the first bootstrap run.
6. **Test-data permanence:** customers, plots, documents and audit rows cannot be deleted by design; tests that create them in this DEV project leave permanent rows (use obvious `ZZ-TEST` names, or a separate throwaway project).

## 2026-10-06 — Week 4 / 4A associates foundation (migration 27)
`20270124100000_associates_foundation.sql` pushed alone (dry run first); hosted 26 → 27, aligned with local. Only existing-row change: `permission_modules.associates.released` → true; 0 existing definitions changed. Rolled-back role simulation for every role, live Super Admin / anonymous checks, true multi-connection concurrency for Associate Code allocation (52 simultaneous creations; 6 backend PIDs and row-lock waits observed) and for login linking (exactly one link per race), Week 1–3 integrity re-checked (all invariants 0, finance counts unchanged). Permanent ZZ-TEST fixtures DEV-ASC-000001…000061 and two inactive DEV advisor logins. Full report: `WEEK_4A_ASSOCIATES.md` § "Hosted DEV validation". **4A HOSTED DEV VERIFIED. Actual-account UAT still OPEN.**
