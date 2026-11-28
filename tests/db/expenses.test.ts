// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 3 / Sub-milestone 3F-A1 — Project Expenses foundation: ADD + LIST + VIEW only (FR-ACC-001, Table 14 P32, Table 20).
 * PGlite + shim: proves SQL, constraints, triggers, RLS, grants, idempotency and isolation from customer money. Not the real stack; one
 * connection. Expense heads below are TEST-ONLY: production keeps the expense_head master EMPTY (CD-16b). The role grants are PROVISIONAL
 * (CD-16d). Nothing here decides CD-2 (price/outstanding), CD-9 (penalty) or CD-16a (edit/delete lifecycle): edit/delete do NOT exist.
 */
let db: PGlite;
const ids: Record<string, string> = {};
let projA: string;
let projB: string;
let headX: string; // active expense_head
let headY: string; // active expense_head
let headOff: string; // inactive expense_head
let notHead: string; // an ACTIVE item of ANOTHER master type
let booking: string;
let cust: string;
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";

type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const add = (
  q: Q,
  o: Partial<{ project: string; head: string; amount: unknown; key: string }> = {},
) =>
  q("select public.rpc_add_project_expense($1,$2,$3,$4) r", [
    o.project ?? projA,
    o.head ?? headX,
    o.amount === undefined ? 1250.5 : o.amount,
    o.key ?? randomUUID(),
  ]).then((r) => r.rows[0].r as { id: string; replayed: boolean });
const asAcc = <T>(fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) =>
  asUser(db, ids["Accounts"], fn as never, c) as Promise<T>;
const asSA = <T>(fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) =>
  asUser(db, ids["Super Admin"], fn as never, c) as Promise<T>;
const asRole = <T>(role: string, fn: (q: Q) => Promise<T>) =>
  asUser(db, ids[role], fn as never) as Promise<T>;
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows[0] as Record<string, unknown>;
const all = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows as Record<string, unknown>[];
const count = async (t: string) => Number((await one(`select count(*)::int n from ${t}`)).n);
const denied = (
  role: "authenticated" | "anon",
  sub: string | null,
  sql: string,
  params: unknown[] = [],
) =>
  expectDbError(
    withRole(db, role, sub, (q) => q(sql, params)),
    /permission denied/,
  );

/** Everything that holds customer money or its derived views, as one comparable fingerprint. */
const moneyFingerprint = async () =>
  JSON.stringify(
    await Promise.all([
      one(
        "select count(*)::int n, coalesce(md5(string_agg(p::text, ',' order by id)), '') h from payments p",
      ),
      one(
        "select count(*)::int n, coalesce(md5(string_agg(p::text, ',' order by id)), '') h from ledger_entries p",
      ),
      one(
        "select count(*)::int n, coalesce(md5(string_agg(p::text, ',' order by id)), '') h from receipts p",
      ),
      one("select last_seq::text s from receipt_counters where series = 'default'"),
      one("select count(*)::int n from emi_allocations"),
      one("select count(*)::int n from pg_transactions"),
      one("select count(*)::int n from pg_webhook_events"),
      one(
        "select coalesce(md5(string_agg(p::text, ',' order by booking_id)), '') h from booking_payment_totals p",
      ),
      one(
        "select coalesce(md5(string_agg(p::text, ',' order by customer_id)), '') h from customer_ledger_totals p",
      ),
      one(
        "select coalesce(md5(string_agg(p::text, ',' order by id)), '') h from customer_ledger p",
      ),
    ]),
  );

