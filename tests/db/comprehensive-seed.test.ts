import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, freshDb } from "./helpers";

const ROOT = process.cwd();
const COMPREHENSIVE_SEED_PATH = path.join(ROOT, "supabase", "seeds", "comprehensive_seed.sql");

const U_SUPER_ADMIN = "20000000-0000-4000-8000-000000000001";
const U_MANAGEMENT = "20000000-0000-4000-8000-000000000003";
const U_ACCOUNTS = "20000000-0000-4000-8000-000000000004";
const U_SALES_ADMIN = "20000000-0000-4000-8000-000000000005";
const U_DELEGATED_ADMIN = "20000000-0000-4000-8000-000000000006";
const U_AUDITOR = "20000000-0000-4000-8000-000000000007";
const U_ADVISOR_LEAD = "20000000-0000-4000-8000-000000000008";
const U_ADVISOR_MID = "20000000-0000-4000-8000-000000000009";
const U_ADVISOR_UNLINKED = "20000000-0000-4000-8000-000000000010";
const U_ADVISOR_FROZEN = "20000000-0000-4000-8000-000000000011";
const U_CUSTOMER_ACTIVE = "20000000-0000-4000-8000-000000000012";
const U_CUSTOMER_UNLINKED = "20000000-0000-4000-8000-000000000013";
const U_INVESTOR = "20000000-0000-4000-8000-000000000014";
const U_INVESTOR_BOOKINGS = "20000000-0000-4000-8000-000000000015";
const U_INACTIVE_USER = "20000000-0000-4000-8000-000000000020";
const U_INACTIVE_ROLE = "20000000-0000-4000-8000-000000000021";

