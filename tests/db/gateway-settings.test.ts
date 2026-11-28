// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { withRole } from "./helpers";
import { cancelWorld, type Q, type World } from "./cancel-support";

/**
 * Week 3 / PGW-006 foundation — Settings > Payment Gateway. The flag and the mode live in the EXISTING settings rows
 * (payments.gateway_enabled / payments.gateway_mode); only the narrow permission module `settings_gateway` may change them (Super Admin by default).
 * No credential exists anywhere in this feature. PGlite proves the database rules; there is no network in these tests.
 */
let w: World;
beforeEach(async () => {
  w = await cancelWorld();
});
afterEach(async () => {
  await w.db.close();
});
const read = (q: Q) =>
  q("select public.rpc_gateway_settings() r").then(
    (r) => r.rows[0].r as { enabled: boolean; mode: string },
  );
const save = (q: Q, enabled: boolean, mode: string, live = false) =>
  q("select public.rpc_update_gateway_settings($1,$2,$3) r", [enabled, mode, live]).then(
    (r) => r.rows[0].r as { enabled: boolean; mode: string; changed: boolean },
  );
const state = async () =>
  (await w.one(
    "select (select value from settings where key = 'payments.gateway_enabled') en, (select value from settings where key = 'payments.gateway_mode') mode",
  )) as { en: boolean; mode: string };
const auditCount = (sql = "") =>
  w.count(
    `audit_logs where entity_type = 'settings' and entity_id like 'payments.gateway%' ${sql}`,
  );
const ROLES = [
  "Super Admin",
  "Accounts",
  "Management",
  "Sales Admin",
  "Property Advisor",
  "Investor",
  "Customer",
];

describe("the permission module", () => {
  it("is registered, released and granted to NOBODY by default (Super Admin only, implicitly)", async () => {
    expect(
      await w.one("select released, label from permission_modules where key = 'settings_gateway'"),
    ).toMatchObject({ released: true });
    expect(await w.count("role_permissions where module_key = 'settings_gateway'")).toBe(0);
    for (const r of [
      "Accounts",
      "Management",
      "Sales Admin",
      "Property Advisor",
      "Investor",
      "Customer",
    ]) {
      const id = (await w.one("select id from roles where name = $1", [r])).id;
      expect(
        await w.count(
          `role_permissions where role_id = '${id}' and module_key = 'settings_gateway'`,
        ),
        r,
      ).toBe(0);
    }
  });
  it("is distinct from settings_security: holding Settings - Security (even edit) does NOT allow changing the gateway", async () => {
    await w.db.query(
      "insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope) select id, 'settings_security', true, false, true, false, 'all' from roles where name = 'Management'",
    );
    await expect(
      w.asRole("Management", (q) => save(q, true, "test"), { commit: true }),
    ).rejects.toThrow(/not allowed to change the payment gateway settings/);
    expect((await state()).en).toBe(false);
  });
});

describe("read: only the two flags, only for people who may see the gateway status", () => {
  it("Super Admin, and the roles that can see Online Payments (Accounts / Management / Sales Admin), can read; Advisor / Investor / Customer cannot", async () => {
    for (const [role, ok] of [
      ["Super Admin", true],
      ["Accounts", true],
      ["Management", true],
      ["Sales Admin", true],
      ["Property Advisor", false],
      ["Investor", false],
      ["Customer", false],
    ] as const) {
      if (ok) expect(await w.asRole(role, read), role).toEqual({ enabled: false, mode: "test" });
      else
        await expect(w.asRole(role, read), role).rejects.toThrow(
          /not allowed to view the payment gateway settings/,
        );
    }
  });
  it("anonymous cannot read (no execute privilege)", async () => {
    await expect(withRole(w.db, "anon", null, read)).rejects.toThrow(/permission denied/);
  });
  it("returns EXACTLY {enabled, mode}: no other setting and no credential-like key is exposed", async () => {
    const r = await w.asRole("Accounts", read);
    expect(Object.keys(r).sort()).toEqual(["enabled", "mode"]);
    expect(JSON.stringify(r)).not.toMatch(/key|secret|token|password|webhook/i);
    const src = String(
      (await w.one("select prosrc s from pg_proc where proname = 'rpc_gateway_settings'")).s,
    );
    expect(src).not.toMatch(/security\.|bookings\.|emi\.|lockout/);
  });
  it("a role that cannot read the settings table can still read the status (the Online Payments display bug is fixed)", async () => {
    await expect(
      w.asRole("Accounts", (q) =>
        q("select * from settings where key = 'payments.gateway_enabled'"),
      ),
    ).resolves.toMatchObject({ rows: [] });
    await w.db.query(
      "update settings set value = 'true'::jsonb where key = 'payments.gateway_enabled'",
    );
    expect((await w.asRole("Accounts", read)).enabled).toBe(true);
  });
});

