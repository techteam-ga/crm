// @vitest-environment node
import { describe, it } from "vitest";

/**
 * PENDING — real Supabase stack integration tests (need Docker: `npm run db:start && npm run db:reset`).
 * Nothing here runs or passes today; vitest reports these as TODO on purpose. They are a mandatory pre-staging /
 * pre-release gate (see supabase/README.md "Real-stack validation gate"). Do not convert to passing tests by mocking.
 */
describe("real Supabase — authentication (GoTrue + PostgREST + proxy)", () => {
  it.todo(
    "login: POST /api/v1/auth/login with a bootstrapped user sets Supabase cookies + the signed activity cookie",
  );
  it.todo(
    "login: wrong password / unknown User ID / locked / inactive all return the identical 401 body",
  );
  it.todo(
    "lockout: N wrong passwords against real GoTrue lock the account; correct password is then refused; lock expiry works",
  );
  it.todo(
    "direct GoTrue sign-in with a guessed email cannot bypass lockout (internal auth emails are random UUIDs)",
  );
  it.todo(
    "forced password change: GoTrue updateUser(password) + signOut(scope: others) behave as assumed",
  );
  it.todo(
    "admin: auth.admin.createUser / deleteUser / updateUserById(password, ban_duration) via the service-role key",
  );
  it.todo(
    "deactivated user: banned Auth account cannot refresh a session; profile.status check denies existing JWTs",
  );
  it.todo(
    "proxy: expired activity cookie -> redirect/401, signOut clears cookies, auth.session_expired is audited",
  );
  it.todo(
    "PostgREST: rpc_* functions accept explicit null arguments (p_actor/p_ip/p_meta) and are denied to anon/authenticated",
  );
  it.todo(
    "PostgREST: user-JWT queries (users/roles/role_permissions/settings/audit_logs) return exactly what the RLS policies allow",
  );
  it.todo(
    "RLS + role-authority suite from tests/db re-run against the real roles/default privileges (PG 17)",
  );
  it.todo(
    "concurrency: parallel failed logins serialise on the row lock (no race past the threshold)",
  );
  it.todo(
    "concurrency: two Super Admins deactivating each other simultaneously leaves exactly one active",
  );
  it.todo(
    "confirm hosted Auth settings match supabase/config.toml (signup disabled, password policy 8+ letters/digits)",
  );
});

describe("real Supabase — projects & plots (Week 2 / Milestone 5)", () => {
  it.todo(
    "PostgREST: project_plot_status_counts (security_invoker view) returns only what each role's RLS allows (Customer: nothing)",
  );
  it.todo(
    "PostgREST: an authenticated user cannot set the GUC app.plot_status_via (no exposed set_config path), so only manual Available<->Blocked changes are possible",
  );
  it.todo(
    "PostgREST: direct PATCH of plots.status to reserved/booked/sold/cancelled is refused with the trigger error for every role incl. Super Admin",
  );
  it.todo(
    "PostgREST: plots/projects writes by a View-only JWT return 403/0 rows exactly as in tests/db/projects-plots.test.ts",
  );
  it.todo(
    "concurrency: parallel inserts of the same plot_no in one project -> exactly one succeeds (unique index), the rest get DUPLICATE_PLOT",
  );
  it.todo(
    "max_rows paging: a project with > 1000 plots returns all plots through /projects/{id}/layout and the list (supabase config.toml [api] max_rows)",
  );
  it.todo(
    "delete project: FK restrict behaves identically on PG 17 (empty project deletes, project with plots -> PROJECT_HAS_PLOTS)",
  );
  it.todo(
    "audit: projects.created|updated|deleted and plots.created|updated rows appear via the real PostgREST path with the JWT actor",
  );
  it.todo(
    "browser journeys (Playwright, REAL_SUPABASE_E2E=1): add project, add plot, block/unblock, layout filter + details, status board, as Super Admin / Sales Admin / Advisor (view-only) / Customer (no access)",
  );
});

describe("real Supabase — customers & KYC / Storage (Week 2 / Milestone 6). Mocked storage tests do NOT prove any of this", () => {
  it.todo(
    "migration creates the kyc-documents bucket on the real Storage schema with public=false, file_size_limit 5 MiB and the MIME allowlist (and re-running it keeps it private)",
  );
  it.todo(
    "anon and authenticated JWTs cannot list, read, upload or delete objects in kyc-documents (storage.objects default deny; no policies)",
  );
  it.todo(
    "a public/unsigned URL for a kyc-documents object returns 400/404 (bucket is not public)",
  );
  it.todo(
    "upload through POST /api/v1/customers/{id}/documents stores the object at customers/<customer>/<uuid>.<ext> with the verified content type and writes exactly one metadata row",
  );
  it.todo(
    "a signed URL from GET .../documents/{docId}/access downloads the file, expires after ~60 s, and cannot be reused for another object",
  );
  it.todo(
    "createSignedUrl for a missing object returns an error (mapped to 404 FILE_UNAVAILABLE) rather than a usable URL",
  );
  it.todo(
    "bucket limits are enforced by Storage itself: a > 5 MiB or non-allowlisted MIME upload is rejected even if the application check were bypassed",
  );
  it.todo(
    "compensation: force the metadata insert to fail after a real upload (e.g. revoke INSERT) and confirm the object is deleted; confirm behaviour when remove() fails (orphan logged)",
  );
  it.todo(
    "cross-customer IDOR through the real PostgREST path: JWT of Customer A cannot read Customer B's customers/nominees/customer_documents/customer_kyc_summary rows (customer_kyc_summary is a security_invoker view)",
  );
  it.todo(
    "a customer-panel login linked via PUT /customers/{id}/login-user sees only its own record through the real session + RLS; unlinking removes access",
  );
  it.todo(
    "direct PostgREST insert into customer_documents with a forged storage_path / foreign customer prefix is refused by the CHECK constraint on the real database",
  );
  it.todo(
    "customer_documents.accessed audit rows are written through the real service-role RPC and contain no URL or key",
  );
  it.todo(
    "PostgREST `or(...)` customer search with quoted wildcard values behaves as in the unit/PGlite expectations (names containing dots, @, spaces)",
  );
  it.todo(
    "multipart upload limits through the real hosting runtime (body size limits, missing Content-Length behaviour)",
  );
  it.todo(
    "browser journeys (Playwright, REAL_SUPABASE_E2E=1): add customer, edit, nominee, document-type-not-configured state, upload, view link, cross-role access",
  );
});