describe("Comprehensive seed dataset & invariants", () => {
  let db: PGlite;
  let seedSql: string;

  beforeAll(async () => {
    seedSql = fs.readFileSync(COMPREHENSIVE_SEED_PATH, "utf8");
    db = await freshDb();
    await db.exec(seedSql);
  });

  afterAll(async () => {
    await db.close();
  });

  it("is idempotent when executed a second time", async () => {
    const countQuery = `
      select
        (select count(*) from public.users)::text as users,
        (select count(*) from public.roles)::text as roles,
        (select count(*) from public.associates)::text as associates,
        (select count(*) from public.projects)::text as projects,
        (select count(*) from public.plots)::text as plots,
        (select count(*) from public.customers)::text as customers,
        (select count(*) from public.bookings)::text as bookings,
        (select count(*) from public.payments)::text as payments,
        (select count(*) from public.cancellation_cases)::text as cancellations
    `;

    const before = await db.query<Record<string, string>>(countQuery);
    await expect(db.exec(seedSql)).resolves.toBeDefined();
    const after = await db.query<Record<string, string>>(countQuery);

    expect(after.rows[0]).toEqual(before.rows[0]);
  });

  it("covers all roles, panels, scopes, active/inactive states, and all 19 modules", async () => {
    const roles = await db.query<{
      name: string;
      panel: string;
      is_system: boolean;
      is_active: boolean;
    }>(`select name, panel, is_system, is_active from public.roles order by name`);

    expect(roles.rows.length).toBe(12); // + "Associate Applicant" (20270509100000_associate_onboarding)
    const panels = new Set(roles.rows.map((r) => r.panel));
    expect(panels).toEqual(new Set(["admin", "advisor", "customer", "investor"]));
    expect(roles.rows.some((r) => !r.is_active && r.name === "Legacy Trainee Role")).toBe(true);
    expect(roles.rows.some((r) => !r.is_system && r.name === "Delegated User Admin")).toBe(true);
    expect(roles.rows.some((r) => !r.is_system && r.name === "Compliance Auditor")).toBe(true);
    expect(roles.rows.some((r) => !r.is_system && r.name === "Investor With Bookings")).toBe(true);

    const scopes = await db.query<{ data_scope: string }>(
      `select distinct data_scope from public.role_permissions order by data_scope`,
    );
    expect(scopes.rows.map((s) => s.data_scope)).toEqual(["all", "own", "self_downline"]);

    const totalModules = await db.query<{ cnt: string }>(
      `select count(*)::text as cnt from public.permission_modules`,
    );
    expect(Number(totalModules.rows[0].cnt)).toBe(20); // 19 SRS modules + settings_gateway-era additions (late_penalty module from the finance phase)

    const superReleasedMissing = await asUser(db, U_SUPER_ADMIN, (q) =>
      q(`
        select count(*)::text as cnt
        from public.permission_modules pm
        where pm.released and not app.has_permission(pm.key, 'view')
      `),
    );
    expect(Number((superReleasedMissing.rows[0] as { cnt: string }).cnt)).toBe(0);

    const rpModules = await db.query<{ cnt: string }>(
      `select count(distinct module_key)::text as cnt from public.role_permissions`,
    );
    expect(Number(rpModules.rows[0].cnt)).toBeGreaterThanOrEqual(16);
  });

  it("covers all 21 user accounts and auth/security edge cases", async () => {
    const users = await db.query<{
      user_id: string;
      status: string;
      must_change_password: boolean;
      failed_login_count: number;
      locked_until: string | null;
    }>(
      `select user_id, status, must_change_password, failed_login_count, locked_until::text
       from public.users`,
    );

    expect(users.rows.length).toBe(21);
    expect(users.rows.some((u) => u.must_change_password)).toBe(true);
    expect(users.rows.some((u) => u.status === "inactive")).toBe(true);
    expect(users.rows.some((u) => u.failed_login_count >= 5 && u.locked_until !== null)).toBe(true);
    expect(users.rows.some((u) => u.failed_login_count > 0 && u.failed_login_count < 5)).toBe(true);
  });

  it("covers all 5 master types (active + inactive) and all 9 associate ranks", async () => {
    const masters = await db.query<{
      key: string;
      active_cnt: string;
      inactive_cnt: string;
    }>(`
      select mt.key,
        count(*) filter (where mi.is_active)::text as active_cnt,
        count(*) filter (where not mi.is_active)::text as inactive_cnt
      from public.master_types mt
      left join public.master_items mi on mi.master_type = mt.key
      group by mt.key
      order by mt.key
    `);

    expect(masters.rows.length).toBe(6);
    // associate_document_type is seeded by its migration (PLACEHOLDER, all active), not by the comprehensive seed
    for (const row of masters.rows.filter((r) => r.key !== "associate_document_type")) {
      expect(Number(row.active_cnt)).toBeGreaterThanOrEqual(4);
      expect(Number(row.inactive_cnt)).toBeGreaterThanOrEqual(1);
    }

    const ranks = await db.query<{
      code: string;
      assoc_cnt: string;
    }>(`
      select r.code, count(a.id)::text as assoc_cnt
      from public.ranks r
      left join public.associates a on a.rank_id = r.id
      group by r.code, r.level
      order by r.level
    `);

    expect(ranks.rows.length).toBe(9);
    for (const r of ranks.rows) {
      expect(Number(r.assoc_cnt)).toBeGreaterThanOrEqual(1);
    }

    const assocStats = await db.query<{
      total: string;
      inactive: string;
      with_gst: string;
      edited: string;
      with_login: string;
    }>(`
      select
        count(*)::text as total,
        count(*) filter (where status = 'inactive')::text as inactive,
        count(*) filter (where gst is not null)::text as with_gst,
        count(*) filter (where updated_by is not null)::text as edited,
        count(*) filter (where user_id is not null)::text as with_login
      from public.associates
    `);
    expect(Number(assocStats.rows[0].total)).toBe(30);
    expect(Number(assocStats.rows[0].inactive)).toBeGreaterThanOrEqual(2);
    expect(Number(assocStats.rows[0].with_gst)).toBeGreaterThanOrEqual(3);
    expect(Number(assocStats.rows[0].edited)).toBeGreaterThanOrEqual(1);
    expect(Number(assocStats.rows[0].with_login)).toBeGreaterThanOrEqual(3);
  });

  it("covers projects, plots, expenses, customers, nominees, and KYC documents", async () => {
    const projects = await db.query<{
      name: string;
      plot_cnt: string;
    }>(`
      select p.name, count(pl.id)::text as plot_cnt
      from public.projects p
      left join public.plots pl on pl.project_id = p.id
      group by p.name
      order by p.name
    `);
    expect(projects.rows.length).toBe(4);
    expect(projects.rows.find((p) => p.name.includes("Meadows"))?.plot_cnt).toBe("30");
    expect(projects.rows.find((p) => p.name.includes("Horizon"))?.plot_cnt).toBe("0");

    const plotStatuses = await db.query<{ status: string }>(
      `select distinct status::text from public.plots order by status`,
    );
    expect(plotStatuses.rows.map((r) => r.status)).toEqual([
      "available",
      "blocked",
      "booked",
      "reserved",
    ]);

    const expenses = await db.query<{ cnt: string }>(
      `select count(*)::text as cnt from public.project_expenses`,
    );
    expect(Number(expenses.rows[0].cnt)).toBeGreaterThanOrEqual(8);

    const kycTypes = await db.query<{ content_type: string }>(
      `select distinct content_type from public.customer_documents order by content_type`,
    );
    expect(kycTypes.rows.map((r) => r.content_type)).toEqual([
      "application/pdf",
      "image/jpeg",
      "image/png",
    ]);
  });

  it("covers bookings, EMI health/status/decisions, payments, receipts, ledger, gateway, cancellations & audit", async () => {
    const bookingStatuses = await db.query<{ status: string }>(
      `select distinct status::text from public.bookings order by status`,
    );
    expect(bookingStatuses.rows.map((r) => r.status)).toEqual([
      "booked",
      "cancelled",
      "released",
      "reserved",
    ]);

    const emiHealth = await db.query<{ colour: string | null }>(`
      select distinct latest.colour::text as colour
      from public.bookings b
      left join lateral (
        select h.colour
        from public.emi_status_history h
        where h.booking_id = b.id
        order by h.as_of desc, h.recorded_at desc
        limit 1
      ) latest on true
      where b.payment_plan = 'emi'
    `);
    expect(new Set(emiHealth.rows.map((r) => r.colour))).toEqual(
      new Set(["green", "orange", "yellow", "red", null]),
    );

    const emiStatuses = await db.query<{ status: string }>(
      `select distinct status::text from public.emi_instalment_state order by status`,
    );
    expect(emiStatuses.rows.map((r) => r.status)).toEqual(["closed", "overdue", "paid", "pending"]);

    const emiDueAndPartial = await db.query<{
      due_today_cnt: string;
      partial_cnt: string;
    }>(`
      select
        count(*) filter (where due_date = (now() at time zone 'Asia/Kolkata')::date)::text as due_today_cnt,
        count(*) filter (where paid_amount > 0 and remaining_amount > 0)::text as partial_cnt
      from public.emi_instalment_state
    `);
    expect(Number(emiDueAndPartial.rows[0].due_today_cnt)).toBeGreaterThanOrEqual(1);
    expect(Number(emiDueAndPartial.rows[0].partial_cnt)).toBeGreaterThanOrEqual(2);

    const redDecisions = await db.query<{ decision: string }>(
      `select distinct decision::text from public.emi_red_approvals order by decision`,
    );
    expect(redDecisions.rows.map((r) => r.decision)).toEqual(["approved", "pending", "rejected"]);

    const pgStatuses = await db.query<{ status: string }>(
      `select distinct status::text from public.pg_transactions order by status`,
    );
    expect(pgStatuses.rows.map((r) => r.status)).toEqual([
      "created",
      "failed",
      "needs_review",
      "pending",
      "success",
    ]);

    const reviewReasons = await db.query<{ review_reason: string }>(
      `select distinct review_reason::text from public.pg_transactions where review_reason is not null order by review_reason`,
    );
    expect(reviewReasons.rows.length).toBeGreaterThanOrEqual(4);

    const webhookOutcomes = await db.query<{ outcome: string }>(
      `select distinct outcome::text from public.pg_webhook_events order by outcome`,
    );
    expect(webhookOutcomes.rows.map((r) => r.outcome)).toEqual([
      "ignored",
      "needs_review",
      "posted",
      "recorded_failed",
      "unknown_order",
    ]);

    const cancelStates = await db.query<{ state: string }>(
      `select distinct state::text from public.cancellation_cases order by state`,
    );
    expect(cancelStates.rows.map((r) => r.state)).toEqual([
      "approved",
      "awaiting_approval",
      "completed",
      "on_hold",
      "withdrawn",
    ]);

    const refundStatuses = await db.query<{ refund_status: string }>(
      `select distinct refund_status::text from public.cancellation_refund_summary where refund_status is not null order by refund_status`,
    );
    expect(refundStatuses.rows.map((r) => r.refund_status)).toEqual([
      "not_started",
      "paid",
      "partially_paid",
    ]);

    const auditCnt = await db.query<{ cnt: string }>(
      `select count(*)::text as cnt from public.audit_logs`,
    );
    expect(Number(auditCnt.rows[0].cnt)).toBeGreaterThanOrEqual(15);
  });

  it("satisfies every financial and cross-table data integrity invariant", async () => {
    // 1. Every payment has 1 receipt and 1 credit ledger entry of matching amount
    const paymentMismatch = await db.query<{ cnt: string }>(`
      select count(*)::text as cnt
      from public.payments p
      left join public.receipts r on r.payment_id = p.id
      left join public.ledger_entries l
        on l.source_type = 'payment' and l.source_id = p.id and l.leg = 'main' and l.entry_type = 'payment'
      where r.id is null or r.amount <> p.amount or l.id is null or l.amount <> p.amount
    `);
    expect(Number(paymentMismatch.rows[0].cnt)).toBe(0);

    // 2. Every refund payment has 1 debit ledger entry of matching amount and stays <= refund_amount
    const refundMismatch = await db.query<{ cnt: string }>(`
      select count(*)::text as cnt
      from public.refund_payments rp
      join public.cancellation_cases cc on cc.id = rp.case_id
      left join public.ledger_entries l
        on l.source_type = 'refund_payment' and l.source_id = rp.id and l.leg = 'main' and l.entry_type = 'refund'
      where cc.state <> 'completed' or l.id is null or l.amount <> rp.amount
    `);
    expect(Number(refundMismatch.rows[0].cnt)).toBe(0);

    const overRefunded = await db.query<{ cnt: string }>(`
      select count(*)::text as cnt
      from (
        select cc.id, cc.refund_amount, coalesce(sum(rp.amount), 0) as paid
        from public.cancellation_cases cc
        left join public.refund_payments rp on rp.case_id = cc.id
        group by cc.id, cc.refund_amount
      ) t
      where t.refund_amount is not null and t.paid > t.refund_amount
    `);
    expect(Number(overRefunded.rows[0].cnt)).toBe(0);

    // 3. Every EMI instalment paid_amount matches sum of emi_allocations
    const emiAllocMismatch = await db.query<{ cnt: string }>(`
      select count(*)::text as cnt
      from (
        select ei.id, coalesce(ei.paid_amount, 0) as state_paid, coalesce(sum(a.amount), 0) as alloc_sum
        from public.emi_instalment_state ei
        left join public.emi_allocations a on a.instalment_id = ei.id
        group by ei.id, ei.paid_amount
      ) t
      where t.state_paid <> t.alloc_sum
    `);
    expect(Number(emiAllocMismatch.rows[0].cnt)).toBe(0);

    // 4. Every succeeded PG transaction is linked to a gateway payment
    const pgPayMismatch = await db.query<{ cnt: string }>(`
      select count(*)::text as cnt
      from public.pg_transactions pg
      left join public.payments p on p.pg_transaction_id = pg.id
      where pg.status = 'success' and (p.id is null or p.source <> 'gateway')
    `);
    expect(Number(pgPayMismatch.rows[0].cnt)).toBe(0);

    // 5. No cancelled booking has open (non-paid, non-closed) EMI instalments
    const cancelledOpenEmi = await db.query<{ cnt: string }>(`
      select count(*)::text as cnt
      from public.emi_instalment_state ei
      join public.bookings b on b.id = ei.booking_id
      where b.status = 'cancelled' and ei.status not in ('paid', 'closed')
    `);
    expect(Number(cancelledOpenEmi.rows[0].cnt)).toBe(0);
  });

  it("enforces RLS isolation across every user level and panel", async () => {
    const totalBookingsRes = await db.query<{ cnt: string }>(
      `select count(*)::text as cnt from public.bookings`,
    );
    const totalBookings = Number(totalBookingsRes.rows[0].cnt);
    expect(totalBookings).toBeGreaterThanOrEqual(25);

    const countAs = async (uid: string, table: string): Promise<number> => {
      const res = await asUser(db, uid, (q) => q(`select count(*)::text as cnt from ${table}`));
      return Number((res.rows[0] as { cnt: string }).cnt);
    };

    // Super Admin, Management, Accounts, Sales Admin, Compliance Auditor see all bookings
    for (const uid of [U_SUPER_ADMIN, U_MANAGEMENT, U_ACCOUNTS, U_SALES_ADMIN, U_AUDITOR]) {
      expect(await countAs(uid, "public.bookings")).toBe(totalBookings);
    }

    // Delegated User Admin has no bookings module permission -> 0 bookings, but sees all 21 users
    expect(await countAs(U_DELEGATED_ADMIN, "public.bookings")).toBe(0);
    expect(await countAs(U_DELEGATED_ADMIN, "public.users")).toBe(21);

    // Associates RLS (Week 4A self_downline resolves to own linked record; admin/management/sales/auditor see all 30)
    expect(await countAs(U_SALES_ADMIN, "public.associates")).toBe(30);
    expect(await countAs(U_ADVISOR_LEAD, "public.associates")).toBe(1);
    expect(await countAs(U_ADVISOR_MID, "public.associates")).toBe(1);

    // Bookings RLS for Advisor is 'own' (created_by = auth.uid()): Lead & Mid each see own booking(s), < total
    const leadBookings = await countAs(U_ADVISOR_LEAD, "public.bookings");
    const midBookings = await countAs(U_ADVISOR_MID, "public.bookings");
    expect(leadBookings).toBeGreaterThanOrEqual(1);
    expect(midBookings).toBeGreaterThanOrEqual(1);
    expect(leadBookings).toBeLessThan(totalBookings);

    // Unlinked advisor sees 0 associates & 0 bookings; frozen-link inactive advisor sees only own 1 deactivated record & 0 bookings
    expect(await countAs(U_ADVISOR_UNLINKED, "public.bookings")).toBe(0);
    expect(await countAs(U_ADVISOR_UNLINKED, "public.associates")).toBe(0);

    expect(await countAs(U_ADVISOR_FROZEN, "public.bookings")).toBe(0);
    const frozenARes = await asUser(db, U_ADVISOR_FROZEN, (q) =>
      q(`select count(*)::text as cnt, max(status) as status from public.associates`),
    );
    const frozenRow = frozenARes.rows[0] as { cnt: string; status: string };
    expect(Number(frozenRow.cnt)).toBe(1);
    expect(frozenRow.status).toBe("inactive");

    // Active customer sees own bookings; unlinked customer sees 0
    const custBookings = await countAs(U_CUSTOMER_ACTIVE, "public.bookings");
    expect(custBookings).toBeGreaterThanOrEqual(2);
    expect(custBookings).toBeLessThan(totalBookings);
    expect(await countAs(U_CUSTOMER_UNLINKED, "public.bookings")).toBe(0);

    // Standard Investor sees 0 bookings; Investor With Bookings sees own created booking(s)
    expect(await countAs(U_INVESTOR, "public.bookings")).toBe(0);
    const invWithBookings = await countAs(U_INVESTOR_BOOKINGS, "public.bookings");
    expect(invWithBookings).toBeGreaterThanOrEqual(1);
    expect(invWithBookings).toBeLessThan(totalBookings);

    // Investor sees all projects/plots, 0 project expenses (expenses permission not granted to investor),
    // while Accounts & Compliance Auditor see all project expenses
    expect(await countAs(U_INVESTOR, "public.projects")).toBe(4);
    expect(await countAs(U_INVESTOR, "public.project_expenses")).toBe(0);
    expect(await countAs(U_ACCOUNTS, "public.project_expenses")).toBeGreaterThanOrEqual(8);
    expect(await countAs(U_AUDITOR, "public.project_expenses")).toBeGreaterThanOrEqual(8);

    // Inactive user and user with inactive role see 0 bookings
    expect(await countAs(U_INACTIVE_USER, "public.bookings")).toBe(0);
    expect(await countAs(U_INACTIVE_ROLE, "public.bookings")).toBe(0);
  });
});

