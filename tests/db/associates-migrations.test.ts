// @vitest-environment node
import { citext } from "@electric-sql/pglite/contrib/citext";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { asUser, createUser, migrationFiles, ROLE_NAMES, seedSql } from "./helpers";

/**
 * Week 4 / 4A associates — MIGRATION SAFETY ON A POPULATED DATABASE (the hosted DEV situation: 26 migrations, seed applied with the associates
 * module UNRELEASED). Builds real Week 2-3 history, fingerprints EVERY table and function, then applies ONLY
 * 20270124100000_associates_foundation.sql. Expected: exactly one existing row changes (permission_modules 'associates' released); every other
 * table, every existing function, every setting and every grant is unchanged; the three new tables start with only the placeholder counter row.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R = Record<string, any>;
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const NEW = "_associates_foundation.sql";
/** The seed as it was applied to hosted DEV: the associates module was not yet released. */
const oldSeed = () =>
  seedSql().replace(
    "('associates',         'Associates & Team',         60, true, ",
    "('associates',         'Associates & Team',         60, false,",
  );

describe("4A associates migration on a populated database", () => {
  it("is additive: only permission_modules changes (associates released); no existing function, setting or grant changes", async () => {
    // Later milestones (4B+) add migrations AFTER 4A; this test only replays the history up to and including 4A.
    const all = migrationFiles();
    const idx = all.findIndex((f) => f.endsWith(NEW));
    const files = all.slice(0, idx + 1);
    const fresh = files.filter((f) => !f.endsWith(NEW));
    expect(fresh).toHaveLength(26);
    expect(files.at(-1)!.endsWith(NEW)).toBe(true);
    const db = new PGlite({ extensions: { citext } });
    try {
      await db.exec(read("tests/db/supabase-shim.sql"));
      for (const f of fresh) await db.exec(read(`supabase/migrations/${f}`));
      await db.exec(oldSeed());
      expect(
        (
          await db.query<R>(
            "select count(*)::int n from pg_tables where tablename like 'associate%'",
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
      const grantsBefore = (
        await db.query<R>("select * from role_permissions order by role_id, module_key")
      ).rows;
      const modulesBefore = (
        await db.query<R>(
          "select key, label, sort_order, srs_refs from permission_modules order by key",
        )
      ).rows;
      expect(
        (await one<R>("select released from permission_modules where key = 'associates'")).released,
      ).toBe(false); // hosted state before the push
      const before = await fp();
      const beforeFn = await fnMap();

      await db.exec(read(`supabase/migrations/${files.at(-1)}`));

      const after = await fp();
      // exactly ONE existing table changes, and in it exactly the associates row's released flag
      expect(tables.filter((t) => before[t] !== after[t])).toEqual(["permission_modules"]);
      expect(
        (
          await db.query<R>("select key from permission_modules where released order by key")
        ).rows.map((r) => r.key),
      ).toContain("associates");
      expect((await one<R>("select count(*)::int n from permission_modules")).n).toBe(
        modulesBefore.length,
      );
      expect(
        (
          await db.query<R>(
            "select key, label, sort_order, srs_refs from permission_modules order by key",
          )
        ).rows,
      ).toEqual(modulesBefore);
      expect((await db.query<R>("select * from settings order by key")).rows).toEqual(
        settingsBefore,
      );
      expect(
        (await db.query<R>("select * from role_permissions order by role_id, module_key")).rows,
      ).toEqual(grantsBefore);
      const afterFn = await fnMap();
      expect(Object.keys(beforeFn).filter((k) => afterFn[k] !== beforeFn[k])).toEqual([]); // no existing function changed
      expect(
        Object.keys(afterFn)
          .filter((k) => !(k in beforeFn))
          .map((k) => k.replace(/\(.*$/, ""))
          .sort(),
      ).toEqual([
        "app.app.associate_code_counters_guard",
        "app.app.associate_in_scope",
        "app.app.associate_rank_consistency",
        "app.app.associate_rank_history_no_change",
        "app.app.associates_guard",
        "app.app.associates_no_truncate",
        "public.rpc_create_associate",
        "public.rpc_deactivate_associate",
        "public.rpc_set_associate_login",
        "public.rpc_update_associate",
      ]);
      // new tables: empty except the placeholder counter row; RLS on; anon has nothing
      expect((await one<R>("select count(*)::int n from associates")).n).toBe(0);
      expect((await one<R>("select count(*)::int n from associate_rank_history")).n).toBe(0);
      expect(
        await one<R>(
          "select series, prefix, last_seq::int s, is_placeholder from associate_code_counters",
        ),
      ).toEqual({
        series: "default",
        prefix: "DEV-ASC-",
        s: 0,
        is_placeholder: true,
      });
      for (const t of ["associates", "associate_rank_history", "associate_code_counters"])
        expect(
          await one<R>(
            `select relrowsecurity r, has_table_privilege('anon','public.${t}','select') n, has_table_privilege('authenticated','public.${t}','insert') i from pg_class where relname = '${t}'`,
          ),
          t,
        ).toEqual({ r: true, n: false, i: false });
      // ranks stay read-only and untouched; existing history keeps working
      expect((await one<R>("select count(*)::int n from ranks")).n).toBe(9);
      expect((await one<R>("select count(*)::int n from refund_payments")).n).toBe(1);
    } finally {
      await db.close();
    }
  });
});
