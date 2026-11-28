// @vitest-environment node
import { citext } from "@electric-sql/pglite/contrib/citext";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { asUser, createUser, migrationFiles, ROLE_NAMES, seedSql } from "./helpers";

/**
 * Week 3 / 3D-A..C — MIGRATION SAFETY ON A POPULATED DATABASE. Applies every earlier migration (20), builds real financial history
 * (booking, payment, EMI schedule + allocation, gateway order), fingerprints EVERY existing table, then applies ONLY the three 3D migrations and
 * proves they are additive: no pre-existing row changed (new nullable columns aside), nothing backfilled, no case created, existing EMI/payment
 * views unchanged for active bookings.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R = Record<string, any>;
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const NEW = [
  "_cancellation_foundation.sql",
  "_cancellation_workflow.sql",
  "_cancellation_execution.sql",
];

describe("3D migrations on a populated database", () => {
  it("are additive: existing history is untouched, new objects exist, no case is created, only transition metadata is added", async () => {
    const files = migrationFiles().filter((f) => f < "20270124").filter(
      (f) =>
        !/_refund_payments|_gateway_settings|_gateway_rate_limits|_associates_foundation/.test(f),
    ); // later migrations have their own safety tests
    const fresh = files.filter((f) => !NEW.some((n) => f.endsWith(n)));
    const added = files.filter((f) => NEW.some((n) => f.endsWith(n)));
    expect(fresh).toHaveLength(20);
    expect(added).toHaveLength(3);
    expect(files.slice(-3)).toEqual(added);

    const db = new PGlite({ extensions: { citext } });
    try {
      await db.exec(read("tests/db/supabase-shim.sql"));
      for (const f of fresh) await db.exec(read(`supabase/migrations/${f}`));
      await db.exec(seedSql());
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
      const reserved = await reserve(await mkPlot("P2"));
      await as("Accounts", (q) =>
        q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [
          booked,
          cust,
          JSON.stringify([
            { seq: 1, dueDate: "2020-01-01", amount: 300.25 },
            { seq: 2, dueDate: "2030-02-01", amount: 100 },
          ]),
        ]),
      );
      const inst = (await one<{ id: string }>("select id from emi_instalments where seq = 1")).id;
      await as("Accounts", (q) =>
        q("select public.rpc_record_payment($1,$2,100,$3,$4,'T','2026-10-05',$5,$6)", [
          booked,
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
      await as("Accounts", (q) =>
        q("select public.rpc_create_gateway_order($1,$2,25.5,$3,$4,$5,null)", [
          booked,
          cust,
          type,
          mode,
          randomUUID(),
        ]),
      );
      expect(reserved).toBeTruthy();

      const tables = (
        await db.query<{ t: string }>(
          "select tablename t from pg_tables where schemaname = 'public' order by 1",
        )
      ).rows.map((r) => r.t);
      // new nullable columns / view columns are projected away so only EXISTING data is compared
      const fp = async () => {
        const out: Record<string, string> = {};
        for (const t of tables) {
          const h = await one<{ h: string; n: number }>(
            `select coalesce(md5(string_agg((to_jsonb(x) - 'cancelled_at' - 'cancelled_by')::text, ',' order by (to_jsonb(x) - 'cancelled_at' - 'cancelled_by')::text)), '') h, count(*)::int n from public.${t} x`,
          );
          out[t] = `${h.h}/${h.n}`;
        }
        return out;
      };
      const views = async () =>
        JSON.stringify(
          await Promise.all([
            db.query<R>("select * from booking_payment_totals order by booking_id"),
            db.query<R>(
              "select (to_jsonb(x) - 'is_closed')::text j from emi_instalment_state x order by id",
            ),
            db.query<R>("select * from booking_emi_health order by booking_id"),
            db.query<R>(
              "select (to_jsonb(x) - 'is_closed')::text j from booking_emi_amounts x order by booking_id",
            ),
          ]).then((r) => r.map((x) => x.rows)),
        );
      const fnMap = async () =>
        Object.fromEntries(
          (
            await db.query<{ k: string; h: string }>(
              "select n.nspname||'.'||p.proname||'/'||p.oid::regprocedure::text k, md5(p.prosrc) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app')",
            )
          ).rows.map((r) => [r.k, r.h]),
        );
      const before = await fp();
      const beforeViews = await views();
      const beforeFn = await fnMap();
      const trBefore = (
        await one<{ n: number }>("select count(*)::int n from plot_status_transitions")
      ).n;

      for (const f of added) await db.exec(read(`supabase/migrations/${f}`));

      const after = await fp();
      expect(tables.filter((t) => before[t] !== after[t])).toEqual(["plot_status_transitions"]);
      expect(
        (await one<{ n: number }>("select count(*)::int n from plot_status_transitions")).n,
      ).toBe(trBefore + 2);
      expect(await views()).toBe(beforeViews);
      const afterFn = await fnMap();
      const changedFns = Object.keys(beforeFn)
        .filter((k) => afterFn[k] !== beforeFn[k])
        .map((k) => k.split("/")[0])
        .sort();
      expect(changedFns).toEqual(
        [
          "app.bookings_guard",
          "app.emi_health_as_of",
          "app.write_audit",
          "public.rpc_decide_emi_red",
          "public.booking_emi_amounts",
        ]
          .filter((k) => changedFns.includes(k))
          .sort(),
      );
      expect(changedFns).toEqual(
        expect.arrayContaining([
          "app.bookings_guard",
          "app.emi_health_as_of",
          "app.write_audit",
          "public.rpc_decide_emi_red",
        ]),
      );
      // nothing backfilled
      for (const t of [
        "cancellation_cases",
        "cancellation_government_fees",
        "cancellation_other_deductions",
      ])
        expect((await one<{ n: number }>(`select count(*)::int n from ${t}`)).n).toBe(0);
      expect(
        (
          await one<{ n: number }>(
            "select count(*)::int n from bookings where cancelled_at is not null or cancelled_by is not null or status = 'cancelled'",
          )
        ).n,
      ).toBe(0);
      expect(
        (
          await one<{ n: number }>(
            "select count(*)::int n from audit_logs where action like 'cancellation%'",
          )
        ).n,
      ).toBe(0);
      // intended objects
      const objs = (
        await db.query<{ t: string }>(
          "select table_name t from information_schema.tables where table_schema = 'public' and table_name like 'cancellation%' order by 1",
        )
      ).rows.map((r) => r.t);
      expect(objs).toEqual([
        "cancellation_cases",
        "cancellation_government_fees",
        "cancellation_other_deductions",
        "cancellation_refund_summary",
      ]);
      expect(
        (
          await one<{ b: string }>(
            "select app.booking_paid_basis((select id from bookings where status = 'booked'))::text b",
          )
        ).b,
      ).toBeTruthy();
      // existing active bookings keep working
      await as("Accounts", (q) =>
        q("select public.rpc_record_payment($1,$2,10,$3,$4,'T2','2026-10-06',$5,null)", [
          booked,
          cust,
          type,
          mode,
          randomUUID(),
        ]),
      );
      // no refund-payment object and no ledger/receipt change from the migrations themselves
      expect(
        (
          await one<{ n: number }>(
            "select count(*)::int n from pg_tables where schemaname = 'public' and tablename ~ 'refund'",
          )
        ).n,
      ).toBe(0);
    } finally {
      await db.close();
    }
  });
});
