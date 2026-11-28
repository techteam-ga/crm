// @vitest-environment node
import { citext } from "@electric-sql/pglite/contrib/citext";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { asUser, createUser, migrationFiles, ROLE_NAMES, seedSql } from "./helpers";

/**
 * Settings > Payment Gateway — MIGRATION SAFETY ON A POPULATED DATABASE. Applies the 24 earlier migrations, builds real history (booking, payment,
 * receipt, EMI, gateway order, a completed cancellation with a refund part), fingerprints EVERY table, then applies ONLY
 * 20270110100000_gateway_settings.sql: the only data change is ONE permission module row; the settings rows and every history table are untouched.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R = Record<string, any>;
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const NEW = "_gateway_settings.sql";
/** The seed as it was BEFORE this migration (hosted never re-runs seeds; the migration carries the module row). */
const oldSeed = () => seedSql().replace(/,\n\s*\('settings_gateway'[^\n]*\)/, "");

describe("gateway settings migration on a populated database", () => {
  it("is additive: every pre-existing table is byte-identical except permission_modules (+1 row); only two functions appear", async () => {
    const files = migrationFiles().filter((f) => f < "20270124").filter(
      (f) => !/_gateway_rate_limits|_associates_foundation/.test(f),
    ); // later migrations have their own safety test
    const fresh = files.filter((f) => !f.endsWith(NEW));
    expect(fresh).toHaveLength(24);
    expect(files.at(-1)!.endsWith(NEW)).toBe(true);
    const db = new PGlite({ extensions: { citext } });
    try {
      await db.exec(read("tests/db/supabase-shim.sql"));
      for (const f of fresh) await db.exec(read(`supabase/migrations/${f}`));
      await db.exec(oldSeed());
      expect(
        (
          await db.query<R>(
            "select count(*)::int n from permission_modules where key = 'settings_gateway'",
          )
        ).rows[0].n,
      ).toBe(0);
      const ids: Record<string, string> = {};
      for (const r of ROLE_NAMES)
        ids[r] = await createUser(db, {
          userId: r.toLowerCase().replace(/\s+/g, ".") + ".t",
          role: r,
        });
      const one = async <T = R>(s: string, p?: unknown[]) => (await db.query<T>(s, p)).rows[0] as T;
      const proj = (
        await one<{ id: string }>("insert into projects (name) values ('Eco Vista') returning id")
      ).id;
      const mkPlot = async (n: string) =>
        (
          await one<{ id: string }>(
            "insert into plots (project_id, plot_no) values ($1,$2) returning id",
            [proj, n],
          )
        ).id;
      const src = (
        await one<{ id: string }>(
          "select id from master_items where master_type = 'customer_source' limit 1",
        )
      ).id;
      const cust = (
        await one<{ id: string }>(
          "insert into customers (name, source_id) values ('Asha', $1) returning id",
          [src],
        )
      ).id;
      const m = async (t: string, l: string) =>
        (
          await one<{ id: string }>(
            "insert into master_items (master_type, label) values ($1,$2) returning id",
            [t, l],
          )
        ).id;
      const type = await m("payment_type", "ZZ-TEST Type");
      const mode = await m("payment_mode", "ZZ-TEST Mode");
      type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
      const as = (role: string, fn: (q: Q) => Promise<unknown>) =>
        asUser(db, ids[role], fn as never, { commit: true });
      const reserve = async (plot: string) => {
        let id = "";
        await as("Sales Admin", async (q) => {
          id = (await q("select public.rpc_reserve_plot($1,$2) id", [plot, cust])).rows[0]
            .id as string;
        });
        return id;
      };
      const booked = await reserve(await mkPlot("P1"));
      await as("Sales Admin", (q) =>
        q("select public.rpc_confirm_booking($1, 2500, 0, 'emi')", [booked]),
      );
      await as("Accounts", (q) =>
        q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [
          booked,
          cust,
          JSON.stringify([{ seq: 1, dueDate: "2030-01-01", amount: 300.25 }]),
        ]),
      );
      await as("Accounts", (q) =>
        q("select public.rpc_record_payment($1,$2,100,$3,$4,'T','2026-10-05',$5,null)", [
          booked,
          cust,
          type,
          mode,
          randomUUID(),
        ]),
      );
      await db.query(
        "update settings set value = 'true'::jsonb where key = 'payments.gateway_enabled'",
      );
      await as("Accounts", (q) =>
        q("select public.rpc_create_gateway_order($1,$2,25.5,$3,$4,$5,null)", [
          booked,
          cust,
          type,
          mode,
          randomUUID(),
        ]),
      );
      await db.query(
        "update settings set value = 'false'::jsonb where key = 'payments.gateway_enabled'",
      );
      const other = await reserve(await mkPlot("P2"));
      await as("Sales Admin", (q) =>
        q("select public.rpc_confirm_booking($1, 2500, 0, 'full')", [other]),
      );
      await as("Accounts", (q) =>
        q("select public.rpc_record_payment($1,$2,1000,$3,$4,'T2','2026-10-06',$5,null)", [
          other,
          cust,
          type,
          mode,
          randomUUID(),
        ]),
      );
      let caseId = "";
      await as("Super Admin", async (q) => {
        caseId = (
          await q(
            "select public.rpc_open_cancellation_case($1,'ZZ',0,null,false,null,null,null,'[]'::jsonb,'[{\"amount\":100,\"reason\":\"Admin\"}]'::jsonb,null,$2)->>'id' as id",
            [other, randomUUID()],
          )
        ).rows[0].id as string;
        await q("select public.rpc_approve_cancellation_case($1,null)", [caseId]);
        await q("select public.rpc_cancel_and_release($1)", [caseId]);
      });
      await as("Accounts", (q) =>
        q("select public.rpc_record_refund_payment($1, 400, '2026-10-07', 'NEFT-1', $2)", [
          caseId,
          randomUUID(),
        ]),
      );

      const tables = (
        await db.query<{ t: string }>(
          "select tablename t from pg_tables where schemaname = 'public' order by 1",
        )
      ).rows.map((r) => r.t);
      const fp = async () => {
        const out: Record<string, string> = {};
        for (const t of tables) {
          const h = await one<{ h: string; n: number }>(
            `select coalesce(md5(string_agg(x::text, ',' order by x::text)), '') h, count(*)::int n from public.${t} x`,
          );
          out[t] = `${h.h}/${h.n}`;
        }
        return out;
      };
      const fnMap = async () =>
        Object.fromEntries(
          (
            await db.query<{ k: string; h: string }>(
              "select n.nspname||'.'||p.oid::regprocedure::text k, md5(p.prosrc) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app')",
            )
          ).rows.map((r) => [r.k, r.h]),
        );
      const settingsBefore = (await db.query<R>("select * from settings order by key")).rows;
      const before = await fp();
      const beforeFn = await fnMap();

      await db.exec(read(`supabase/migrations/${files.at(-1)}`));

      const after = await fp();
      expect(tables.filter((t) => before[t] !== after[t])).toEqual(["permission_modules"]);
      expect((await db.query<R>("select * from settings order by key")).rows).toEqual(
        settingsBefore,
      ); // the settings rows are untouched
      expect(
        (
          await one<R>(
            "select count(*)::int n from permission_modules where key = 'settings_gateway'",
          )
        ).n,
      ).toBe(1);
      expect(
        await one<R>(
          "select released, sort_order from permission_modules where key = 'settings_gateway'",
        ),
      ).toEqual({ released: true, sort_order: 245 });
      expect(
        (
          await one<R>(
            "select count(*)::int n from role_permissions where module_key = 'settings_gateway'",
          )
        ).n,
      ).toBe(0); // granted to nobody
      const afterFn = await fnMap();
      expect(Object.keys(beforeFn).filter((k) => afterFn[k] !== beforeFn[k])).toEqual([]); // no existing function changed
      expect(
        Object.keys(afterFn)
          .filter((k) => !(k in beforeFn))
          .map((k) => k.replace(/\(.*$/, ""))
          .sort(),
      ).toEqual(["public.rpc_gateway_settings", "public.rpc_update_gateway_settings"]);
      // the existing history keeps working
      expect((await one<R>("select count(*)::int n from refund_payments")).n).toBe(1);
      expect(
        (
          await db.query<R>(
            "select value from settings where key like 'payments.gateway%' order by key",
          )
        ).rows,
      ).toEqual([{ value: false }, { value: "test" }]);
    } finally {
      await db.close();
    }
  });
});