describe("write: role matrix (the database is the boundary)", () => {
  it("Super Admin can change the flag and the mode", async () => {
    expect(await w.asSA((q) => save(q, true, "test"))).toMatchObject({
      enabled: true,
      mode: "test",
      changed: true,
    });
    expect(await state()).toMatchObject({ en: true, mode: "test" });
    expect(await w.asSA((q) => save(q, false, "live"))).toMatchObject({
      enabled: false,
      mode: "live",
      changed: true,
    });
    expect(await state()).toMatchObject({ en: false, mode: "live" });
  });
  for (const role of [
    "Accounts",
    "Management",
    "Sales Admin",
    "Property Advisor",
    "Investor",
    "Customer",
  ])
    it(`${role} is DENIED (even with every module permission it holds); nothing changes, nothing is audited`, async () => {
      const before = await auditCount();
      await expect(w.asRole(role, (q) => save(q, true, "test"), { commit: true })).rejects.toThrow(
        /not allowed to change the payment gateway settings/,
      );
      expect(await state()).toEqual({ en: false, mode: "test" });
      expect(await auditCount()).toBe(before);
    });
  it("anonymous is DENIED at the database", async () => {
    await expect(
      withRole(w.db, "anon", null, (q) => save(q, true, "test"), { commit: true }),
    ).rejects.toThrow(/permission denied/);
    expect(await state()).toEqual({ en: false, mode: "test" });
  });
  it("DIRECT table writes are denied for everyone, including the Super Admin (no write privilege on settings)", async () => {
    for (const role of ROLES)
      for (const sql of [
        "update settings set value = 'true'::jsonb where key = 'payments.gateway_enabled'",
        "update settings set value = '\"live\"'::jsonb where key = 'payments.gateway_mode'",
        "delete from settings where key = 'payments.gateway_mode'",
        "insert into settings (key, value) values ('payments.zz', 'true'::jsonb)",
      ])
        await expect(
          w.asRole(role, (q) => q(sql), { commit: true }),
          `${role}: ${sql.slice(0, 30)}`,
        ).rejects.toThrow(/permission denied/);
    expect(await state()).toEqual({ en: false, mode: "test" });
  });
  it("delegation: a role given settings_gateway VIEW only can read but not change; given EDIT it can change; the grant is explicit (no inference)", async () => {
    await w.db.query(
      "insert into role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope) select id, 'settings_gateway', true, false, false, false, 'all' from roles where name = 'Sales Admin'",
    );
    expect(await w.asRole("Sales Admin", read)).toMatchObject({ enabled: false });
    await expect(
      w.asRole("Sales Admin", (q) => save(q, true, "test"), { commit: true }),
    ).rejects.toThrow(/not allowed to change/);
    await w.db.query(
      "update role_permissions set can_edit = true where module_key = 'settings_gateway'",
    );
    expect(
      await w.asRole("Sales Admin", (q) => save(q, true, "test"), { commit: true }),
    ).toMatchObject({ changed: true });
    expect((await state()).en).toBe(true);
  });
});

describe("live-mode safety (the database half; the API checks the server's own configuration first)", () => {
  it("enabling the gateway in LIVE mode is refused unless the server asserts its live configuration; nothing changes", async () => {
    await expect(w.asSA((q) => save(q, true, "live", false))).rejects.toThrow(
      /cannot be enabled in live mode until its live configuration is present/,
    );
    await expect(
      w.asSA((q) => q("select public.rpc_update_gateway_settings(true, 'live')")),
    ).rejects.toThrow(/live configuration/);
    expect(await state()).toEqual({ en: false, mode: "test" });
    expect(await auditCount()).toBe(0);
  });
  it("with the server's assertion present, live can be enabled; selecting live while DISABLED is allowed (it enables nothing)", async () => {
    expect(await w.asSA((q) => save(q, false, "live", false))).toMatchObject({ changed: true });
    expect(await w.asSA((q) => save(q, true, "live", true))).toMatchObject({
      enabled: true,
      mode: "live",
    });
  });
  it("test mode can be enabled without any live configuration", async () => {
    expect(await w.asSA((q) => save(q, true, "test", false))).toMatchObject({
      enabled: true,
      mode: "test",
    });
  });
  it("invalid input is refused: unknown mode, null mode, null enabled", async () => {
    for (const [en, mode, m] of [
      [true, "sandbox", /mode must be test or live/],
      [true, null, /mode must be test or live/],
      [null, "test", /choose whether the gateway is enabled/],
    ] as const)
      await expect(
        w.asSA((q) => q("select public.rpc_update_gateway_settings($1,$2,false)", [en, mode])),
      ).rejects.toThrow(m);
    expect(await state()).toEqual({ en: false, mode: "test" });
  });
});

