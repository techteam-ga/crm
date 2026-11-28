// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelWorld, type Q, type World } from "./cancel-support";

/**
 * Phase 5 (G14 + G15) on PGlite: the Reports module grants per role, the source data a report reads is isolated per role by RLS (reports never use the
 * service role), and the Online Payments reconcile / Test Connection audit functions. Fixture / local database only: NOT actual-account UAT.
 */
let w: World;
let txId: string;
beforeAll(async () => {
  w = await cancelWorld();
  // money to report on: one completed cancellation (payment + refund)
  const { c } = await w.completedCase(1000, 100);
  await w.asSA((q) => w.refund(q, c.id, "300.00", { ref: "NEFT-1" }));
  const bk = await w.booking("booked", "full");
  const o = await w.gatewayOrder(bk.id, 100);
  txId = o.id;
  await w.db.query("update pg_transactions set status = 'pending' where id = $1", [txId]);
});
afterAll(async () => {
  await w.db.close();
});

const ROLES = ["Super Admin", "Management", "Accounts", "Sales Admin", "Property Advisor", "Customer", "Investor"];
const grants = async (role: string) =>
  (
    await w.all(
      "select a.action_key from role_action_grants a join roles r on r.id = a.role_id where r.name = $1 and a.action_key like 'report.%' order by 1",
      [role],
    )
  ).map((r) => r.action_key as string);

describe("module, actions and default grants", () => {
  it("reports is released and the three report actions exist", async () => {
    expect(await w.one("select released from permission_modules where key = 'reports'")).toMatchObject({ released: true });
    expect(
      (await w.all("select key from permission_actions where key like 'report.%' order by 1")).map((r) => r.key),
    ).toEqual(["report.financial", "report.payout", "report.sales"]);
  });
  it("default action grants: Management all, Accounts financial + payout, Sales Admin sales, everyone else none", async () => {
    expect(await grants("Management")).toEqual(["report.financial", "report.payout", "report.sales"]);
    expect(await grants("Accounts")).toEqual(["report.financial", "report.payout"]);
    expect(await grants("Sales Admin")).toEqual(["report.sales"]);
    for (const r of ["Property Advisor", "Customer", "Investor"]) expect(await grants(r)).toEqual([]);
  });
  it("reports.view is granted to Management, Accounts and Sales Admin (view only for the last two), and to nobody else", async () => {
    const rows = await w.all(
      "select r.name, p.can_view, p.can_add, p.can_edit, p.can_delete, p.data_scope from role_permissions p join roles r on r.id = p.role_id where p.module_key = 'reports' order by 1",
    );
    expect(rows.map((r) => r.name)).toEqual(["Accounts", "Management", "Sales Admin"]);
    const acc = rows.find((r) => r.name === "Accounts");
    expect(acc).toMatchObject({ can_view: true, can_add: false, can_edit: false, can_delete: false, data_scope: "all" });
  });
  it.each(ROLES)("app.has_action resolves the same for %s through the database", async (role) => {
    const r = await w.asRole(role, (q) =>
      q("select app.has_action('report.financial') f, app.has_action('report.payout') p, app.has_action('report.sales') s"),
    );
    const want = {
      "Super Admin": [true, true, true],
      Management: [true, true, true],
      Accounts: [true, true, false],
      "Sales Admin": [false, false, true],
      "Property Advisor": [false, false, false],
      Customer: [false, false, false],
      Investor: [false, false, false],
    }[role];
    expect([r.rows[0].f, r.rows[0].p, r.rows[0].s]).toEqual(want);
  });
});

describe("report source data is isolated per role (RLS, no service role)", () => {
  const n = (role: string, table: string) =>
    w.asRole(role, (q) => q(`select count(*)::int n from ${table}`)).then((r) => Number(r.rows[0].n));
  it("Super Admin, Accounts and Management read payments; Advisor, Customer (unlinked) and Investor read none", async () => {
    expect(await n("Super Admin", "payments")).toBeGreaterThan(0);
    expect(await n("Accounts", "payments")).toBeGreaterThan(0);
    expect(await n("Management", "payments")).toBeGreaterThan(0);
    for (const r of ["Property Advisor", "Customer", "Investor"]) expect(await n(r, "payments")).toBe(0);
  });
  it("the Outstanding view needs accounts.view: staff with it see bookings, the Advisor / Customer / Investor see none", async () => {
    expect(await n("Super Admin", "booking_outstanding")).toBeGreaterThan(0);
    expect(await n("Accounts", "booking_outstanding")).toBeGreaterThan(0);
    for (const r of ["Property Advisor", "Customer", "Investor"]) expect(await n(r, "booking_outstanding")).toBe(0);
  });
  it("refunds are visible to Super Admin / Accounts only", async () => {
    expect(await n("Super Admin", "refund_payments")).toBeGreaterThan(0);
    expect(await n("Accounts", "refund_payments")).toBeGreaterThan(0);
    for (const r of ["Property Advisor", "Customer", "Investor"]) expect(await n(r, "refund_payments")).toBe(0);
  });
  it("payouts are not readable by Customer / Investor and an unlinked Advisor", async () => {
    for (const r of ["Customer", "Investor", "Property Advisor"]) expect(await n(r, "payouts")).toBe(0);
    await expect(w.asRole("Super Admin", (q) => q("select count(*) from payouts"))).resolves.toBeDefined();
  });
  it("anonymous cannot read any report source", async () => {
    for (const t of ["payments", "booking_outstanding", "payouts", "refund_payments", "project_expenses", "booking_emi_amounts"]) {
      await expect(w.db.exec(`set role anon; select * from ${t}; reset role;`)).rejects.toThrow();
      await w.db.exec("reset role");
    }
  });
});

