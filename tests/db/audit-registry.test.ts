// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./helpers";

/** Phase 0 / B5: the audit-action registry replaces the repeated write_audit allow-list. Nothing previously allowed may be lost. */
const PREVIOUSLY_ALLOWED = [
  "auth.login_success", "auth.login_failed", "auth.logout", "auth.password_changed", "auth.password_reset",
  "auth.account_locked", "auth.account_unlocked", "auth.session_expired",
  "users.deactivated", "users.reactivated",
  "customer_documents.accessed",
  "receipts.accessed",
  "emi.status_changed", "emi.red_requested", "emi.daily_check_completed",
  "pg.status_changed", "pg.payment_posted", "pg.rechecked",
  "cancellation.executed",
  "cancellation.refund_recorded",
];

let db: PGlite;
beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => {
  await db.close();
});

const write = (action: string, meta: string | null = null) =>
  db.query("select app.write_audit($1, null, 'tester', 'success', 'x', '1', $2::jsonb, null, 'ua')", [action, meta]);

describe("app.write_audit with the registry", () => {
  it.each(PREVIOUSLY_ALLOWED)("still accepts %s", async (a) => {
    await expect(write(a)).resolves.toBeDefined();
  });
  it("registry holds the previous set plus export.generated plus the later (Phase 2+) additions, nothing removed", async () => {
    const r = await db.query<{ action: string }>("select action from app.audit_actions order by 1");
    const have = r.rows.map((x) => x.action);
    for (const a of [...PREVIOUSLY_ALLOWED, "export.generated"]) expect(have).toContain(a);
    expect(have).toEqual(expect.arrayContaining(["expense.voided", "payment.reversed"]));
  });
  it("rejects an unknown action, a bad outcome and credential-bearing metadata", async () => {
    await expect(write("made.up_action")).rejects.toThrow(/unsupported audit action/);
    await expect(
      db.query("select app.write_audit('auth.logout', null, 't', 'maybe', 'x', '1', null, null, null)"),
    ).rejects.toThrow(/bad audit outcome/);
    await expect(write("auth.logout", '{"password":"x"}')).rejects.toThrow(/credentials/);
  });
  it("a new action becomes valid by inserting one registry row (no function redefinition)", async () => {
    await expect(write("future.thing_done")).rejects.toThrow();
    await db.exec("insert into app.audit_actions (action) values ('future.thing_done')");
    await expect(write("future.thing_done")).resolves.toBeDefined();
  });
  it("registry has RLS on and is unreachable for authenticated / anon", async () => {
    const r = await db.query<{ relrowsecurity: boolean }>(
      "select relrowsecurity from pg_class where oid = 'app.audit_actions'::regclass",
    );
    expect(r.rows[0].relrowsecurity).toBe(true);
    for (const role of ["authenticated", "anon"]) {
      await db.exec(`set role ${role}`);
      await expect(db.query("select * from app.audit_actions")).rejects.toThrow();
      await db.exec("reset role");
    }
  });
});

describe("rpc_audit_export", () => {
  it("writes an export.generated row and is service_role only", async () => {
    await db.query("select public.rpc_audit_export(null, 'payments', 'xlsx', 12, null, 'ua')");
    const r = await db.query<{ n: number }>(
      "select count(*)::int n from audit_logs where action='export.generated' and after->>'rows'='12'",
    );
    expect(r.rows[0].n).toBe(1);
    await db.exec("set role authenticated");
    await expect(db.query("select public.rpc_audit_export(null, 'payments', 'xlsx', 1, null, null)")).rejects.toThrow();
    await db.exec("reset role");
    await expect(db.query("select public.rpc_audit_export(null, 'Bad Name', 'xlsx', 1, null, null)")).rejects.toThrow(/bad export/);
  });
});
