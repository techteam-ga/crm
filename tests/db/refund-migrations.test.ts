// @vitest-environment node
import { citext } from "@electric-sql/pglite/contrib/citext";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { asUser, createUser, migrationFiles, ROLE_NAMES, seedSql } from "./helpers";

/**
 * Week 3 / 3D-D — MIGRATION SAFETY ON A POPULATED DATABASE. Applies the 23 earlier migrations, builds real history (bookings, payments, receipts, EMI,
 * a gateway order and a COMPLETED cancellation case), fingerprints EVERY table, then applies ONLY 20270103100000_refund_payments.sql and proves it is
 * additive: no existing row changed; the only new data is the three reference rows justified by Q2 / Q3.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R = Record<string, any>;
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const NEW = "_refund_payments.sql";

/** The seed as it was BEFORE 3D-D (hosted never re-runs seeds; the migration carries the data for existing roles). */
const oldSeed = () =>
  seedSql()
    .replace(/,\n\s*\('cancellation\.record_refund', 'accounts'[^\n]*\)\n/, "\n")
    .replace(/,\n\s*\('Accounts','cancellation\.record_refund'\)/, "");

describe("3D-D migration on a populated database", () => {
  it("is additive: every pre-existing table is byte-identical except the three justified reference tables; the new objects exist", async () => {
    const files = migrationFiles().filter((f) => f < "20270124").filter(
      (f) => !/_gateway_settings|_gateway_rate_limits|_associates_foundation/.test(f),
    ); // later migrations have their own safety test
    const fresh = files.filter((f) => !f.endsWith(NEW));
    expect(fresh).toHaveLength(23);
    expect(files.at(-1)!.endsWith(NEW)).toBe(true);

    const db = new PGlite({ extensions: { citext } });
    try {
      await db.exec(read("tests/db/supabase-shim.sql"));
      for (const f of fresh) await db.exec(read(`supabase/migrations/${f}`));
      await db.exec(oldSeed());
      expect(
        (
          await db.query<R>(
            "select count(*)::int n from permission_actions where key = 'cancellation.record_refund'",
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
      // a COMPLETED cancellation case on another booking (refund 900.00)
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
      expect(
        (await one<R>("select state from cancellation_cases where id = $1", [caseId])).state,
      ).toBe("completed");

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
      const views = async () =>
        JSON.stringify(
          await Promise.all([
            db.query<R>("select * from booking_payment_totals order by booking_id"),
            db.query<R>("select * from customer_ledger order by id"),
            db.query<R>("select * from customer_ledger_totals order by customer_id"),
            db.query<R>("select * from emi_instalment_state order by id"),
            db.query<R>("select * from booking_emi_amounts order by booking_id"),
            // the 3D-A columns of the refund summary (the migration only APPENDS columns)
            db.query<R>(
              "select case_id, booking_id, customer_id, state, amount_paid, total_deductions, calculated_refund_amount, approved_refund_amount, shortfall_amount from cancellation_refund_summary order by case_id",
            ),
          ]).then((r) => r.map((x) => x.rows)),
        );
      const fnMap = async () =>
        Object.fromEntries(
          (
            await db.query<{ k: string; h: string }>(
              "select n.nspname||'.'||p.oid::regprocedure::text k, md5(p.prosrc) h from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app')",
            )
          ).rows.map((r) => [r.k, r.h]),
        );
      const before = await fp();
      const beforeViews = await views();
      const beforeFn = await fnMap();
      const grantsBefore = await one<R>(
        "select (select count(*)::int from permission_actions) a, (select count(*)::int from role_action_grants) g, (select count(*)::int from ledger_entry_types) t",
      );

      await db.exec(read(`supabase/migrations/${files.at(-1)}`));

      const after = await fp();
      const changed = tables.filter((t) => before[t] !== after[t]);
      expect(changed.sort()).toEqual([
        "ledger_entry_types",
        "permission_actions",
        "role_action_grants",
      ]);
      expect(await views()).toBe(beforeViews);
      const grantsAfter = await one<R>(
        "select (select count(*)::int from permission_actions) a, (select count(*)::int from role_action_grants) g, (select count(*)::int from ledger_entry_types) t",
      );
      expect(grantsAfter).toEqual({
        a: grantsBefore.a + 1,
        g: grantsBefore.g + 1,
        t: grantsBefore.t + 1,
      }); // exactly: the action, its Accounts grant, the 'refund' ledger type
      expect(
        await one<R>(
          "select a.module_key from permission_actions a where a.key = 'cancellation.record_refund'",
        ),
      ).toEqual({ module_key: "accounts" });
      expect(
        (
          await db.query<R>(
            "select r.name from role_action_grants g join roles r on r.id = g.role_id where g.action_key = 'cancellation.record_refund'",
          )
        ).rows,
      ).toEqual([{ name: "Accounts" }]);
      expect(
        await one<R>(
          "select side, is_placeholder from ledger_entry_types where entry_type = 'refund'",
        ),
      ).toEqual({ side: "debit", is_placeholder: false });

      // functions: ONLY these changed or appeared
      const afterFn = await fnMap();
      const changedFns = Object.keys(beforeFn)
        .filter((k) => afterFn[k] !== beforeFn[k])
        .sort();
      const norm = (k: string) => k.replace(/\(.*$/, "").replace(/^app\.app\./, "app.");
      expect(changedFns.map(norm)).toEqual(["app.ledger_matches_source", "app.write_audit"]);
      expect(
        Object.keys(afterFn)
          .filter((k) => !(k in beforeFn))
          .map(norm)
          .sort(),
      ).toEqual([
        "app.refund_payments_guard",
        "app.refund_requires_ledger",
        "public.rpc_record_refund_payment",
      ]);
      expect(Object.keys(beforeFn).filter((k) => !(k in afterFn))).toEqual([]);

      // new objects; nothing written: no refund part, no refund Debit, no audit row from the migration
      expect(
        (
          await one<R>(
            "select count(*)::int n from pg_tables where schemaname = 'public' and tablename = 'refund_payments'",
          )
        ).n,
      ).toBe(1);
      expect((await one<R>("select count(*)::int n from refund_payments")).n).toBe(0);
      expect(
        (await one<R>("select count(*)::int n from ledger_entries where entry_type = 'refund'")).n,
      ).toBe(0);
      expect(
        (
          await one<R>(
            "select count(*)::int n from audit_logs where action like 'refund%' or action = 'cancellation.refund_recorded'",
          )
        ).n,
      ).toBe(0);
      // hardening: the amount-paid helper is no longer executable by end users
      expect(
        await one<R>(
          "select has_function_privilege('authenticated', 'app.booking_paid_basis(uuid)', 'execute') a, has_function_privilege('service_role', 'app.booking_paid_basis(uuid)', 'execute') s",
        ),
      ).toEqual({ a: false, s: true });

      // the existing completed case keeps working: Accounts can now record its refund, the Debit is created, credits are untouched
      const credits = await one<R>(
        "select count(*)::int n, md5(string_agg(l::text, ',' order by id)) h from ledger_entries l where entry_type = 'payment'",
      );
      await as("Accounts", (q) =>
        q("select public.rpc_record_refund_payment($1, 900, '2026-10-07', 'NEFT-1', $2)", [
          caseId,
          randomUUID(),
        ]),
      );
      expect(
        await one<R>(
          "select count(*)::int n, md5(string_agg(l::text, ',' order by id)) h from ledger_entries l where entry_type = 'payment'",
        ),
      ).toEqual(credits);
      expect(
        await one<R>(
          "select refund_status s, remaining_amount::text r from cancellation_refund_summary where case_id = $1",
          [caseId],
        ),
      ).toEqual({ s: "paid", r: "0.00" });
    } finally {
      await db.close();
    }
  });
});