describe("Online Payments reconcile (PGW-005)", () => {
  const reconcile = (role: string, id: string, note: string, commit = false) =>
    w.asRole(role, (q) => q("select public.rpc_reconcile_pg_transaction($1,$2) r", [id, note]).then((r) => r.rows[0].r as { id: string; status: string }), { commit });
  const denied = (role: string, id = txId) =>
    expect(reconcile(role, id, "Matches settlement")).rejects.toThrow(/not allowed to reconcile/);

  it("only a holder of payment.reconcile can reconcile: Management, Sales Admin, Advisor, Customer and Investor are refused", async () => {
    for (const r of ["Management", "Sales Admin", "Property Advisor", "Customer", "Investor"]) await denied(r);
  });
  it("anonymous cannot execute it", async () => {
    await expect(
      w.db.exec(`set role anon; select public.rpc_reconcile_pg_transaction('${txId}', 'note here'); reset role;`),
    ).rejects.toThrow();
    await w.db.exec("reset role");
  });
  it("validates the note, the transaction and the state", async () => {
    await expect(reconcile("Accounts", txId, "ab")).rejects.toThrow(/3 to 500/);
    await expect(reconcile("Accounts", randomUUID(), "Matches settlement")).rejects.toThrow(/not found/);
  });
  it("a 'created' (never attempted) order cannot be reconciled", async () => {
    const bk = await w.booking("booked", "full");
    const o = await w.gatewayOrder(bk.id, 50);
    await expect(reconcile("Accounts", o.id, "Matches settlement")).rejects.toThrow(/not been attempted/);
  });
  it("Accounts reconciles once: row written, audited, status and money unchanged, second attempt is a conflict", async () => {
    const before = await w.moneyFingerprint();
    const r = await reconcile("Accounts", txId, "  Matches settlement of 12 Oct  ", true);
    expect(r.status).toBe("pending");
    expect(await w.moneyFingerprint()).toEqual(before);
    expect(await w.one("select status from pg_transactions where id = $1", [txId])).toMatchObject({ status: "pending" });
    expect(await w.one("select note from pg_reconciliations where pg_transaction_id = $1", [txId])).toMatchObject({
      note: "Matches settlement of 12 Oct",
    });
    const a = await w.one("select count(*)::int n from audit_logs where action = 'pg.reconciled' and entity_id = $1", [txId]);
    expect(a.n).toBe(1);
    await expect(reconcile("Accounts", txId, "Again please")).rejects.toThrow(/already reconciled/);
  });
  it("the reconciliation row is append-only and cannot be written directly", async () => {
    await expect(w.asRole("Super Admin", (q) => q("update pg_reconciliations set note = 'changed it'"))).rejects.toThrow();
    await expect(w.asRole("Super Admin", (q) => q("delete from pg_reconciliations"))).rejects.toThrow();
    await expect(
      w.asRole("Accounts", (q) =>
        q("insert into pg_reconciliations (pg_transaction_id, note, status_at_time, reconciled_by) values ($1,'forged note','success',$2)", [txId, w.ids["Accounts"]]),
      ),
    ).rejects.toThrow();
  });
  it("reconciliations are readable by Accounts / Super Admin / Management and not by Advisor, Customer or Investor", async () => {
    const n = (role: string) =>
      w.asRole(role, (q: Q) => q("select count(*)::int n from pg_reconciliations")).then((r) => Number(r.rows[0].n));
    for (const r of ["Super Admin", "Accounts", "Management"]) expect(await n(r)).toBe(1);
    for (const r of ["Property Advisor", "Customer", "Investor"]) expect(await n(r)).toBe(0);
  });
});

describe("audit actions", () => {
  it("registers pg.reconciled and gateway.connection_tested, and the report export name is accepted", async () => {
    const have = (await w.all("select action from app.audit_actions")).map((r) => r.action);
    expect(have).toEqual(expect.arrayContaining(["pg.reconciled", "gateway.connection_tested", "export.generated"]));
    await w.svc((q) =>
      q("select public.rpc_audit_export($1,'report_collection','xlsx',3,null,'ua')", [w.ids["Accounts"]]),
    );
    expect(await w.one("select count(*)::int n from audit_logs where action = 'export.generated' and entity_id = 'report_collection'")).toMatchObject({ n: 1 });
  });
  it("Test Connection is audited by the service role only and records adapter + outcome (no credential)", async () => {
    await w.svc((q) => q("select public.rpc_audit_gateway_test($1,'fake',true,null,'ua')", [w.ids["Super Admin"]]));
    const row = await w.one("select outcome, after from audit_logs where action = 'gateway.connection_tested'");
    expect(row.outcome).toBe("success");
    expect(row.after).toEqual({ ok: true, adapter: "fake" });
    await expect(
      w.asRole("Super Admin", (q) => q("select public.rpc_audit_gateway_test($1,'fake',true,null,'ua')", [w.ids["Super Admin"]])),
    ).rejects.toThrow();
    await expect(w.svc((q) => q("select public.rpc_audit_gateway_test($1,'stripe',true,null,'ua')", [w.ids["Super Admin"]]))).rejects.toThrow(/bad adapter/);
  });
});
