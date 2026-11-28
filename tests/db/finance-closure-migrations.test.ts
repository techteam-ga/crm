// @vitest-environment node
import { citext } from "@electric-sql/pglite/contrib/citext";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { asUser, createUser, migrationFiles, ROLE_NAMES, seedSql } from "./helpers";

/**
 * Week 3 / 3F-A1 + 3F-B — MIGRATION SAFETY ON A POPULATED DATABASE. Hosted DEV already holds data (and its roles) when these migrations are
 * pushed. This test rebuilds that situation locally: it applies every earlier migration, seeds the roles, creates real financial history
 * (booking, payment, receipt, EMI schedule + allocation, gateway order), takes a fingerprint of EVERY existing table, then applies ONLY the two new
 * migrations and proves they are additive: no pre-existing row changed, nothing was backfilled, and only the intended permission data appeared.
 */
// Loosely-typed result row for ad-hoc assertions in this one test.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R = Record<string, any>;
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const NEW = ["_project_expenses.sql", "_emi_amounts.sql"];

/** The seed as it was BEFORE 3F (hosted never re-runs seeds; the migrations carry the data for existing roles). */
const oldSeed = () =>
  seedSql()
    .split("\n")
    .filter((l) => !/'expenses'/.test(l))
    .join("\n")
    .replace(/,\n\s*\('expense_head'[^\n]*\)/, "");

