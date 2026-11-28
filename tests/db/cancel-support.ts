import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { asUser, createUser, freshDb, ROLE_NAMES, withRole } from "./helpers";

/** Shared fixtures for the Week 3D (cancellation) DB suites. PGlite + shim: one connection; nothing here is the real stack. */
export type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
export const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";
export const day = (o: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(Date.now() + o * 86_400_000),
  );

export type OpenOpts = Partial<{
  booking: string;
  reason: string;
  commission: number | string;
  commissionReason: string | null;
  gstApplicable: boolean;
  gstRate: number | string | null;
  gstBase: number | string | null;
  gstAmount: number | string | null;
  fees: unknown;
  others: unknown;
  red: string | null;
  key: string;
}>;

export async function cancelWorld() {
  const db = await freshDb();
  const ids: Record<string, string> = {};
  for (const r of ROLE_NAMES) ids[r] = await createUser(db, { userId: login(r), role: r });
  const projId = (
    await db.query<{ id: string }>("insert into projects (name) values ('Eco Vista') returning id")
  ).rows[0].id;
  const src = (
    await db.query<{ id: string }>(
      "select id from master_items where master_type = 'customer_source' limit 1",
    )
  ).rows[0].id;
  const cust = (
    await db.query<{ id: string }>(
      "insert into customers (name, source_id) values ('Asha Verma', $1) returning id",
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
  const mType = await m("payment_type", "ZZ-TEST Type");
  const mMode = await m("payment_mode", "ZZ-TEST Mode");
  let plotSeq = 0;

  const asRole = <T>(role: string, fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) =>
    asUser(db, ids[role], fn as never, c) as Promise<T>;
  const asSA = <T>(fn: (q: Q) => Promise<T>, commit = true) =>
    asRole("Super Admin", fn, { commit });
  const svc = <T>(fn: (q: Q) => Promise<T>) =>
    withRole(db, "service_role", null, fn as never, { commit: true }) as Promise<T>;
  const one = async (sql: string, p: unknown[] = []) =>
    (await db.query(sql, p)).rows[0] as Record<string, unknown>;
  const all = async (sql: string, p: unknown[] = []) =>
    (await db.query(sql, p)).rows as Record<string, unknown>[];
  const count = async (t: string) => Number((await one(`select count(*)::int n from ${t}`)).n);

  /** A reserved or booked booking (plan: emi | full) with its own plot. */
  async function booking(
    status: "reserved" | "booked",
    plan: "emi" | "full" = "full",
    customer = cust,
  ) {
    const plot = (
      await db.query<{ id: string }>(
        "insert into plots (project_id, plot_no) values ($1,$2) returning id",
        [projId, `P${++plotSeq}`],
      )
    ).rows[0].id;
    const id = await asRole(
      "Sales Admin",
      (q) =>
        q("select public.rpc_reserve_plot($1,$2) id", [plot, customer]).then(
          (r) => r.rows[0].id as string,
        ),
      { commit: true },
    );
    if (status === "booked")
      await asRole(
        "Sales Admin",
        (q) => q("select public.rpc_confirm_booking($1, 2500, 0, $2)", [id, plan]),
        { commit: true },
      );
    return { id, plot };
  }
  async function schedule(bookingId: string, plan: [number, number | string][]) {
    await asRole(
      "Accounts",
      (q) =>
        q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [
          bookingId,
          cust,
          JSON.stringify(plan.map(([o, a], i) => ({ seq: i + 1, dueDate: day(o), amount: a }))),
        ]),
      { commit: true },
    );
    return (
      await all("select id from emi_instalments where booking_id = $1 order by seq", [bookingId])
    ).map((r) => r.id as string);
  }
  const pay = (bookingId: string, amount: number | string, instalment: string | null = null) =>
    asRole(
      "Accounts",
      (q) =>
        q("select public.rpc_record_payment($1,$2,$3,$4,$5,'T',$6,$7,$8) r", [
          bookingId,
          cust,
          amount,
          mType,
          mMode,
          day(0),
          randomUUID(),
          instalment,
        ]),
      { commit: true },
    );

  // ---- gateway states (created / pending / posted / failed / needs_review) through the real functions ----
  let orderSeq = 0;
  async function gatewayOrder(bookingId: string, amount: number) {
    await db.query(
      "update settings set value = 'true'::jsonb where key = 'payments.gateway_enabled'",
    );
    const id = await asRole(
      "Accounts",
      (q) =>
        q("select public.rpc_create_gateway_order($1,$2,$3,$4,$5,$6,null) r", [
          bookingId,
          cust,
          amount,
          mType,
          mMode,
          randomUUID(),
        ]).then((r) => (r.rows[0].r as { id: string }).id),
      { commit: true },
    );
    const orderId = `order_zz_${++orderSeq}`;
    await svc((q) => q("select public.rpc_attach_gateway_order($1,$2)", [id, orderId]));
    return { id, orderId, paise: Math.round(amount * 100) };
  }
  const gwApply = (
    orderId: string,
    outcome: string,
    paise: number,
    o: { currency?: string; paymentId?: string } = {},
  ) =>
    svc((q) =>
      q(
        "select public.rpc_apply_gateway_event(null,null,$1,$2,$3,$4,$5,null,'server_fetch',null,$6) r",
        [
          orderId,
          o.paymentId ?? `pay_zz_${++orderSeq}`,
          outcome,
          paise,
          o.currency ?? "INR",
          outcome === "failed" ? "FAKE_FAILED" : null,
        ],
      ).then((r) => r.rows[0].r as { outcome: string }),
    );
  const gatewayStates = {
    created: (b: string) => gatewayOrder(b, 10),
    pending: async (b: string) => {
      const o = await gatewayOrder(b, 10);
      await svc((q) => q("select public.rpc_gateway_note_checkout($1)", [o.orderId]));
      return o;
    },
    posted: async (b: string, amount = 25) => {
      const o = await gatewayOrder(b, amount);
      await gwApply(o.orderId, "captured", o.paise);
      return o;
    },
    failed: async (b: string) => {
      const o = await gatewayOrder(b, 10);
      await gwApply(o.orderId, "failed", o.paise);
      return o;
    },
    needsReview: async (b: string) => {
      const o = await gatewayOrder(b, 10);
      await gwApply(o.orderId, "captured", o.paise + 1);
      return o;
    },
  };

  // ---- cancellation RPC wrappers ----
  const openArgs = (o: OpenOpts) => [
    o.booking,
    o.reason ?? "Customer withdrew",
    o.commission ?? 0,
    o.commissionReason ?? null,
    o.gstApplicable ?? false,
    o.gstRate ?? null,
    o.gstBase ?? null,
    o.gstAmount ?? null,
    JSON.stringify(o.fees ?? []),
    JSON.stringify(o.others ?? []),
    o.red ?? null,
    o.key ?? randomUUID(),
  ];
  const open = (q: Q, o: OpenOpts) =>
    q(
      "select public.rpc_open_cancellation_case($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12) r",
      openArgs(o),
    ).then(
      (r) =>
        r.rows[0].r as {
          id: string;
          state: string;
          replayed: boolean;
          paid_total: string;
          total_deductions: string;
          refund_amount: string | null;
          shortfall_amount: string | null;
        },
    );
  const openAsSA = (o: OpenOpts) => asSA((q) => open(q, o));
  const approve = (q: Q, id: string, remark: string | null = null) =>
    q("select public.rpc_approve_cancellation_case($1,$2) r", [id, remark]).then(
      (r) => r.rows[0].r as { state: string; replayed: boolean },
    );
  const withdraw = (q: Q, id: string, reason = "No longer needed") =>
    q("select public.rpc_withdraw_cancellation_case($1,$2) r", [id, reason]).then(
      (r) => r.rows[0].r as { state: string; replayed: boolean },
    );
  const execute = (q: Q, id: string) =>
    q("select public.rpc_cancel_and_release($1) r", [id]).then(
      (r) =>
        r.rows[0].r as { state: string; replayed: boolean; needs_review_transactions?: number },
    );
  /** 3D-D: record one refund part (the only write path). */
  const refund = (
    q: Q,
    caseId: string,
    amount: number | string,
    o: Partial<{ paidOn: string; ref: string | null; key: string }> = {},
  ) =>
    q("select public.rpc_record_refund_payment($1,$2,$3,$4,$5) r", [
      caseId,
      amount,
      o.paidOn ?? day(0),
      o.ref ?? null,
      o.key ?? randomUUID(),
    ]).then(
      (r) =>
        r.rows[0].r as {
          id: string;
          replayed: boolean;
          case_id: string;
          amount: string | number;
          refunded_amount: string | number;
          remaining_amount: string | number;
          refund_status?: string;
        },
    );
  /** A COMPLETED case (booking cancelled, plot released): `paid` manual payment, one other deduction of `ded` (0 = none). */
  async function completedCase(paid: number | string = 1000, ded: number | string = 0) {
    const b = await booking("booked");
    if (Number(paid) > 0) await pay(b.id, paid);
    const c = await openAsSA({
      booking: b.id,
      others: Number(ded) > 0 ? [{ amount: ded, reason: "Admin charge" }] : [],
    });
    await asSA((q) => approve(q, c.id));
    await asSA((q) => execute(q, c.id));
    return { b, c };
  }
  const summary = async (caseId: string) =>
    (await one(
      "select state, approved_refund_amount::text approved, refunded_amount::text refunded, remaining_amount::text remaining, refund_status status, refund_payment_count n from cancellation_refund_summary where case_id = $1",
      [caseId],
    )) as {
      state: string;
      approved: string | null;
      refunded: string | null;
      remaining: string | null;
      status: string | null;
      n: number | null;
    };
  const caseRow = async (id: string) =>
    (await one(
      "select state, refund_amount::text r, shortfall_amount::text s, paid_total::text p, total_deductions::text t, approved_by, executed_by, withdrawn_by from cancellation_cases where id = $1",
      [id],
    )) as {
      state: string;
      r: string | null;
      s: string | null;
      p: string;
      t: string;
      approved_by: string | null;
      executed_by: string | null;
      withdrawn_by: string | null;
    };
  const bookingState = async (id: string) =>
    (await one(
      "select b.status bs, p.status ps, b.cancelled_at is not null has_c from bookings b join plots p on p.id = b.plot_id where b.id = $1",
      [id],
    )) as { bs: string; ps: string; has_c: boolean };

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
        one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)), '') h from pg_transactions p",
        ),
        one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)), '') h from pg_webhook_events p",
        ),
        one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)), '') h from emi_instalments p",
        ),
        one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)), '') h from emi_allocations p",
        ),
        one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)), '') h from emi_status_history p",
        ),
        one(
          "select coalesce(md5(string_agg(p::text, ',' order by id)), '') h from emi_red_approvals p",
        ),
      ]),
    );

  return {
    db,
    ids,
    projId,
    cust,
    mType,
    mMode,
    asRole,
    asSA,
    svc,
    one,
    all,
    count,
    booking,
    schedule,
    pay,
    gatewayStates,
    gatewayOrder,
    gwApply,
    open,
    openAsSA,
    approve,
    withdraw,
    execute,
    refund,
    completedCase,
    summary,
    caseRow,
    bookingState,
    moneyFingerprint,
  };
}
export type World = Awaited<ReturnType<typeof cancelWorld>>;
export type { PGlite };