beforeEach(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES) ids[r] = await createUser(db, { userId: login(r), role: r });
  projA = (
    await db.query<{ id: string }>("insert into projects (name) values ('Eco Vista') returning id")
  ).rows[0].id;
  projB = (
    await db.query<{ id: string }>(
      "insert into projects (name) values ('Green Meadows') returning id",
    )
  ).rows[0].id;
  const m = async (t: string, l: string, active = true) =>
    (
      await db.query<{ id: string }>(
        "insert into master_items (master_type, label, is_active) values ($1,$2,$3) returning id",
        [t, l, active],
      )
    ).rows[0].id;
  headX = await m("expense_head", "ZZ-TEST Head X");
  headY = await m("expense_head", "ZZ-TEST Head Y");
  headOff = await m("expense_head", "ZZ-TEST Head Off", false);
  notHead = await m("payment_type", "ZZ-TEST Payment Type");
  const mode = await m("payment_mode", "ZZ-TEST Mode");
  // a booking with one payment, so "expenses do not touch customer money" is compared against real financial history
  const src = (
    await db.query<{ id: string }>(
      "select id from master_items where master_type = 'customer_source' limit 1",
    )
  ).rows[0].id;
  cust = (
    await db.query<{ id: string }>(
      "insert into customers (name, source_id) values ('Asha Verma', $1) returning id",
      [src],
    )
  ).rows[0].id;
  const plot = (
    await db.query<{ id: string }>(
      "insert into plots (project_id, plot_no) values ($1,'P1') returning id",
      [projA],
    )
  ).rows[0].id;
  const sa = <T>(fn: (q: Q) => Promise<T>) =>
    asUser(db, ids["Sales Admin"], fn as never, { commit: true }) as Promise<T>;
  booking = await sa((q) =>
    q("select public.rpc_reserve_plot($1,$2) id", [plot, cust]).then((r) => r.rows[0].id as string),
  );
  await sa((q) => q("select public.rpc_confirm_booking($1, 2500, 0, 'full')", [booking]));
  await asAcc(
    (q) =>
      q("select public.rpc_record_payment($1,$2,1000.5,$3,$4,'T',$5,$6)", [
        booking,
        cust,
        notHead,
        mode,
        "2026-10-05",
        randomUUID(),
      ]),
    { commit: true },
  );
});
afterEach(async () => {
  await db.close();
});