/**
 * Full finance seed pipeline: comprehensive -> sales_team -> finance_spread -> finance_extras.
 * Proves finance data exists for every role / hierarchy level / project, every stage and status is present, double runs change nothing,
 * RLS isolates every seeded user, and the cross-table money invariants hold. Extras assertions only apply to objects that exist.
 */
const SEED_DIR = path.join(ROOT, "supabase", "seeds");
const PIPELINE = [
  "comprehensive_seed.sql",
  "sales_team_seed.sql",
  "finance_spread_seed.sql",
  "finance_extras_seed.sql",
];
const U = {
  sa: U_SUPER_ADMIN,
  mgmt: U_MANAGEMENT,
  acc: U_ACCOUNTS,
  sadm: U_SALES_ADMIN,
  auditor: U_AUDITOR,
  custA: U_CUSTOMER_ACTIVE,
  custB: "20000000-0000-4000-8000-000000000029",
  custUnlinked: U_CUSTOMER_UNLINKED,
  investor: U_INVESTOR,
  // advisor logins by rank
  CBP: U_ADVISOR_LEAD,
  EBP: "20000000-0000-4000-8000-000000000028",
  ZBM: "20000000-0000-4000-8000-000000000027",
  RBM: "20000000-0000-4000-8000-000000000026",
  BM: U_ADVISOR_MID,
  AGM: "20000000-0000-4000-8000-000000000025",
  TM: "20000000-0000-4000-8000-000000000024",
  SPA: "20000000-0000-4000-8000-000000000023",
  PA: "20000000-0000-4000-8000-000000000022",
};
const RANK_LOGINS = ["CBP", "EBP", "ZBM", "RBM", "BM", "AGM", "TM", "SPA", "PA"] as const;

