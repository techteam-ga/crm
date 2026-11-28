// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser, expectDbError, freshDb, migrationFiles, ROLE_NAMES, seedSql } from "./helpers";

let db: PGlite;
beforeAll(async () => {
  db = await freshDb();
});
afterAll(async () => {
  await db.close();
});

const count = async (sql: string) => Number((await db.query<{ n: string }>(sql)).rows[0].n);

describe("schema: tables and migrations", () => {
  it("creates exactly the approved Week-1 tables", async () => {
    const { rows } = await db.query<{ t: string }>(
      "select tablename t from pg_tables where schemaname = 'public' order by 1",
    );
    expect(rows.map((r) => r.t)).toEqual([
      "associate_closure", // 4B-1: trigger-maintained team tree (no end-user access)
      "associate_code_counters", // 4A: DEV placeholder Associate Code numbering (technical)
      "associate_rank_history", // 4A: append-only rank history (FR-ASC-001)
      "associates", // 4A: associate profile (FR-ASC-001)
      "audit_logs",
      "bookings",
      "cancellation_cases",
      "cancellation_government_fees",
      "cancellation_other_deductions",
      "commissions", // 4E: commission lines (direct / leadership / incentive / sponsor)
      "customer_documents",
      "customers",
      "emi_allocations",
      "emi_check_runs",
      "emi_instalments",
      "emi_red_approvals",
      "emi_status_history",
      "investments", // 4H
      "investor_code_counters", // 4H
      "investors", // 4H
      "ledger_entries",
      "ledger_entry_types",
      "master_items",
      "master_types",
      "nominees",
      "payments",
      "payout_stage_history", // 4F
      "payouts", // 4F
      "permission_actions",
      "permission_modules",
      "pg_transactions",
      "pg_webhook_events",
      "plot_status_transitions",
      "plots",
      "project_expenses",
      "projects",
      "promotion_requests", // 4G
      "rank_criteria", // 4C
      "ranks",
      "rate_limit_buckets", // shared webhook / callback rate limiting (technical, no business data)
      "receipt_counters",
      "receipt_documents",
      "receipts",
      "refund_payments",
      "role_action_grants",
      "role_permissions",
      "roles",
      "settings",
      "users",
    ]);
  });

  it("enables RLS on every public table (default deny)", async () => {
    const { rows } = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows).toEqual([]);
  });

  it("gives anon no privileges on any public table", async () => {
    expect(
      await count(`select count(*) n from information_schema.role_table_grants
                   where table_schema = 'public' and grantee = 'anon'`),
    ).toBe(0);
  });

  it("never grants authenticated DELETE on users or audit_logs, nor any write on audit_logs", async () => {
    const { rows } = await db.query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants
       where table_schema = 'public' and grantee = 'authenticated'`,
    );
    const has = (t: string, p: string) =>
      rows.some((r) => r.table_name === t && r.privilege_type === p);
    expect(has("users", "DELETE")).toBe(false);
    for (const p of ["INSERT", "UPDATE", "DELETE", "TRUNCATE"])
      expect(has("audit_logs", p)).toBe(false);
  });

  it("uses no floating-point column types", async () => {
    expect(
      await count(`select count(*) n from information_schema.columns where table_schema = 'public'
                   and data_type in ('real', 'double precision')`),
    ).toBe(0);
  });

  it("uses timestamptz for every timestamp column", async () => {
    expect(
      await count(`select count(*) n from information_schema.columns where table_schema = 'public'
                   and data_type = 'timestamp without time zone'`),
    ).toBe(0);
  });

  it("has no migration that creates anything beyond the approved scope (Weeks 1–2; bookings arrive in Milestone 7)", () => {
    const sql = migrationFiles()
      .map((f) =>
        readFileSync(path.join(import.meta.dirname, "../../supabase/migrations", f), "utf8"),
      )
      .join("\n");
    // commissions / payouts / investors arrived with Week 4 (4E–4H); notifications are still Week 5
    for (const forbidden of ["notifications"]) {
      expect(sql).not.toMatch(new RegExp(`create table public\\.${forbidden}\\b`));
    }
  });

  it("does not reference password columns on public.users (credentials stay in Supabase Auth)", async () => {
    expect(
      await count(`select count(*) n from information_schema.columns
                   where table_schema = 'public' and table_name = 'users' and column_name ~* 'pass|hash|secret|token'
                   and column_name <> 'must_change_password' and column_name <> 'password_changed_at'`),
    ).toBe(0);
  });
});

describe("schema: constraints", () => {
  it("rejects a role_permissions row for an unknown module (FK)", async () => {
    await expectDbError(
      db.query(`insert into role_permissions (role_id, module_key, can_view)
                select id, 'no_such_module', true from roles where name = 'Customer'`),
      /foreign key/i,
    );
  });

  it("requires view when add/edit/delete is set (CHECK)", async () => {
    await expectDbError(
      db.query(`insert into role_permissions (role_id, module_key, can_view, can_edit)
                select id, 'masters', false, true from roles where name = 'Customer'`),
      /check constraint/i,
    );
  });

  it("rejects an unknown data_scope", async () => {
    await expectDbError(
      db.query(`insert into role_permissions (role_id, module_key, can_view, data_scope)
                select id, 'masters', true, 'everything' from roles where name = 'Customer'`),
      /check constraint/i,
    );
  });

  it("links permission_actions to a module (FK) and validates the key shape", async () => {
    await expectDbError(
      db.query(
        "insert into permission_actions (key, module_key, label) values ('x.y', 'nope', 'x')",
      ),
      /foreign key/i,
    );
    await expectDbError(
      db.query(
        "insert into permission_actions (key, module_key, label) values ('BAD KEY', 'emi', 'x')",
      ),
      /check constraint/i,
    );
  });

  it("enforces unique role names case-insensitively and a valid panel", async () => {
    await expectDbError(
      db.query("insert into roles (name, panel) values ('management', 'admin')"),
      /unique|duplicate/i,
    );
    await expectDbError(
      db.query("insert into roles (name, panel) values ('Ghost', 'moon')"),
      /check constraint/i,
    );
  });

  it("allows only one system role", async () => {
    await expectDbError(
      db.query("insert into roles (name, panel, is_system) values ('Second Super', 'admin', true)"),
      /unique|duplicate/i,
    );
  });

  it("enforces the User ID format, uniqueness (case-insensitive) and the auth.users link", async () => {
    await createUser(db, { userId: "unique.one", role: "Customer" });
    await expectDbError(
      createUser(db, { userId: "UNIQUE.ONE", role: "Customer" }),
      /check constraint|unique|duplicate/i,
    );
    await expectDbError(createUser(db, { userId: "ab", role: "Customer" }), /check constraint/i);
    await expectDbError(
      createUser(db, { userId: "has space", role: "Customer" }),
      /check constraint/i,
    );
    await expectDbError(
      db.query(
        `insert into users (id, user_id, full_name, role_id)
         select gen_random_uuid(), 'orphan.user', 'x', id from roles where name = 'Customer'`,
      ),
      /foreign key/i,
    );
  });

  it("restricts deleting a role that users reference", async () => {
    await createUser(db, { userId: "needs.role", role: "Investor" });
    await expectDbError(db.query("delete from roles where name = 'Investor'"), /foreign key/i);
  });

  it("makes rank levels and codes unique and bounds percentages", async () => {
    await expectDbError(
      db.query("insert into ranks (level, code, name) values (1, 'XX', 'dup level')"),
      /unique|duplicate/i,
    );
    await expectDbError(
      db.query("insert into ranks (level, code, name) values (99, 'pa', 'dup code')"),
      /unique|duplicate/i,
    );
    await expectDbError(
      db.query("insert into ranks (level, code, name, direct_pct) values (99, 'ZZ', 'x', 150)"),
      /check constraint/i,
    );
  });

  it("keeps master item labels unique per type (case-insensitive) and meta an object", async () => {
    await expectDbError(
      db.query(
        "insert into master_items (master_type, label) values ('customer_source', 'WEBSITE')",
      ),
      /unique|duplicate/i,
    );
    await expectDbError(
      db.query(
        "insert into master_items (master_type, label, meta) values ('customer_source', 'M', '[]')",
      ),
      /check constraint/i,
    );
    await expectDbError(
      db.query("insert into master_items (master_type, label) values ('nope', 'x')"),
      /foreign key/i,
    );
  });
});

describe("seed data", () => {
  it("seeds the seven roles with exactly one protected system role", async () => {
    const { rows } = await db.query<{ name: string; is_system: boolean; panel: string }>(
      "select name, is_system, panel from roles order by name",
    );
    // + the no-permission "Associate Applicant" role for self-registered associates (20270509100000_associate_onboarding)
    expect(rows.map((r) => r.name).sort()).toEqual([...ROLE_NAMES, "Associate Applicant"].sort());
    expect(rows.filter((r) => r.is_system).map((r) => r.name)).toEqual(["Super Admin"]);
    expect(Object.fromEntries(rows.map((r) => [r.name, r.panel]))).toMatchObject({
      "Property Advisor": "advisor",
      Customer: "customer",
      Investor: "investor",
    });
  });

  it("seeds all nine ranks in the SRS order with no percentages or targets", async () => {
    const { rows } = await db.query<Record<string, unknown>>(
      "select level, code::text code, name, direct_pct, leadership_pct, review_period_months from ranks order by level",
    );
    expect(rows.map((r) => `${r.level}:${r.code}`)).toEqual([
      "1:PA",
      "2:SPA",
      "3:TM",
      "4:AGM",
      "5:BM",
      "6:RBM",
      "7:ZBM",
      "8:EBP",
      "9:CBP",
    ]);
    expect(rows.find((r) => r.code === "AGM")?.name).toBe("Area Growth Manager");
    for (const r of rows) {
      expect(r.direct_pct).toBeNull();
      expect(r.leadership_pct).toBeNull();
      expect(r.review_period_months).toBeNull();
    }
  });

  it("creates the five master types (expense_head arrives in 3F-A1); only customer sources (FR-CRM-005) have items", async () => {
    const { rows } = await db.query<{ key: string; n: string }>(
      `select t.key, count(i.id)::text n from master_types t left join master_items i on i.master_type = t.key
       group by t.key order by t.key`,
    );
    expect(Object.fromEntries(rows.map((r) => [r.key, Number(r.n)]))).toEqual({
      associate_document_type: 4,
      customer_source: 5,
      document_type: 0,
      expense_head: 0,
      payment_mode: 0,
      payment_type: 0,
    });
    const src = await db.query<{ label: string }>(
      "select label from master_items where master_type = 'customer_source' order by sort_order",
    );
    expect(src.rows.map((r) => r.label)).toEqual([
      "Direct Inquiry",
      "Website",
      "Channel Partner",
      "Reference",
      "Other",
    ]);
  });

  it("seeds auth settings; lockout duration is flagged as an unconfirmed placeholder", async () => {
    const { rows } = await db.query<{
      key: string;
      value: unknown;
      is_placeholder: boolean;
      description: string;
    }>("select key, value, is_placeholder, description from settings order by key");
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by["security.session_timeout_minutes"].value).toBe(30);
    expect(by["security.max_failed_logins"].value).toBe(5);
    expect(by["security.lockout_minutes"].value).toBe(15);
    expect(by["security.lockout_minutes"].is_placeholder).toBe(true);
    expect(by["security.lockout_minutes"].description).toMatch(/AWAITING CLIENT CONFIRMATION/);
    expect(rows.filter((r) => r.is_placeholder).map((r) => r.key)).toEqual([
      "associates.sponsor_code_min_rank_level", // 4B placeholder (OI-8)
      "bookings.reservation_hold_hours",
      "commission.active_associate_days", // 4E placeholders (OI-7, CD-2, Q-W4-19)
      "commission.base_rule",
      "commission.trigger",
      "emi.daily_check_cron",
      "security.lockout_minutes",
    ]);
  });

  it("stores no grants for the Super Admin role (implicit full access)", async () => {
    expect(
      await count(
        `select count(*) n from role_permissions rp join roles r on r.id = rp.role_id where r.is_system`,
      ),
    ).toBe(0);
  });

  it("seeds no users and no audit rows", async () => {
    const fresh = await freshDb();
    const n = async (t: string) =>
      Number((await fresh.query<{ n: string }>(`select count(*) n from ${t}`)).rows[0].n);
    expect([await n("users"), await n("audit_logs")]).toEqual([0, 0]);
    await fresh.close();
  });

  it("is idempotent: re-running the seed changes nothing and does not overwrite edits", async () => {
    const snapshot = async () =>
      JSON.stringify(
        await Promise.all(
          [
            "permission_modules",
            "permission_actions",
            "roles",
            "role_permissions",
            "role_action_grants",
            "ranks",
            "master_types",
            "master_items",
            "settings",
          ].map(async (t) => (await db.query(`select * from ${t} order by 1, 2`)).rows),
        ),
      );
    await db.query(
      "update settings set value = '45'::jsonb where key = 'security.session_timeout_minutes'",
    );
    const before = await snapshot();
    await db.exec(seedSql());
    await db.exec(seedSql());
    expect(await snapshot()).toBe(before);
    await db.query(
      "update settings set value = '30'::jsonb where key = 'security.session_timeout_minutes'",
    );
  });

  it("only releases the shipped modules (Week 1 settings/masters + Week 2 plots, customers, bookings + Week 3 accounts, emi, online_payments, expenses)", async () => {
    const { rows } = await db.query<{ key: string }>(
      "select key from permission_modules where released order by key",
    );
    expect(rows.map((r) => r.key)).toEqual([
      "accounts",
      "associates", // Week 4 / 4A Associate Directory
      "bookings",
      "customers",
      "emi",
      "expenses",
      "masters",
      "online_payments",
      "plots",
      "settings_audit_log",
      "settings_gateway", // Settings > Payment Gateway (PGW-006): Super Admin only by default
      "settings_roles",
      "settings_security",
      "settings_users",
    ]);
  });
});