describe("audit (the existing settings row trigger)", () => {
  it("records the actor, the setting key, the OLD and NEW value, and a timestamp for each changed value", async () => {
    await w.asSA((q) => save(q, true, "test"));
    await w.asSA((q) => save(q, true, "live", true));
    const rows = await w.all(
      "select actor_id, action, entity_type, entity_id, before, after, occurred_at is not null t from audit_logs where entity_type = 'settings' and entity_id like 'payments.gateway%' order by id",
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      actor_id: w.ids["Super Admin"],
      action: "settings.updated",
      entity_id: "payments.gateway_enabled",
      before: { value: false },
      after: { value: true },
      t: true,
    });
    expect(rows[1]).toMatchObject({
      actor_id: w.ids["Super Admin"],
      entity_id: "payments.gateway_mode",
      before: { value: "test" },
      after: { value: "live" },
    });
  });
  it("a NO-OP save writes no audit rows (no misleading duplicate history)", async () => {
    const before = await auditCount();
    expect(await w.asSA((q) => save(q, false, "test"))).toMatchObject({ changed: false });
    expect(await auditCount()).toBe(before);
    await w.asSA((q) => save(q, true, "test"));
    const mid = await auditCount();
    expect(await w.asSA((q) => save(q, true, "test"))).toMatchObject({ changed: false });
    expect(await auditCount()).toBe(mid);
  });
  it("changing only one value audits only that value; nothing but the flag / mode values is ever captured (no credential)", async () => {
    await w.asSA((q) => save(q, false, "live"));
    const rows = await w.all(
      "select entity_id, before, after from audit_logs where entity_type = 'settings' and entity_id like 'payments.gateway%'",
    );
    expect(rows.map((r) => r.entity_id)).toEqual(["payments.gateway_mode"]);
    expect(JSON.stringify(rows)).not.toMatch(/secret|token|password|key_id|webhook|rzp_/i);
  });
});

describe("existing behaviour is unaffected", () => {
  it("the existing settings rows are the ones used: no new settings row, no new configuration table", async () => {
    expect(await w.count("settings where key like 'payments.%'")).toBe(2);
    expect(
      await w.count(
        "pg_tables where schemaname = 'public' and tablename ~ 'gateway_config|gateway_settings|gateway_keys'",
      ),
    ).toBe(0);
  });
  it("toggling never touches money, receipts, the counter, EMI, cancellations, refunds, gateway transactions or events", async () => {
    const before = await w.moneyFingerprint();
    const extra = () =>
      w.one(
        "select (select count(*)::int from cancellation_cases) c, (select count(*)::int from refund_payments) r, (select count(*)::int from project_expenses) e, (select count(*)::int from bookings) b, (select md5(string_agg(p::text, ',' order by id)) from plots p) p",
      );
    const e0 = await extra();
    await w.asSA((q) => save(q, true, "test"));
    await w.asSA((q) => save(q, false, "live"));
    await w.asSA((q) => save(q, false, "test"));
    expect(await w.moneyFingerprint()).toBe(before);
    expect(await extra()).toEqual(e0);
  });
  it("the existing gateway flow still obeys the persisted flag: refused while disabled, an order can be created once enabled; the final state is restored to disabled / test", async () => {
    const b = await w.booking("booked");
    await w.pay(b.id, 100);
    const order = (q: Q) =>
      q("select public.rpc_create_gateway_order($1,$2,10,$3,$4,$5,null) r", [
        b.id,
        w.cust,
        w.mType,
        w.mMode,
        randomUUID(),
      ]);
    await expect(w.asRole("Accounts", order, { commit: true })).rejects.toThrow(
      /not enabled|disabled|gateway/i,
    );
    await w.asSA((q) => save(q, true, "test"));
    await expect(w.asRole("Accounts", order, { commit: true })).resolves.toBeTruthy();
    expect(await w.count("pg_transactions")).toBe(1);
    await w.asSA((q) => save(q, false, "test"));
    expect(await state()).toEqual({ en: false, mode: "test" });
  });
  it("security definer functions pin search_path and are not executable by anon", async () => {
    for (const f of [
      "rpc_gateway_settings()",
      "rpc_update_gateway_settings(boolean,text,boolean)",
    ]) {
      const r = await w.one(
        `select p.prosecdef sd, (coalesce(p.proconfig::text,'') like '%search_path%') pinned, has_function_privilege('anon', p.oid, 'execute') anon from pg_proc p where p.oid = 'public.${f}'::regprocedure`,
      );
      expect(r).toEqual({ sd: true, pinned: true, anon: false });
    }
  });
});