describe("what the migration creates", () => {
  it("project_expenses has ONLY the SRS fields plus technical columns: no date, description, reference, payment mode, attachment, approval or lifecycle column", async () => {
    const cols = (
      await all(
        "select column_name c from information_schema.columns where table_name = 'project_expenses' order by ordinal_position",
      )
    ).map((r) => r.c);
    expect(cols).toEqual([
      "id",
      "project_id",
      "expense_head_id",
      "amount",
      "idempotency_key",
      "created_by",
      "created_at",
    ]);
  });
  it("money is NUMERIC(14,2); no floating-point money type anywhere in the new objects", async () => {
    const a = await one(
      "select numeric_precision p, numeric_scale s, data_type d from information_schema.columns where table_name = 'project_expenses' and column_name = 'amount'",
    );
    expect(a).toEqual({ p: 14, s: 2, d: "numeric" });
    const bad = await all(
      "select table_name t, column_name c from information_schema.columns where table_name in ('project_expenses','project_expense_totals') and data_type in ('real','double precision','money')",
    );
    expect(bad).toEqual([]);
  });
  it("adds the empty expense_head master type: NO production heads are seeded", async () => {
    expect(
      await one("select count(*)::int n from master_types where key = 'expense_head'"),
    ).toEqual({ n: 1 });
    const fresh = await freshDb();
    try {
      expect(
        (await fresh.query("select 1 from master_items where master_type = 'expense_head'")).rows,
      ).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
  it("releases the expenses module; PROVISIONAL grants: Accounts view+add, Management view; edit/delete granted to NO role; Super Admin implicit; nobody else", async () => {
    expect(
      (await one("select released from permission_modules where key = 'expenses'")).released,
    ).toBe(true);
    const g = await all(
      "select r.name, rp.can_view v, rp.can_add a, rp.can_edit e, rp.can_delete d, rp.data_scope s from role_permissions rp join roles r on r.id = rp.role_id where rp.module_key = 'expenses' order by r.name",
    );
    expect(g).toEqual([
      { name: "Accounts", v: true, a: true, e: false, d: false, s: "all" },
      { name: "Management", v: true, a: false, e: false, d: false, s: "all" },
    ]);
  });
  it("contains no price, outstanding, billed, balance or penalty object", async () => {
    const t = await all(
      "select column_name c from information_schema.columns where table_name in ('project_expenses','project_expense_totals') and column_name ~* 'price|outstanding|billed|balance|penalt|pending'",
    );
    expect(t).toEqual([]);
  });
});

describe("expense creation (the one authorised path)", () => {
  it("Accounts and Super Admin add an expense: exact amount, creator, audit; returns replayed=false", async () => {
    const r1 = await asAcc((q) => add(q, { amount: 1250.5 }), { commit: true });
    const r2 = await asSA(
      (q) => add(q, { project: projB, head: headY, amount: "99999999999.99" }),
      { commit: true },
    );
    expect(r1.replayed).toBe(false);
    expect(r2.replayed).toBe(false);
    expect(
      await one(
        "select project_id, expense_head_id, amount::text a, created_by from project_expenses where id = $1",
        [r1.id],
      ),
    ).toEqual({
      project_id: projA,
      expense_head_id: headX,
      a: "1250.50",
      created_by: ids["Accounts"],
    });
    expect(
      (await one("select amount::text a from project_expenses where id = $1", [r2.id])).a,
    ).toBe("99999999999.99");
  });
  it("rejects zero, negative, null and a missing key", async () => {
    for (const amount of [0, -1, -0.01, null])
      await expect(
        asAcc((q) => add(q, { amount })),
        String(amount),
      ).rejects.toThrow(/greater than zero/);
    await expect(
      asAcc((q) => q("select public.rpc_add_project_expense($1,$2,5,null)", [projA, headX])),
    ).rejects.toThrow(/request key is required/);
    expect(await count("project_expenses")).toBe(0);
  });
  it("rejects more than 2 decimal places instead of rounding, and values beyond NUMERIC(14,2)", async () => {
    for (const amount of [10.123, 0.001, "5.555", "1.005"])
      await expect(
        asAcc((q) => add(q, { amount })),
        String(amount),
      ).rejects.toThrow(/at most 2 decimal/);
    await expect(asAcc((q) => add(q, { amount: "1000000000000.00" }))).rejects.toThrow(/too large/);
    expect(await count("project_expenses")).toBe(0);
  });
  it("rejects an unknown project", async () => {
    await expect(asAcc((q) => add(q, { project: randomUUID() }))).rejects.toThrow(
      /project not found/,
    );
    expect(await count("project_expenses")).toBe(0);
  });
  it("rejects an unknown head, a head of the WRONG master type, and an INACTIVE head", async () => {
    await expect(asAcc((q) => add(q, { head: randomUUID() }))).rejects.toThrow(
      /active Expense Head/,
    );
    await expect(asAcc((q) => add(q, { head: notHead }))).rejects.toThrow(/active Expense Head/);
    const src = (
      await one("select id from master_items where master_type = 'customer_source' limit 1")
    ).id as string;
    await expect(asAcc((q) => add(q, { head: src }))).rejects.toThrow(/active Expense Head/);
    await expect(asAcc((q) => add(q, { head: headOff }))).rejects.toThrow(/active Expense Head/);
    expect(await count("project_expenses")).toBe(0);
  });
  it("a head deactivated LATER does not invalidate or change the historical expense, but cannot be used for a new one", async () => {
    const r = await asAcc((q) => add(q, { head: headX, amount: 10 }), { commit: true });
    const before = await one("select * from project_expenses where id = $1", [r.id]);
    await db.query("update master_items set is_active = false where id = $1", [headX]);
    expect(await one("select * from project_expenses where id = $1", [r.id])).toEqual(before);
    expect((await asAcc((q) => q("select count(*)::int n from project_expenses"))).rows[0].n).toBe(
      1,
    );
    await expect(asAcc((q) => add(q, { head: headX }))).rejects.toThrow(/active Expense Head/);
  });
  it("EXACT idempotent replay returns the original and writes nothing", async () => {
    const key = randomUUID();
    const a = await asAcc((q) => add(q, { key, amount: 40.25 }), { commit: true });
    const b = await asAcc((q) => add(q, { key, amount: 40.25 }), { commit: true });
    expect(b).toEqual({ id: a.id, replayed: true });
    expect(await count("project_expenses")).toBe(1);
    expect(await count("audit_logs where action = 'project_expenses.created'")).toBe(1);
  });
  it("the same key with ANY changed detail is a conflict and writes nothing", async () => {
    const key = randomUUID();
    await asAcc((q) => add(q, { key, amount: 40.25 }), { commit: true });
    await expect(asAcc((q) => add(q, { key, amount: 40.26 }))).rejects.toThrow(
      /already used for a different expense/,
    );
    await expect(asAcc((q) => add(q, { key, project: projB }))).rejects.toThrow(
      /already used for a different expense/,
    );
    await expect(asAcc((q) => add(q, { key, head: headY }))).rejects.toThrow(
      /already used for a different expense/,
    );
    expect(await count("project_expenses")).toBe(1);
  });
  it("keys are scoped per creator; the unique index is the backstop even for the table owner", async () => {
    const key = randomUUID();
    await asAcc((q) => add(q, { key }), { commit: true });
    await asSA((q) => add(q, { key }), { commit: true });
    expect(await count("project_expenses")).toBe(2);
    await expectDbError(
      db.query(
        "insert into project_expenses (project_id, expense_head_id, amount, idempotency_key, created_by) values ($1,$2,5,$3,$4)",
        [projA, headX, key, ids["Accounts"]],
      ),
      /duplicate key|project_expenses_idempotency_idx/,
    );
  });
  it("the database itself enforces the head rule (a direct owner insert with a wrong/inactive head is refused)", async () => {
    for (const h of [notHead, headOff])
      await expectDbError(
        db.query(
          "insert into project_expenses (project_id, expense_head_id, amount, idempotency_key, created_by) values ($1,$2,5,$3,$4)",
          [projA, h, randomUUID(), ids["Accounts"]],
        ),
        /active Expense Head/,
      );
    await expectDbError(
      db.query(
        "insert into project_expenses (project_id, expense_head_id, amount, idempotency_key, created_by) values ($1,$2,0,$3,$4)",
        [projA, headX, randomUUID(), ids["Accounts"]],
      ),
      /check|violates/i,
    );
  });
});

describe("permissions, RLS and grants", () => {
  it("refuses Management (view only), Sales Admin, Advisor, Investor and Customer; nothing is written", async () => {
    for (const role of ["Management", "Sales Admin", "Property Advisor", "Investor", "Customer"])
      await expect(
        asRole(role, (q) => add(q)),
        role,
      ).rejects.toThrow(/not allowed to add project expenses/);
    expect(await count("project_expenses")).toBe(0);
  });
  it("fails closed for an add grant whose scope is not 'all', a revoked add, an inactive account and anon", async () => {
    await db.query(
      "update role_permissions set data_scope = 'own' where module_key = 'expenses' and role_id = (select id from roles where name = 'Accounts')",
    );
    await expect(asAcc((q) => add(q))).rejects.toThrow(/not allowed/);
    await db.query(
      "update role_permissions set data_scope = 'all', can_add = false where module_key = 'expenses' and role_id = (select id from roles where name = 'Accounts')",
    );
    await expect(asAcc((q) => add(q))).rejects.toThrow(/not allowed/);
    await db.query(
      "update role_permissions set can_add = true where module_key = 'expenses' and role_id = (select id from roles where name = 'Accounts')",
    );
    await db.query("update users set status = 'inactive' where id = $1", [ids["Accounts"]]);
    await expect(asAcc((q) => add(q))).rejects.toThrow(/not allowed/);
    await denied("anon", null, "select public.rpc_add_project_expense($1,$2,1,$3)", [
      projA,
      headX,
      randomUUID(),
    ]);
    expect(await count("project_expenses")).toBe(0);
  });
  it("a writer who cannot see projects (no plots.view) cannot add", async () => {
    await db.query(
      "update role_permissions set can_view = false, can_add = false, can_edit = false, can_delete = false where module_key = 'plots' and role_id = (select id from roles where name = 'Accounts')",
    );
    await expect(asAcc((q) => add(q))).rejects.toThrow(/project not found/);
  });
  it("visibility: Super Admin / Accounts / Management see all expenses; Sales Admin, Advisor, Investor, Customer see none", async () => {
    await asAcc((q) => add(q), { commit: true });
    const seen = async (role: string) =>
      (await asRole(role, (q) => q("select id from project_expenses"))).rows.length;
    for (const r of ["Super Admin", "Accounts", "Management"]) expect(await seen(r), r).toBe(1);
    for (const r of ["Sales Admin", "Property Advisor", "Investor", "Customer"])
      expect(await seen(r), r).toBe(0);
  });
  it("an own scope (any scope other than 'all') or a revoked view sees nothing (fails closed)", async () => {
    await asAcc((q) => add(q), { commit: true });
    await db.query(
      "update role_permissions set data_scope = 'own' where module_key = 'expenses' and role_id = (select id from roles where name = 'Management')",
    );
    expect((await asRole("Management", (q) => q("select id from project_expenses"))).rows).toEqual(
      [],
    );
    await db.query(
      "update role_permissions set can_view = false, can_add = false where module_key = 'expenses' and role_id = (select id from roles where name = 'Accounts')",
    );
    expect((await asRole("Accounts", (q) => q("select id from project_expenses"))).rows).toEqual(
      [],
    );
  });
  it("anon has no access to the table, the totals view or the function", async () => {
    await denied("anon", null, "select * from project_expenses");
    await denied("anon", null, "select * from project_expense_totals");
    await denied("anon", null, "select public.rpc_add_project_expense($1,$2,1,$3)", [
      projA,
      headX,
      randomUUID(),
    ]);
  });
  it("END USERS (even Super Admin) have NO direct INSERT / UPDATE / DELETE privilege", async () => {
    for (const sub of [ids["Super Admin"], ids["Accounts"]]) {
      await denied(
        "authenticated",
        sub,
        "insert into project_expenses (project_id, expense_head_id, amount, idempotency_key, created_by) values ($1,$2,1,$3,$4)",
        [projA, headX, randomUUID(), sub],
      );
      await denied("authenticated", sub, "update project_expenses set amount = 1");
      await denied("authenticated", sub, "delete from project_expenses");
    }
  });
  it("no DIRECT edit / delete exists for ANY writer: UPDATE, DELETE and TRUNCATE are refused even for the table owner (only the authorised edit / void functions may change a row)", async () => {
    const r = await asAcc((q) => add(q), { commit: true });
    await expectDbError(
      db.query("update project_expenses set amount = 1 where id = $1", [r.id]),
      /cannot be edited or removed directly/,
    );
    await expectDbError(
      db.query("delete from project_expenses where id = $1", [r.id]),
      /cannot be edited or removed directly/,
    );
    await expectDbError(db.query("truncate project_expenses"), /cannot be edited or removed yet/);
    const fns = await all(
      "select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname ~* 'expense'",
    );
    // Phase 2 / G5: edit and void exist, but ONLY as the two authorised lifecycle functions (see tests/db/finance-phase2.test.ts).
    expect(fns.map((f) => f.proname).sort()).toEqual([
      "rpc_add_project_expense",
      "rpc_edit_project_expense",
      "rpc_void_project_expense",
    ]);
  });
});

describe("audit (creation only)", () => {
  it("records project_expenses.created with the actor, once per expense; refusals and replays add nothing; no update/delete/void audit exists", async () => {
    const key = randomUUID();
    const r = await asAcc((q) => add(q, { key, amount: 77.7 }), { commit: true });
    await asAcc((q) => add(q, { key, amount: 77.7 }), { commit: true });
    await expect(asAcc((q) => add(q, { amount: 0 }))).rejects.toThrow();
    await expect(asAcc((q) => add(q, { key, amount: 1 }))).rejects.toThrow();
    const a = await all(
      "select actor_id, entity_type, entity_id, after from audit_logs where action = 'project_expenses.created'",
    );
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({
      actor_id: ids["Accounts"],
      entity_type: "project_expenses",
      entity_id: r.id,
    });
    expect(a[0].after).toMatchObject({ project_id: projA, expense_head_id: headX, amount: 77.7 });
    expect(
      await count("audit_logs where action ~ 'project_expenses\\.(updated|deleted|voided)'"),
    ).toBe(0);
  });
  it("the audit row holds no secrets and the existing audit actions are not weakened (write_audit untouched)", async () => {
    await asAcc((q) => add(q), { commit: true });
    expect(
      await count(
        "audit_logs where action = 'project_expenses.created' and after::text ~* 'secret|token|password'",
      ),
    ).toBe(0);
    const fn = (await one("select prosrc from pg_proc where proname = 'write_audit'"))
      .prosrc as string;
    // The allow-list now lives in the audit-action registry (app.audit_actions, migration 20270210100000): the existing actions must still be in it.
    const reg = (await one("select count(*)::int n from app.audit_actions where action = 'pg.status_changed'")).n;
    expect(reg).toBe(1);
    expect(fn).toContain("app.audit_actions");
    expect(fn).not.toContain("project_expenses");
  });
});

describe("list, detail, filters and derived totals", () => {
  beforeEach(async () => {
    await asAcc((q) => add(q, { project: projA, head: headX, amount: "0.10" }), { commit: true });
    await asAcc((q) => add(q, { project: projA, head: headY, amount: "0.20" }), { commit: true });
    await asAcc((q) => add(q, { project: projB, head: headX, amount: 1000 }), { commit: true });
  });
  it("list returns all three newest-first; detail returns one row with project and head", async () => {
    const rows = (
      await asAcc((q) =>
        q(
          "select id, project_id, expense_head_id, amount::text a from project_expenses order by created_at desc, id",
        ),
      )
    ).rows;
    expect(rows).toHaveLength(3);
    const d = (
      await asAcc((q) =>
        q(
          "select pe.id, p.name pn, m.label hl, pe.amount::text a from project_expenses pe join projects p on p.id = pe.project_id join master_items m on m.id = pe.expense_head_id where pe.id = $1",
          [rows[0].id],
        ),
      )
    ).rows;
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ pn: expect.any(String), hl: expect.stringMatching(/Head/) });
  });
  it("project filter and head filter", async () => {
    const byProj = (
      await asAcc((q) =>
        q("select amount::text a from project_expenses where project_id = $1 order by amount", [
          projA,
        ]),
      )
    ).rows.map((r) => r.a);
    expect(byProj).toEqual(["0.10", "0.20"]);
    const byHead = (
      await asAcc((q) =>
        q(
          "select amount::text a from project_expenses where expense_head_id = $1 order by amount",
          [headX],
        ),
      )
    ).rows.map((r) => r.a);
    expect(byHead).toEqual(["0.10", "1000.00"]);
    const both = (
      await asAcc((q) =>
        q(
          "select amount::text a from project_expenses where project_id = $1 and expense_head_id = $2",
          [projA, headX],
        ),
      )
    ).rows.map((r) => r.a);
    expect(both).toEqual(["0.10"]);
  });
  it("the per-project total is DERIVED, exact (0.10 + 0.20 = 0.30, no float drift), per project, and stored nowhere", async () => {
    const t = (
      await asAcc((q) =>
        q(
          "select project_id, expense_count, total_amount::text t from project_expense_totals order by total_amount",
        ),
      )
    ).rows;
    expect(t).toEqual([
      { project_id: projA, expense_count: 2, t: "0.30" },
      { project_id: projB, expense_count: 1, t: "1000.00" },
    ]);
    expect(
      (await one("select relkind from pg_class where relname = 'project_expense_totals'")).relkind,
    ).toBe("v");
    expect(
      await all(
        "select 1 from information_schema.columns where table_name = 'projects' and column_name ~* 'expense|total'",
      ),
    ).toEqual([]);
  });
  it("totals follow the caller's visibility (a role without expense view sees no total)", async () => {
    expect(
      (await asRole("Sales Admin", (q) => q("select * from project_expense_totals"))).rows,
    ).toEqual([]);
    expect(
      (await asRole("Management", (q) => q("select * from project_expense_totals"))).rows,
    ).toHaveLength(2);
  });
});

describe("expenses are PROJECT accounting: they never touch customer money or gateway history", () => {
  it("adding, replaying and refused expenses create NO payment, ledger entry, receipt, receipt number, EMI allocation, gateway row or customer-ledger/booking-total change", async () => {
    const before = await moneyFingerprint();
    await asAcc((q) => add(q, { amount: 500 }), { commit: true });
    const k = randomUUID();
    await asSA((q) => add(q, { key: k, project: projB, head: headY, amount: "0.01" }), {
      commit: true,
    });
    await asSA((q) => add(q, { key: k, project: projB, head: headY, amount: "0.01" }), {
      commit: true,
    });
    await expect(asAcc((q) => add(q, { amount: 0 }))).rejects.toThrow();
    await expect(asAcc((q) => add(q, { head: headOff }))).rejects.toThrow();
    expect(await moneyFingerprint()).toBe(before);
    expect(await count("payments")).toBe(1);
    expect(await count("ledger_entries")).toBe(1);
    expect(await count("receipts")).toBe(1);
    expect((await one("select last_seq::int n from receipt_counters")).n).toBe(1);
    expect(await count("emi_allocations")).toBe(0);
    expect(await count("pg_transactions")).toBe(0);
  });
  it("no foreign key, trigger or function links expenses to ledger/payments/receipts/EMI/gateway tables", async () => {
    const fks = await all(
      "select confrelid::regclass::text r from pg_constraint where conrelid = 'public.project_expenses'::regclass and contype = 'f' order by 1",
    );
    expect(fks.map((r) => r.r)).toEqual(["master_items", "projects", "users"]);
    const refs = await all(
      "select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app') and prosrc ~* 'project_expenses' and proname not in ('rpc_add_project_expense','rpc_edit_project_expense','rpc_void_project_expense','project_expenses_guard','project_expenses_no_change','project_expenses_change_guard')",
    );
    expect(refs).toEqual([]);
  });
  it("existing payments, ledger and receipts still work after the migration (manual payment regression)", async () => {
    const r = await asAcc(
      (q) =>
        q(
          "select public.rpc_record_payment($1,$2,10.10,(select id from master_items where master_type='payment_type' limit 1),(select id from master_items where master_type='payment_mode' limit 1),'R',$3,$4) r",
          [booking, cust, "2026-10-06", randomUUID()],
        ).then((x) => x.rows[0].r as { receipt_no: string }),
      { commit: true },
    );
    expect(r.receipt_no).toBe("DEV-RCPT-000002");
  });
});