describe("Finance seed pipeline (all roles, all hierarchy levels, all projects)", () => {
  let db: PGlite;
  const runPipeline = async () => {
    for (const f of PIPELINE) await db.exec(fs.readFileSync(path.join(SEED_DIR, f), "utf8"));
  };
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const q = async (sql: string, p: unknown[] = []): Promise<any[]> => (await db.query(sql, p)).rows;
  const one = async (sql: string) => Number(Object.values((await q(sql))[0])[0]);
  const exists = async (rel: string) =>
    (await q(`select to_regclass('${rel}') is not null as e`))[0].e as boolean;
  const asRows = async (uid: string, sql: string): Promise<any[]> =>
    (await asUser(db, uid, (qq) => qq(sql))).rows as any[];
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const ids = async (uid: string, table: string) =>
    new Set((await asRows(uid, `select id::text as v from ${table}`)).map((r) => r.v as string));
  const idsAdmin = async (sql: string) => new Set((await q(sql)).map((r) => r.v as string));

  beforeAll(async () => {
    db = await freshDb();
    await runPipeline();
  }, 600_000);
  afterAll(async () => {
    await db.close();
  });

  const COUNTS = [
    "public.users",
    "public.associates",
    "public.customers",
    "public.plots",
    "public.bookings",
    "public.payments",
    "public.receipts",
    "public.ledger_entries",
    "public.emi_instalments",
    "public.project_expenses",
    "public.pg_transactions",
    "public.cancellation_cases",
    "public.refund_payments",
    "public.commissions",
    "public.payouts",
    "public.investments",
  ];

  it("is idempotent: a second run of every layer changes nothing", async () => {
    const snap = async () => {
      const out: Record<string, number> = {};
      for (const t of COUNTS) out[t] = await one(`select count(*) from ${t}`);
      for (const t of [
        "public.payment_reversals",
        "public.late_penalties",
        "public.notifications",
      ]) {
        if (await exists(t)) out[t] = await one(`select count(*) from ${t}`);
      }
      return out;
    };
    const before = await snap();
    await runPipeline();
    expect(await snap()).toEqual(before);
  });

  it("has finance data in EVERY project (bookings, payments, receipts, EMI, online payments, cancellations, expenses)", async () => {
    const rows = await q(`
      select pr.name,
        (select count(*) from public.bookings b join public.plots pl on pl.id = b.plot_id where pl.project_id = pr.id)::int as bookings,
        (select count(*) from public.payments p join public.bookings b on b.id = p.booking_id join public.plots pl on pl.id = b.plot_id where pl.project_id = pr.id)::int as payments,
        (select count(*) from public.receipts r join public.payments p on p.id = r.payment_id join public.bookings b on b.id = p.booking_id join public.plots pl on pl.id = b.plot_id where pl.project_id = pr.id)::int as receipts,
        (select count(*) from public.emi_instalments i join public.bookings b on b.id = i.booking_id join public.plots pl on pl.id = b.plot_id where pl.project_id = pr.id)::int as emi,
        (select count(*) from public.pg_transactions t join public.bookings b on b.id = t.booking_id join public.plots pl on pl.id = b.plot_id where pl.project_id = pr.id)::int as pg,
        (select count(*) from public.cancellation_cases c join public.bookings b on b.id = c.booking_id join public.plots pl on pl.id = b.plot_id where pl.project_id = pr.id)::int as cancellations,
        (select count(*) from public.project_expenses e where e.project_id = pr.id)::int as expenses
      from public.projects pr where pr.name not like 'ZZ-SALES%' order by pr.name`);
    expect(rows.length).toBe(4);
    for (const r of rows) {
      for (const k of [
        "bookings",
        "payments",
        "receipts",
        "emi",
        "pg",
        "cancellations",
        "expenses",
      ]) {
        expect(r[k], `${r.name}.${k}`).toBeGreaterThan(0);
      }
    }
    // refunds happen in at least two projects; the previously empty Horizon project now holds real bookings
    const refundProjects = await one(`
      select count(distinct pl.project_id) from public.refund_payments rp
      join public.cancellation_cases c on c.id = rp.case_id join public.plots pl on pl.id = c.plot_id`);
    expect(refundProjects).toBeGreaterThanOrEqual(2);
    expect(
      await one(
        `select count(*) from public.bookings b join public.plots pl on pl.id = b.plot_id join public.projects p on p.id = pl.project_id where p.name like 'Horizon%'`,
      ),
    ).toBeGreaterThanOrEqual(9);
  });

  it("covers every payout stage, every commission status and every commission type", async () => {
    const payouts = new Set(
      (await q(`select distinct status from public.payouts`)).map((r) => r.status),
    );
    for (const s of ["generated", "verified", "approved", "payable", "paid"]) {
      expect(payouts.has(s), s).toBe(true);
    }
    const lines = new Set(
      (await q(`select distinct status from public.commissions`)).map((r) => r.status),
    );
    for (const s of ["generated", "in_payout", "paid"]) expect(lines.has(s), s).toBe(true);
    const types = new Set(
      (await q(`select distinct type from public.commissions`)).map((r) => r.type),
    );
    for (const t of ["direct", "leadership", "incentive", "sponsor"]) {
      expect(types.has(t), t).toBe(true);
    }
    const inv = new Set(
      (await q(`select distinct payment_status from public.investments`)).map(
        (r) => r.payment_status,
      ),
    );
    expect(inv).toEqual(new Set(["pending", "received_verified"]));
  });

  it("covers every EMI colour (live), every gateway status and both online-payment kinds", async () => {
    const colours = new Set(
      (await q(`select colour::text as c from app.emi_health_as_of(app.today_ist())`)).map(
        (r) => r.c as string | null,
      ),
    );
    for (const c of ["green", "orange", "yellow", "red", null]) {
      expect(colours.has(c), String(c)).toBe(true);
    }
    const st = new Set(
      (await q(`select distinct status::text as s from public.pg_transactions`)).map((r) => r.s),
    );
    for (const s of ["created", "pending", "failed", "success", "needs_review"]) {
      expect(st.has(s), s).toBe(true);
    }
    expect(
      await one(
        `select count(*) from public.pg_transactions where status = 'success' and instalment_id is not null`,
      ),
    ).toBeGreaterThanOrEqual(2);
    expect(
      await one(
        `select count(*) from public.pg_transactions where status = 'success' and instalment_id is null`,
      ),
    ).toBeGreaterThanOrEqual(2);
    const states = new Set(
      (await q(`select distinct status::text as s from public.emi_instalment_state`)).map(
        (r) => r.s,
      ),
    );
    for (const s of ["pending", "paid", "overdue"]) expect(states.has(s), s).toBe(true);
  });

  it("has an advisor login at every one of the 9 ranks, each with own bookings, customers and commission", async () => {
    const rows = await q(`
      select r.code::text as code, count(distinct a.user_id)::int as logins
      from public.associates a join public.ranks r on r.id = a.rank_id
      where a.user_id is not null group by 1`);
    expect(new Set(rows.map((r) => r.code))).toEqual(new Set(RANK_LOGINS));
    for (const rank of RANK_LOGINS) {
      const uid = U[rank];
      const own = await q(`select a.id::text as a from public.associates a where a.user_id = $1`, [
        uid,
      ]);
      expect(own.length, rank).toBe(1);
      expect(
        await one(
          `select count(*) from public.bookings where associate_id = '${own[0].a}' or created_by = '${uid}'`,
        ),
        rank,
      ).toBeGreaterThan(0);
      expect(
        await one(`select count(*) from public.customers where associate_id = '${own[0].a}'`),
        rank,
      ).toBeGreaterThan(0);
    }
    // associates appear on receipts (new receipts carry the selling associate's name)
    expect(
      await one(`select count(*) from public.receipts where snapshot ->> 'associate' is not null`),
    ).toBeGreaterThan(50);
    expect(
      await one(`select count(*) from public.receipts r where r.snapshot ->> 'associate' is not null
                 and not exists (select 1 from public.associates a where a.full_name = r.snapshot ->> 'associate')`),
    ).toBe(0);
    // several customers per advisor, a customer with several bookings, and company sales (no associate)
    expect(
      await one(
        `select count(*) from (select associate_id from public.customers where associate_id is not null group by 1 having count(*) >= 2) t`,
      ),
    ).toBeGreaterThanOrEqual(9);
    expect(
      await one(
        `select count(*) from (select customer_id from public.bookings group by 1 having count(*) >= 4) t`,
      ),
    ).toBeGreaterThanOrEqual(2);
    expect(
      await one(
        `select count(*) from public.bookings where associate_id is null and status = 'booked'`,
      ),
    ).toBeGreaterThanOrEqual(4);
  });

  it("has an Accounts-owned dataset and staff-visible data for Management and Sales Admin", async () => {
    const byAccounts = await one(
      `select count(*) from public.payments where collected_by = '${U.acc}'`,
    );
    const total = await one(`select count(*) from public.payments`);
    expect(byAccounts).toBeGreaterThanOrEqual(150);
    expect(byAccounts).toBeGreaterThanOrEqual(total - 10); // all manual payments are Accounts-recorded; gateway payments carry the system actor
    expect(
      await one(`select count(*) from public.refund_payments where recorded_by = '${U.acc}'`),
    ).toBeGreaterThanOrEqual(2);
    const totalBookings = await one(`select count(*) from public.bookings`);
    for (const uid of [U.sa, U.mgmt, U.acc, U.sadm, U.auditor]) {
      expect((await ids(uid, "public.bookings")).size, uid).toBe(totalBookings);
    }
    for (const uid of [U.sa, U.acc]) {
      expect((await ids(uid, "public.payments")).size, uid).toBe(total);
      expect((await ids(uid, "public.receipts")).size, uid).toBe(
        await one(`select count(*) from public.receipts`),
      );
      expect((await ids(uid, "public.payouts")).size, uid).toBe(
        await one(`select count(*) from public.payouts`),
      );
    }
    expect((await ids(U.mgmt, "public.commissions")).size).toBe(
      await one(`select count(*) from public.commissions`),
    );
  });

  it("isolates every advisor level: own bookings / customers / commissions / payouts, downline associates only", async () => {
    const total = await one(`select count(*) from public.bookings`);
    for (const rank of RANK_LOGINS) {
      const uid = U[rank];
      const me = (
        await q(`select a.id::text as a from public.associates a where a.user_id = $1`, [uid])
      )[0].a as string;
      const downline = `(select descendant_id from public.associate_closure where ancestor_id = '${me}')`;
      // bookings: the own set is always visible; nothing outside own / downline / own-customer is
      const visible = await ids(uid, "public.bookings");
      const own = await idsAdmin(
        `select id::text as v from public.bookings where created_by = '${uid}' or associate_id = '${me}'`,
      );
      const allowed = await idsAdmin(
        `select id::text as v from public.bookings where created_by = '${uid}' or associate_id in ${downline}`,
      );
      for (const id of own) expect(visible.has(id), `${rank} sees own booking`).toBe(true);
      for (const id of visible) {
        expect(allowed.has(id), `${rank} sees only own / downline bookings`).toBe(true);
      }
      expect(visible.size, rank).toBeGreaterThan(0);
      expect(visible.size, rank).toBeLessThan(total);
      // customers: own (associate / creator) are visible; nothing outside own / downline
      const vc = await ids(uid, "public.customers");
      const ownC = await idsAdmin(
        `select id::text as v from public.customers where associate_id = '${me}' or created_by = '${uid}'`,
      );
      const allowedC = await idsAdmin(
        `select id::text as v from public.customers where associate_id in ${downline} or created_by = '${uid}'`,
      );
      for (const id of ownC) expect(vc.has(id), `${rank} sees own customer`).toBe(true);
      for (const id of vc) {
        expect(allowedC.has(id), `${rank} sees only own / downline customers`).toBe(true);
      }
      // commission + payouts: own associate (downline tolerated if the scope is widened later), never anyone else
      const allowedA = await idsAdmin(
        `select descendant_id::text as v from public.associate_closure where ancestor_id = '${me}'`,
      );
      const comm = (
        await asRows(uid, `select associate_id::text as a from public.commissions`)
      ).map((r) => r.a as string);
      for (const a of comm) expect(allowedA.has(a), `${rank} commission scope`).toBe(true);
      const pay = (await asRows(uid, `select associate_id::text as a from public.payouts`)).map(
        (r) => r.a as string,
      );
      for (const a of pay) expect(allowedA.has(a), `${rank} payout scope`).toBe(true);
      expect(comm.length, `${rank} has own commission`).toBeGreaterThan(0);
      // associates directory: self + downline (Week 4 self_downline), never an upline / sibling. Since 20270509100000_associate_onboarding an
      // upline also sees the PENDING join requests placed under someone in its downline (to approve them); they are not in the tree yet.
      const pendingBelow = await idsAdmin(
        `select a.id::text as v from public.associates a join public.associate_closure c on c.descendant_id = a.sponsor_id
         where a.approval_status = 'pending' and c.ancestor_id = '${me}'`,
      );
      const vis = await ids(uid, "public.associates");
      for (const id of vis)
        expect(allowedA.has(id) || pendingBelow.has(id), `${rank} directory scope`).toBe(true);
      expect(vis.has(me), rank).toBe(true);
      // payments follow the visible bookings (never a payment of a booking the advisor cannot see)
      const payBk = (await asRows(uid, `select booking_id::text as v from public.payments`)).map(
        (r) => r.v as string,
      );
      for (const b of payBk) expect(visible.has(b), `${rank} payment booking visible`).toBe(true);
    }
    // the hierarchy is real: the CBP sees a larger directory than the leaf PA, who sees exactly himself (no downline)
    expect((await ids(U.CBP, "public.associates")).size).toBeGreaterThan(5);
    expect((await ids(U.PA, "public.associates")).size).toBe(1);
    // sibling isolation: the PA cannot see a booking made by another advisor
    const sibling = await q(
      `select id::text as v from public.bookings where created_by = '${U.SPA}' limit 1`,
    );
    expect((await ids(U.PA, "public.bookings")).has(sibling[0].v)).toBe(false);
  });

  it("isolates portal customer A from customer B and denies the unlinked customer and the investor", async () => {
    for (const t of ["public.bookings", "public.payments", "public.receipts", "public.customers"]) {
      const a = await ids(U.custA, t);
      const b = await ids(U.custB, t);
      expect(a.size, `A ${t}`).toBeGreaterThan(0);
      expect(b.size, `B ${t}`).toBeGreaterThan(0);
      for (const id of a) expect(b.has(id), `${t} shared row`).toBe(false);
    }
    const aBookings = await ids(U.custA, "public.bookings");
    const bBookings = await ids(U.custB, "public.bookings");
    expect(aBookings.size).toBeGreaterThanOrEqual(5); // several bookings across projects
    expect(bBookings.size).toBeGreaterThanOrEqual(4);
    const aOwn = await idsAdmin(
      `select b.id::text as v from public.bookings b join public.customers c on c.id = b.customer_id where c.user_id = '${U.custA}'`,
    );
    for (const id of aBookings) expect(aOwn.has(id)).toBe(true);
    const projectsOf = (uid: string) =>
      one(
        `select count(distinct pl.project_id) from public.bookings b join public.plots pl on pl.id = b.plot_id join public.customers c on c.id = b.customer_id where c.user_id = '${uid}'`,
      );
    expect(await projectsOf(U.custA)).toBeGreaterThanOrEqual(3);
    expect(await projectsOf(U.custB)).toBe(4);
    for (const t of [
      "public.bookings",
      "public.payments",
      "public.receipts",
      "public.pg_transactions",
    ]) {
      expect((await ids(U.custUnlinked, t)).size, `unlinked ${t}`).toBe(0);
      expect((await ids(U.investor, t)).size, `investor ${t}`).toBe(0);
    }
    expect((await ids(U.custA, "public.commissions")).size).toBe(0);
    expect((await ids(U.custB, "public.payouts")).size).toBe(0);
  });

  it("keeps the money invariants: ledger = payments - refunds - reversals + penalties, receipts 1:1, payouts = lines, EMI = allocations", async () => {
    const hasRev = await exists("public.payment_reversals");
    const hasPen = await exists("public.late_penalties");
    // receipts and credit ledger entries are 1:1 with payments (a reversal adds a NEW debit entry; the original is never touched)
    expect(
      await one(`select count(*) from public.payments p
        left join public.receipts r on r.payment_id = p.id
        left join public.ledger_entries l on l.source_type = 'payment' and l.source_id = p.id and l.entry_type = 'payment'
        where r.id is null or r.amount <> p.amount or l.id is null or l.amount <> p.amount`),
    ).toBe(0);
    // ledger identity (credit / debit side comes from ledger_entry_types)
    const side = (s: string) =>
      one(
        `select coalesce(sum(l.amount), 0) from public.ledger_entries l join public.ledger_entry_types t on t.entry_type = l.entry_type where t.side = '${s}'`,
      );
    const payments = await one(`select coalesce(sum(amount), 0) from public.payments`);
    const refunds = await one(`select coalesce(sum(amount), 0) from public.refund_payments`);
    const reversals = hasRev
      ? await one(`select coalesce(sum(amount), 0) from public.payment_reversals`)
      : 0;
    const penalties = hasPen
      ? await one(`select coalesce(sum(amount), 0) from public.late_penalties`)
      : 0;
    expect(await side("credit")).toBeCloseTo(payments, 2);
    expect(await side("debit")).toBeCloseTo(refunds + reversals + penalties, 2);
    // per customer: credits = payments
    expect(
      await one(`select count(*) from (
        select c.id,
          coalesce((select sum(p.amount) from public.payments p where p.customer_id = c.id), 0) as pay,
          coalesce((select sum(l.amount) from public.ledger_entries l join public.ledger_entry_types t on t.entry_type = l.entry_type where l.customer_id = c.id and t.side = 'credit'), 0) as cr
        from public.customers c) x where x.pay <> x.cr`),
    ).toBe(0);
    // gateway payments equal the successful gateway transactions; no other status posted money
    expect(
      await one(`select count(*) from public.pg_transactions pg left join public.payments p on p.pg_transaction_id = pg.id
                 where pg.status = 'success' and (p.id is null or p.source <> 'gateway' or p.amount <> pg.amount)`),
    ).toBe(0);
    expect(
      await one(`select count(*) from public.pg_transactions pg where pg.status in ('created','pending','failed','needs_review')
                 and exists (select 1 from public.payments p where p.pg_transaction_id = pg.id)`),
    ).toBe(0);
    // refunds never exceed the approved refund and exist for completed cases only
    expect(
      await one(`select count(*) from (select cc.id from public.cancellation_cases cc left join public.refund_payments rp on rp.case_id = cc.id
                 group by cc.id, cc.refund_amount, cc.state
                 having coalesce(sum(rp.amount), 0) > coalesce(cc.refund_amount, 0) or (count(rp.id) > 0 and cc.state <> 'completed')) t`),
    ).toBe(0);
    // EMI: instalment paid = sum of non-reversed allocations
    const nonReversed = hasRev ? `and not app.payment_is_reversed(a.payment_id)` : "";
    expect(
      await one(`select count(*) from (
        select ei.id, coalesce(ei.paid_amount, 0) as sp, coalesce(sum(a.amount), 0) as al
        from public.emi_instalment_state ei left join public.emi_allocations a on a.instalment_id = ei.id ${nonReversed}
        group by ei.id, ei.paid_amount) t where t.sp <> t.al`),
    ).toBe(0);
    // commission lines: amount = base x pct; payouts = their lines; paid payouts have only paid lines; status <-> payout link
    expect(
      await one(
        `select count(*) from public.commissions where type in ('direct','leadership') and amount <> round(base * pct / 100, 2)`,
      ),
    ).toBe(0);
    expect(
      await one(`select count(*) from public.payouts p where p.status <> 'rejected'
                 and p.total_amount <> (select coalesce(sum(c.amount), 0) from public.commissions c where c.payout_id = p.id)`),
    ).toBe(0);
    expect(
      await one(
        `select count(*) from public.commissions c join public.payouts p on p.id = c.payout_id where (p.status = 'paid') <> (c.status = 'paid')`,
      ),
    ).toBe(0);
    expect(
      await one(
        `select count(*) from public.commissions where (status = 'generated') <> (payout_id is null)`,
      ),
    ).toBe(0);
    // no cancelled booking has an open EMI instalment
    expect(
      await one(
        `select count(*) from public.emi_instalment_state ei join public.bookings b on b.id = ei.booking_id where b.status = 'cancelled' and ei.status not in ('paid','closed')`,
      ),
    ).toBe(0);
    // outstanding view (if present) = total price - paid + penalties for every priced booking
    if (await exists("public.booking_outstanding")) {
      const bad = (
        await asRows(
          U.sa,
          `select count(*)::int as n from public.booking_outstanding where total_price is not null and outstanding <> total_price - total_paid + penalty_total`,
        )
      )[0].n;
      expect(bad).toBe(0);
    }
  });

  it("applies the optional extras only where their objects exist (expense edit / void, reversals, penalties, completions)", async () => {
    const statusCol = await q(
      `select 1 from information_schema.columns where table_name = 'project_expenses' and column_name = 'status'`,
    );
    if (statusCol.length) {
      expect(
        await one(`select count(*) from public.project_expenses where status = 'voided'`),
      ).toBeGreaterThanOrEqual(1);
      expect(
        await one(`select count(*) from public.project_expenses where updated_at is not null`),
      ).toBeGreaterThanOrEqual(1);
    }
    if (await exists("public.payment_reversals")) {
      const n = await one(`select count(*) from public.payment_reversals`);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(
        await one(
          `select count(*) from public.payment_reversals r join public.ledger_entries l on l.source_type = 'payment_reversal' and l.source_id = r.id`,
        ),
      ).toBe(n);
    }
    if (await exists("public.late_penalties")) {
      expect(await one(`select count(*) from public.late_penalties`)).toBeGreaterThanOrEqual(1);
      // the placeholder rule is back OFF after the seed (documented default)
      expect(
        await one(
          `select count(*) from public.settings where key = 'finance.penalty_enabled' and value = 'false'::jsonb`,
        ),
      ).toBe(1);
    }
    const completed = await one(
      `select count(*) from public.bookings where status::text = 'completed'`,
    );
    if (completed > 0) {
      expect(
        await one(
          `select count(*) from public.bookings b join public.plots p on p.id = b.plot_id where b.status::text = 'completed' and p.status::text <> 'sold'`,
        ),
      ).toBe(0);
    }
    // report-friendly volume: payments are spread over several months
    expect(
      await one(`select count(distinct date_trunc('month', payment_date)) from public.payments`),
    ).toBeGreaterThanOrEqual(4);
  });
});