describe("3F migrations on a populated database", () => {
  it("are additive: every pre-existing table is byte-identical, the new objects exist, only intended permission/master data is added", async () => {
    const files = migrationFiles().filter((f) => f < "20270124").filter(
      (f) =>
        !/_cancellation_|_refund_payments|_gateway_settings|_gateway_rate_limits|_associates_foundation/.test(
          f,
        ),
    ); // 3D migrations come later
    const fresh = files.filter((f) => !NEW.some((n) => f.endsWith(n)));
    const added = files.filter((f) => NEW.some((n) => f.endsWith(n)));
    expect(added).toHaveLength(2);
    expect(files.slice(-2)).toEqual(added); // they are the LAST two (forward-only)

    const db = new PGlite({ extensions: { citext } });
    try {
      await db.exec(read("tests/db/supabase-shim.sql"));
      for (const f of fresh) await db.exec(read(`supabase/migrations/${f}`));
      await db.exec(oldSeed());
      const ids: Record<string, string> = {};
      for (const r of ROLE_NAMES)
        ids[r] = await createUser(db, {
          userId: r.toLowerCase().replace(/\s+/g, ".") + ".t",
          role: r,
        });
      // --- real history ---
      const proj = (
        await db.query<{ id: string }>(
          "insert into projects (name) values ('Eco Vista') returning id",
        )
      ).rows[0].id;
      const plot = (
        await db.query<{ id: string }>(
          "insert into plots (project_id, plot_no) values ($1,'P1') returning id",
          [proj],
        )
      ).rows[0].id;
      const src = (
        await db.query<{ id: string }>(
          "select id from master_items where master_type = 'customer_source' limit 1",
        )
      ).rows[0].id;
      const cust = (
        await db.query<{ id: string }>(
          "insert into customers (name, source_id) values ('Asha', $1) returning id",
          [src],
        )
      ).rows[0].id;
      const m = async (t: string, l: string) =>
        (
          await db.query<{ id: string }>(
            "insert into master_items (master_type, label) values ($1,$2) returning id",
            [t, l],
          )
        ).rows[0].id;
      const type = await m("payment_type", "ZZ-TEST Type");
      const mode = await m("payment_mode", "ZZ-TEST Mode");
      type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
      const sa = (fn: (q: Q) => Promise<unknown>) =>
        asUser(db, ids["Sales Admin"], fn as never, { commit: true });
      const acc = (fn: (q: Q) => Promise<unknown>) =>
        asUser(db, ids["Accounts"], fn as never, { commit: true });
      let booking = "";
      await sa(async (q) => {
        booking = (await q("select public.rpc_reserve_plot($1,$2) id", [plot, cust])).rows[0]
          .id as string;
        await q("select public.rpc_confirm_booking($1, 2500, 0, 'emi')", [booking]);
      });
      await acc((q) =>
        q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [
          booking,
          cust,
          JSON.stringify([
            { seq: 1, dueDate: "2030-01-01", amount: 300.25 },
            { seq: 2, dueDate: "2030-02-01", amount: 100 },
          ]),
        ]),
      );
      const inst = (await db.query<{ id: string }>("select id from emi_instalments where seq = 1"))
        .rows[0].id;
      await acc((q) =>
        q("select public.rpc_record_payment($1,$2,100,$3,$4,'T','2026-10-05',$5,$6)", [
          booking,
          cust,
          type,
          mode,
          randomUUID(),
          inst,
        ]),
      );
      await db.query(
        "update settings set value = 'true'::jsonb where key = 'payments.gateway_enabled'",
      );
      await acc((q) =>
        q("select public.rpc_create_gateway_order($1,$2,25.5,$3,$4,$5,null)", [
          booking,
          cust,
          type,
          mode,
          randomUUID(),
        ]),
      );

      // --- fingerprint every existing public table ---
      const tables = (
        await db.query<{ t: string }>(
          "select tablename t from pg_tables where schemaname = 'public' order by 1",
        )
      ).rows.map((r) => r.t);
      const fp = async () => {
        const out: Record<string, string> = {};
        for (const t of tables)
          out[t] =
            String(
              (
                await db.query<{ h: string }>(
                  `select coalesce(md5(string_agg(x::text, ',' order by x::text)), '') h from public.${t} x`,
                )
              ).rows[0].h,
            ) +
            "/" +
            String(
              (await db.query<{ n: number }>(`select count(*)::int n from public.${t}`)).rows[0].n,
            );
        return out;
      };
      const before = await fp();
      const beforeViews =
        JSON.stringify((await db.query<R>("select * from booking_payment_totals")).rows) +
        JSON.stringify((await db.query<R>("select * from emi_instalment_state order by id")).rows) +
        JSON.stringify((await db.query<R>("select * from booking_emi_health")).rows);
      const rpBefore = (
        await db.query<{ h: string }>(
          "select md5(string_agg(x::text, ',' order by x::text)) h from role_permissions x where module_key <> 'expenses'",
        )
      ).rows[0].h;
      const pmBefore = (
        await db.query<{ h: string }>(
          "select md5(string_agg(x::text, ',' order by x::text)) h from permission_modules x where key <> 'expenses'",
        )
      ).rows[0].h;
      const mtBefore = (
        await db.query<{ h: string }>(
          "select md5(string_agg(x::text, ',' order by x::text)) h from master_types x where key <> 'expense_head'",
        )
      ).rows[0].h;
      const fnBefore = (
        await db.query<{ h: string }>(
          "select md5(string_agg(n.nspname||p.proname||md5(p.prosrc), ',' order by n.nspname, p.proname, p.oid)) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app')",
        )
      ).rows[0].h;

      for (const f of added) await db.exec(read(`supabase/migrations/${f}`));

      const after = await fp();
      const changed = tables.filter((t) => before[t] !== after[t]);
      expect(changed.sort()).toEqual(["master_types", "permission_modules", "role_permissions"]);
      expect(
        JSON.stringify((await db.query<R>("select * from booking_payment_totals")).rows) +
          JSON.stringify(
            (await db.query<R>("select * from emi_instalment_state order by id")).rows,
          ) +
          JSON.stringify((await db.query<R>("select * from booking_emi_health")).rows),
      ).toBe(beforeViews);
      // only additions in those three tables
      expect(
        (
          await db.query<{ h: string }>(
            "select md5(string_agg(x::text, ',' order by x::text)) h from role_permissions x where module_key <> 'expenses'",
          )
        ).rows[0].h,
      ).toBe(rpBefore);
      expect(
        (
          await db.query<{ h: string }>(
            "select md5(string_agg(x::text, ',' order by x::text)) h from permission_modules x where key <> 'expenses'",
          )
        ).rows[0].h,
      ).toBe(pmBefore);
      expect(
        (
          await db.query<{ h: string }>(
            "select md5(string_agg(x::text, ',' order by x::text)) h from master_types x where key <> 'expense_head'",
          )
        ).rows[0].h,
      ).toBe(mtBefore);
      // every pre-existing function is unchanged (only NEW functions were added)
      const fnNow = (
        await db.query<R>(
          "select md5(string_agg(n.nspname||p.proname||md5(p.prosrc), ',' order by n.nspname, p.proname, p.oid)) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app') and p.proname not in ('rpc_add_project_expense','project_expenses_guard','project_expenses_no_change')",
        )
      ).rows[0].h;
      expect(fnNow).toBe(fnBefore);
      // the intended permission data appeared for the EXISTING roles
      expect(
        (
          await db.query<R>(
            "select r.name, rp.can_view v, rp.can_add a, rp.can_edit e, rp.can_delete d from role_permissions rp join roles r on r.id = rp.role_id where rp.module_key = 'expenses' order by r.name",
          )
        ).rows,
      ).toEqual([
        { name: "Accounts", v: true, a: true, e: false, d: false },
        { name: "Management", v: true, a: false, e: false, d: false },
      ]);
      expect(
        (await db.query<R>("select released from permission_modules where key = 'expenses'"))
          .rows[0].released,
      ).toBe(true);
      expect(
        (await db.query<R>("select 1 from master_items where master_type = 'expense_head'")).rows,
      ).toEqual([]);
      // new objects exist and start empty / read-only; nothing was backfilled
      expect((await db.query<R>("select count(*)::int n from project_expenses")).rows[0].n).toBe(0);
      expect((await db.query<R>("select count(*)::int n from booking_emi_amounts")).rows[0].n).toBe(
        1,
      );
      // gateway flag and cron placeholder untouched
      expect(
        (await db.query<R>("select value from settings where key = 'payments.gateway_enabled'"))
          .rows[0].value,
      ).toBe(true);
      expect(
        (await db.query<R>("select value from settings where key = 'emi.daily_check_cron'")).rows[0]
          .value,
      ).toBe("0 19 * * *");
    } finally {
      await db.close();
    }
  });

  it("the two migrations contain no data-changing statement against existing financial tables, no price/outstanding/penalty, no cron, no gateway setting", () => {
    for (const n of NEW) {
      const f = migrationFiles().find((x) => x.endsWith(n))!;
      const sql = read(`supabase/migrations/${f}`);
      const code = sql
        .split("\n")
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n");
      expect(code).not.toMatch(
        /\b(update|delete from|truncate)\s+(public\.)?(payments|ledger_entries|receipts|receipt_counters|emi_|pg_|bookings|plots|customers)/i,
      );
      expect(code).not.toMatch(
        /insert\s+into\s+public\.(payments|ledger_entries|receipts|emi_|pg_|settings)/i,
      );
      expect(code).not.toMatch(/pg_cron|cron\.|payments\.gateway/i);
      expect(code).not.toMatch(/\b(outstanding|balance_due|billed|pending_amount|penalty)\b/i);
    }
  });
});
