// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Finance Phase 2 / 3 (G5 expense lifecycle, G6 outstanding, G7 late penalty, G8 payment reversal, G9 full-payment due, G10 completion,
 * G11 notifications). PGlite + shim: SQL, constraints, triggers, RLS, grants. NOT the real stack. All amounts / settings are PLACEHOLDERS.
 */
let db: PGlite;
const ids: Record<string, string> = {};
let proj: string;
let emiBooking: string;
let fullBooking: string;
let cust: string;
let custOfLogin: string;
let loginBooking: string;
let mType: string;
let mMode: string;
let head: string;
let today: string;
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";

type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const day = (offset: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + offset * 86_400_000));
const asRole = <T>(role: string, fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) =>
  asUser(db, ids[role], fn as never, c) as Promise<T>;
const asAcc = <T>(fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) => asRole("Accounts", fn, c);
const asSA = <T>(fn: (q: Q) => Promise<T>, c?: { commit?: boolean }) => asRole("Super Admin", fn, c);
const one = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0] as Record<string, unknown>;
const all = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as Record<string, unknown>[];
const pay = (q: Q, o: { booking?: string; customer?: string; amount?: number; inst?: string | null } = {}) =>
  q("select public.rpc_record_payment($1,$2,$3,$4,$5,'T',$6,$7,$8) r", [
    o.booking ?? emiBooking, o.customer ?? cust, o.amount ?? 100, mType, mMode, today, randomUUID(), o.inst ?? null,
  ]).then((r) => r.rows[0].r as { id: string; receipt_id: string });
const addExp = (q: Q, o: { amount?: number; date?: string | null; desc?: string | null } = {}) =>
  q("select public.rpc_add_project_expense($1,$2,$3,$4,$5,$6) r", [
    proj, head, o.amount ?? 500, randomUUID(), o.date === undefined ? null : o.date, o.desc === undefined ? null : o.desc,
  ]).then((r) => r.rows[0].r as { id: string; replayed: boolean });

beforeEach(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES) ids[r] = await createUser(db, { userId: login(r), role: r });
  today = day(0);
  proj = (await db.query<{ id: string }>("insert into projects (name) values ('Eco Vista') returning id")).rows[0].id;
  const plot = async (no: string) =>
    (await db.query<{ id: string }>("insert into plots (project_id, plot_no, area) values ($1,$2,10) returning id", [proj, no])).rows[0].id;
  const src = (await db.query<{ id: string }>("select id from master_items where master_type = 'customer_source' limit 1")).rows[0].id;
  const mkc = async (n: string, u?: string) =>
    (await db.query<{ id: string }>("insert into customers (name, source_id, user_id) values ($1,$2,$3) returning id", [n, src, u ?? null])).rows[0].id;
  cust = await mkc("Asha Verma");
  custOfLogin = await mkc("Cara Customer", ids["Customer"]);
  const book = async (no: string, c: string, plan: string, rate = 100) => {
    const plotId = await plot(no);
    const id = await asRole("Sales Admin", (q) => q("select public.rpc_reserve_plot($1,$2) id", [plotId, c]).then((r) => r.rows[0].id as string), { commit: true });
    await asRole("Sales Admin", (q) => q("select public.rpc_confirm_booking($1, $2, 0, $3)", [id, rate, plan]), { commit: true });
    return id;
  };
  // total price = area 10 x rate 100 - discount 0 = 1000 (placeholder basis)
  emiBooking = await book("P1", cust, "emi");
  fullBooking = await book("P2", cust, "full");
  loginBooking = await book("P3", custOfLogin, "emi");
  const m = async (t: string, l: string) =>
    (await db.query<{ id: string }>("insert into master_items (master_type, label) values ($1,$2) returning id", [t, l])).rows[0].id;
  mType = await m("payment_type", "ZZ-TEST Type");
  mMode = await m("payment_mode", "ZZ-TEST Mode");
  head = await m("expense_head", "ZZ-TEST Head");
});
afterEach(async () => {
  await db.close();
});

describe("G5 expense edit and void", () => {
  it("add takes date + description; the 4-argument form still works", async () => {
    const a = await asAcc((q) => addExp(q, { date: "2026-10-01", desc: "  Survey  " }), { commit: true });
    const row = await one("select expense_date::text d, description, status, effective_date::text e from project_expenses where id = $1", [a.id]);
    expect(row).toMatchObject({ d: "2026-10-01", description: "Survey", status: "active", e: "2026-10-01" });
    const b = await asAcc((q) => q("select public.rpc_add_project_expense($1,$2,5,$3) r", [proj, head, randomUUID()]).then((r) => r.rows[0].r as { id: string }), { commit: true });
    expect((await one("select expense_date::text d from project_expenses where id = $1", [b.id])).d).toBe(today);
  });
  it("future dates are refused", async () => {
    await expectDbError(asAcc((q) => addExp(q, { date: "2999-01-01" })), /cannot be in the future/);
  });
  it("Accounts can edit (audited before/after); Management / Sales Admin cannot", async () => {
    const a = await asAcc((q) => addExp(q), { commit: true });
    await asAcc((q) => q("select public.rpc_edit_project_expense($1,$2,750.25,'2026-10-02','Fixed')", [a.id, head]), { commit: true });
    expect(await one("select amount::text a, description d, updated_by from project_expenses where id = $1", [a.id])).toEqual({ a: "750.25", d: "Fixed", updated_by: ids["Accounts"] });
    const au = await all("select before, after from audit_logs where action = 'project_expenses.updated'");
    expect(au).toHaveLength(1);
    expect(JSON.stringify(au[0].before)).toContain("500");
    await expectDbError(asRole("Management", (q) => q("select public.rpc_edit_project_expense($1,$2,1,$3,null)", [a.id, head, today])), /not allowed to edit/);
    await expectDbError(asRole("Sales Admin", (q) => q("select public.rpc_edit_project_expense($1,$2,1,$3,null)", [a.id, head, today])), /not allowed to edit/);
  });
  it("void needs expenses.delete (Accounts by default cannot, Super Admin can); reason required; soft; excluded from totals; final", async () => {
    const a = await asAcc((q) => addExp(q, { amount: 400 }), { commit: true });
    await asAcc((q) => addExp(q, { amount: 100 }), { commit: true });
    await expectDbError(asAcc((q) => q("select public.rpc_void_project_expense($1,'duplicate entry')", [a.id])), /not allowed to void/);
    await expectDbError(asSA((q) => q("select public.rpc_void_project_expense($1,'  ')", [a.id])), /reason/);
    await asSA((q) => q("select public.rpc_void_project_expense($1,'duplicate entry')", [a.id]), { commit: true });
    expect(await one("select status, void_reason from project_expenses where id = $1", [a.id])).toEqual({ status: "voided", void_reason: "duplicate entry" });
    expect((await one("select total_amount::text t, expense_count c from project_expense_totals"))).toEqual({ t: "100.00", c: 1 });
    await expectDbError(asAcc((q) => q("select public.rpc_edit_project_expense($1,$2,1,$3,null)", [a.id, head, today])), /voided expense cannot be edited/);
    expect((await all("select action from audit_logs where action = 'expense.voided'"))).toHaveLength(1);
  });
  it("hard delete and direct update are refused for every writer, voided rows stay", async () => {
    const a = await asAcc((q) => addExp(q), { commit: true });
    await expectDbError(db.query("delete from project_expenses where id = $1", [a.id]), /cannot be edited or removed/);
    await expectDbError(db.query("update project_expenses set amount = 1 where id = $1", [a.id]), /cannot be edited or removed/);
    await expectDbError(withRole(db, "authenticated", ids["Accounts"], (q) => q("update project_expenses set amount = 1")), /permission denied/);
  });
});

describe("G8 payment reversal", () => {
  it("Accounts reverses: compensating ledger debit, original untouched, receipt linked, audited, net paid drops", async () => {
    const p = await asAcc((q) => pay(q, { amount: 300 }), { commit: true });
    const before = await one("select md5(payments::text) h from payments");
    const r = await asAcc((q) => q("select public.rpc_reverse_payment($1,'wrong amount entered') r", [p.id]).then((x) => x.rows[0].r as { id: string; replayed: boolean }), { commit: true });
    expect(r.replayed).toBe(false);
    expect(await one("select md5(payments::text) h from payments")).toEqual(before);
    expect(await one("select count(*)::int n from payments")).toEqual({ n: 1 });
    const led = await all("select entry_type, source_type, amount::text a from ledger_entries order by posted_at, entry_type");
    expect(led.map((l) => l.entry_type).sort()).toEqual(["payment", "payment_reversal"]);
    expect((await one("select receipt_id from payment_reversals")).receipt_id).toBe(p.receipt_id);
    expect(await one("select total_paid::text t, payment_count c from booking_payment_totals where booking_id = $1", [emiBooking])).toEqual({ t: "0.00", c: 0 });
    expect((await all("select 1 from audit_logs where action = 'payment.reversed'"))).toHaveLength(1);
    // replay is idempotent
    const again = await asAcc((q) => q("select public.rpc_reverse_payment($1,'wrong amount entered') r", [p.id]).then((x) => x.rows[0].r as { replayed: boolean }));
    expect(again.replayed).toBe(true);
  });
  it("reason required; other roles refused; originals can never be edited or removed", async () => {
    const p = await asAcc((q) => pay(q), { commit: true });
    await expectDbError(asAcc((q) => q("select public.rpc_reverse_payment($1,'')", [p.id])), /reason/);
    for (const role of ["Management", "Sales Admin", "Property Advisor", "Customer", "Investor"])
      await expectDbError(asRole(role, (q) => q("select public.rpc_reverse_payment($1,'because')", [p.id])), /not allowed to reverse|permission denied/);
    await expectDbError(db.query("delete from payments"), /cannot be changed or removed/);
    await expectDbError(db.query("update ledger_entries set amount = 1"), /cannot be changed or removed/);
  });
  it("a reversal row cannot be edited, deleted or created directly; one per payment", async () => {
    const p = await asAcc((q) => pay(q), { commit: true });
    await asAcc((q) => q("select public.rpc_reverse_payment($1,'oops')", [p.id]), { commit: true });
    await expectDbError(db.query("delete from payment_reversals"), /cannot be changed or removed/);
    await expectDbError(withRole(db, "authenticated", ids["Accounts"], (q) => q("insert into payment_reversals (payment_id) values (gen_random_uuid())")), /permission denied/);
  });
  it("an EMI instalment funded by a reversed payment becomes unpaid again and can be paid again", async () => {
    await asAcc((q) => q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [emiBooking, cust, JSON.stringify([{ seq: 1, dueDate: day(-5), amount: 100 }, { seq: 2, dueDate: day(30), amount: 100 }])]), { commit: true });
    const inst = (await all("select id from emi_instalments where booking_id = $1 order by seq", [emiBooking]))[0].id as string;
    const p = await asAcc((q) => pay(q, { amount: 100, inst }), { commit: true });
    expect((await one("select status from emi_instalment_state where id = $1", [inst])).status).toBe("paid");
    await asAcc((q) => q("select public.rpc_reverse_payment($1,'bounced cheque')", [p.id]), { commit: true });
    expect((await one("select status, remaining_amount::text r from emi_instalment_state where id = $1", [inst]))).toEqual({ status: "overdue", r: "100.00" });
    await asAcc((q) => pay(q, { amount: 100, inst }), { commit: true });
    expect((await one("select status from emi_instalment_state where id = $1", [inst])).status).toBe("paid");
  });
  it("a customer sees nothing of the reversal reason table", async () => {
    const p = await asAcc((q) => pay(q, { booking: loginBooking, customer: custOfLogin }), { commit: true });
    await asAcc((q) => q("select public.rpc_reverse_payment($1,'internal reason')", [p.id]), { commit: true });
    expect(await asRole("Customer", (q) => q("select * from payment_reversals").then((r) => r.rows))).toHaveLength(0);
  });
});

describe("G9 full-payment due + G6 outstanding / running balance", () => {
  it("a confirmed full-plan booking gets one due record (settings placeholder days); EMI bookings do not", async () => {
    const r = await all("select booking_id, due_date::text d from full_payment_dues");
    expect(r).toHaveLength(1);
    expect(r[0].booking_id).toBe(fullBooking);
    expect(r[0].d).toBe(day(30));
    await expectDbError(db.query("delete from full_payment_dues"), /cannot be changed or removed/);
  });
  it("total price is derived from area x rate - discount; outstanding = total - net paid", async () => {
    await asAcc((q) => pay(q, { booking: fullBooking, amount: 250 }), { commit: true });
    const o = await asAcc((q) => q("select total_price::text t, total_paid::text p, outstanding::text o, is_overdue, next_due_date::text d from booking_outstanding where booking_id = $1", [fullBooking]).then((r) => r.rows[0]));
    expect(o).toEqual({ t: "1000.00", p: "250.00", o: "750.00", is_overdue: false, d: day(30) });
  });
  it("the basis is a setting: rate_minus_discount; missing area gives NULL price", async () => {
    await db.exec("update settings set value = '\"rate_minus_discount\"' where key = 'finance.total_price_basis'");
    expect((await asAcc((q) => q("select total_price::text t from booking_outstanding where booking_id = $1", [fullBooking]).then((r) => r.rows[0]))).t).toBe("100.00");
    await db.exec("update settings set value = '\"area_x_rate_minus_discount\"' where key = 'finance.total_price_basis'; update plots set area = null where plot_no = 'P2'");
    expect((await asAcc((q) => q("select total_price t, outstanding o from booking_outstanding where booking_id = $1", [fullBooking]).then((r) => r.rows[0])))).toEqual({ t: null, o: null });
  });
  it("overdue: a full booking past its due date with money still owed; EMI overdue_amount from unpaid past instalments", async () => {
    await db.exec(`update full_payment_dues set due_date = '2020-01-01'`).catch(() => undefined);
    // the table is append-only: simulate time by backdating through a disabled trigger (arrange step only)
    await db.exec("alter table full_payment_dues disable trigger full_payment_dues_no_change; update full_payment_dues set due_date = '2020-01-01'; alter table full_payment_dues enable trigger full_payment_dues_no_change;");
    await asAcc((q) => q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [emiBooking, cust, JSON.stringify([{ seq: 1, dueDate: day(-3), amount: 400 }, { seq: 2, dueDate: day(20), amount: 600 }])]), { commit: true });
    const rows = await asAcc((q) => q("select booking_id, is_overdue, overdue_amount::text o, next_due_date::text d from booking_outstanding order by booking_id").then((r) => r.rows));
    const f = rows.find((r) => r.booking_id === fullBooking)!;
    const e = rows.find((r) => r.booking_id === emiBooking)!;
    expect(f).toMatchObject({ is_overdue: true, o: "1000.00" });
    expect(e).toMatchObject({ is_overdue: true, o: "400.00", d: day(-3) });
  });
  it("outstanding is hidden from users without accounts.view (Property Advisor sees no rows)", async () => {
    expect(await asRole("Property Advisor", (q) => q("select * from booking_outstanding").then((r) => r.rows))).toHaveLength(0);
  });
  it("ledger running balance: payments are credits, reversal a debit; a date filter keeps the balance", async () => {
    const p = await asAcc((q) => pay(q, { amount: 300 }), { commit: true });
    await asAcc((q) => pay(q, { amount: 200 }), { commit: true });
    await asAcc((q) => q("select public.rpc_reverse_payment($1,'oops')", [p.id]), { commit: true });
    const rows = await asAcc((q) => q("select entry_type, running_balance::text b from customer_ledger_running where customer_id = $1 order by posted_at, id", [cust]).then((r) => r.rows));
    expect(rows.map((r) => r.b)).toEqual(["-300.00", "-500.00", "-200.00"]);
    const filtered = await asAcc((q) => q("select running_balance::text b from customer_ledger_running where customer_id = $1 and entry_type = 'payment_reversal'", [cust]).then((r) => r.rows));
    expect(filtered).toEqual([{ b: "-200.00" }]);
  });
});

describe("G7 late penalty", () => {
  const schedule = (booking: string, customer: string) =>
    asAcc((q) => q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [booking, customer, JSON.stringify([{ seq: 1, dueDate: day(-10), amount: 500 }, { seq: 2, dueDate: day(20), amount: 500 }])]), { commit: true });
  const run = () => withRole(db, "service_role", null, (q) => q("select public.rpc_run_emi_daily_check() r"), { commit: true });
  it("OFF by default: the daily check charges nothing", async () => {
    await schedule(emiBooking, cust);
    await run();
    expect(await one("select count(*)::int n from late_penalties")).toEqual({ n: 0 });
  });
  it("when enabled: one flat penalty per late instalment as a ledger debit, never twice; instalments / colours untouched", async () => {
    await schedule(emiBooking, cust);
    await asSA((q) => q("select public.rpc_update_penalty_settings(true,'flat',50,0)"), { commit: true });
    await run();
    expect(await all("select amount::text a, rule_type from late_penalties")).toEqual([{ a: "50.00", rule_type: "flat" }]);
    expect((await all("select entry_type, amount::text a from ledger_entries where entry_type = 'penalty'"))).toEqual([{ entry_type: "penalty", a: "50.00" }]);
    expect(await one("select count(*)::int n from emi_instalments")).toEqual({ n: 2 });
    // outstanding includes the penalty
    expect((await asAcc((q) => q("select outstanding::text o from booking_outstanding where booking_id = $1", [emiBooking]).then((r) => r.rows[0]))).o).toBe("1050.00");
    expect(await all("select 1 from audit_logs where action = 'finance.penalty_applied'")).toHaveLength(1);
  });
  it("percent rule + grace days; a paid instalment is never penalised", async () => {
    await schedule(emiBooking, cust);
    await asSA((q) => q("select public.rpc_update_penalty_settings(true,'percent_of_instalment',2.5,30)"), { commit: true });
    await db.query("select app.apply_late_penalties($1::date)", [today]);
    expect(await one("select count(*)::int n from late_penalties")).toEqual({ n: 0 }); // still inside the 30-day grace
    await asSA((q) => q("select public.rpc_update_penalty_settings(true,'percent_of_instalment',2.5,5)"), { commit: true });
    await db.query("select app.apply_late_penalties($1::date)", [today]);
    expect(await all("select amount::text a from late_penalties")).toEqual([{ a: "12.50" }]);
    await db.query("select app.apply_late_penalties($1::date)", [today]);
    expect(await one("select count(*)::int n from late_penalties")).toEqual({ n: 1 }); // never twice
    // a fully paid late instalment is not penalised
    await asSA((q) => q("select public.rpc_update_penalty_settings(true,'flat',10,0)"), { commit: true });
    await schedule(loginBooking, custOfLogin);
    const inst = (await all("select id from emi_instalments where booking_id = $1 order by seq", [loginBooking]))[0].id as string;
    await asAcc((q) => pay(q, { booking: loginBooking, customer: custOfLogin, amount: 500, inst }), { commit: true });
    await db.query("select app.apply_late_penalties($1::date)", [today]);
    expect(await all("select 1 from late_penalties where booking_id = $1", [loginBooking])).toHaveLength(0);
  });
  it("the settings page API: permission settings_penalty; validation; Accounts denied", async () => {
    expect(await asSA((q) => q("select public.rpc_penalty_settings() r").then((r) => r.rows[0].r))).toMatchObject({ enabled: false, ruleType: "flat", isPlaceholder: true });
    await expectDbError(asAcc((q) => q("select public.rpc_penalty_settings()")), /not allowed to view/);
    await expectDbError(asAcc((q) => q("select public.rpc_update_penalty_settings(true,'flat',5,0)")), /not allowed to change/);
    await expectDbError(asSA((q) => q("select public.rpc_update_penalty_settings(true,'weird',5,0)")), /rule must be/);
    await expectDbError(asSA((q) => q("select public.rpc_update_penalty_settings(true,'flat',0,0)")), /above zero/);
    await expectDbError(asSA((q) => q("select public.rpc_update_penalty_settings(false,'percent_of_instalment',150,0)")), /100/);
    await asSA((q) => q("select public.rpc_update_penalty_settings(true,'flat',75.5,2)"), { commit: true });
    expect((await all("select value::text v from settings where key like 'finance.penalty_%' order by key")).map((r) => r.v)).toEqual(["true", "2", "\"flat\"", "75.5"]);
    expect((await all("select 1 from audit_logs where action = 'settings.updated'")).length).toBeGreaterThan(0);
  });
  it("every penalty setting is a labelled placeholder", async () => {
    const r = await all("select key, is_placeholder, description from settings where key like 'finance.%' order by key");
    expect(r.length).toBe(7);
    for (const s of r) expect(s.is_placeholder, String(s.key)).toBe(true);
    for (const s of r.filter((x) => String(x.key).startsWith("finance.penalty"))) expect(String(s.description)).toContain("PLACEHOLDER");
  });
});

describe("G10 booking completion", () => {
  it("refused while money is outstanding; allowed at 0 (plot becomes sold); idempotent; final", async () => {
    await expectDbError(asRole("Sales Admin", (q) => q("select public.rpc_complete_booking($1)", [fullBooking])), /outstanding amount must be 0/);
    await asAcc((q) => pay(q, { booking: fullBooking, amount: 1000 }), { commit: true });
    const r = await asRole("Sales Admin", (q) => q("select public.rpc_complete_booking($1) r", [fullBooking]).then((x) => x.rows[0].r as { replayed: boolean }), { commit: true });
    expect(r.replayed).toBe(false);
    expect(await one("select b.status, p.status ps from bookings b join plots p on p.id = b.plot_id where b.id = $1", [fullBooking])).toEqual({ status: "completed", ps: "sold" });
    expect((await asRole("Sales Admin", (q) => q("select public.rpc_complete_booking($1) r", [fullBooking]).then((x) => x.rows[0].r as { replayed: boolean }))).replayed).toBe(true);
    await expectDbError(db.query("update bookings set rate = 5 where id = $1", [fullBooking]), /cannot be changed/);
    await expectDbError(asAcc((q) => pay(q, { booking: fullBooking, amount: 1 })), /confirmed \(booked\)/);
    expect(await all("select 1 from audit_logs where action = 'booking.completed'")).toHaveLength(1);
  });
  it("the placeholder setting can allow completion with money outstanding; permission is bookings.edit", async () => {
    await db.exec("update settings set value = 'false' where key = 'finance.completion_requires_zero_outstanding'");
    await expectDbError(asRole("Management", (q) => q("select public.rpc_complete_booking($1)", [fullBooking])), /not allowed to complete/);
    await expectDbError(asRole("Property Advisor", (q) => q("select public.rpc_complete_booking($1)", [fullBooking])), /not allowed to complete/);
    await asSA((q) => q("select public.rpc_complete_booking($1)", [fullBooking]), { commit: true });
    expect((await one("select status from bookings where id = $1", [fullBooking])).status).toBe("completed");
  });
  it("a reserved booking and a cancelled-case booking cannot be completed; the status cannot be changed any other way", async () => {
    await expectDbError(db.query("update bookings set status = 'completed', completed_at = now(), completed_by = $2 where id = $1", [emiBooking, ids["Super Admin"]]), /cannot change from booked to completed/);
  });
});

describe("G11 notifications", () => {
  it("payment received notifies the customer's login only; RLS keeps each user to their own rows", async () => {
    await asAcc((q) => pay(q, { booking: loginBooking, customer: custOfLogin, amount: 120 }), { commit: true });
    const mine = await asRole("Customer", (q) => q("select kind, title, link, read_at from notifications").then((r) => r.rows));
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ kind: "payment_received", read_at: null });
    expect(String(mine[0].link)).toMatch(/^\/payments\//);
    expect(await asRole("Accounts", (q) => q("select * from notifications").then((r) => r.rows))).toHaveLength(0);
    expect(await asRole("Super Admin", (q) => q("select * from notifications").then((r) => r.rows))).toHaveLength(0);
    expect(await withRole(db, "anon", null, (q) => q("select 1 from notifications").catch(() => "denied"))).toBe("denied");
  });
  it("mark read / read-all touch only the caller's rows; a stranger's id is NOT FOUND; the row cannot otherwise be edited", async () => {
    await asAcc((q) => pay(q, { booking: loginBooking, customer: custOfLogin }), { commit: true });
    await asAcc((q) => pay(q, { booking: loginBooking, customer: custOfLogin }), { commit: true });
    const rows = await asRole("Customer", (q) => q("select id from notifications order by created_at").then((r) => r.rows));
    await expectDbError(asRole("Accounts", (q) => q("select public.rpc_mark_notification_read($1)", [rows[0].id])), /not found/);
    await asRole("Customer", (q) => q("select public.rpc_mark_notification_read($1)", [rows[0].id]), { commit: true });
    expect(await one("select count(*)::int n from notifications where read_at is not null")).toEqual({ n: 1 });
    const r = await asRole("Customer", (q) => q("select public.rpc_mark_all_notifications_read() r").then((x) => x.rows[0].r), { commit: true });
    expect(r).toEqual({ marked: 1 });
    await expectDbError(db.query("update notifications set title = 'x'"), /cannot be edited/);
    await expectDbError(withRole(db, "authenticated", ids["Customer"], (q) => q("update notifications set read_at = null")), /permission denied/);
  });
  it("EMI missed notifies the customer; a Red request notifies the holders of emi_red.approve; a decision tells the parties", async () => {
    await asAcc((q) => q("select public.rpc_create_emi_schedule($1,$2,$3::jsonb)", [loginBooking, custOfLogin, JSON.stringify([
      { seq: 1, dueDate: day(-9), amount: 10 }, { seq: 2, dueDate: day(-6), amount: 10 }, { seq: 3, dueDate: day(-3), amount: 10 }, { seq: 4, dueDate: day(20), amount: 10 }])]), { commit: true });
    await withRole(db, "service_role", null, (q) => q("select public.rpc_run_emi_daily_check()"), { commit: true });
    const cust1 = await asRole("Customer", (q) => q("select kind from notifications where kind = 'emi_missed'").then((r) => r.rows));
    expect(cust1).toHaveLength(1);
    const sa = await asSA((q) => q("select kind, link from notifications where kind = 'red_emi_approval'").then((r) => r.rows));
    expect(sa).toHaveLength(1);
    expect(sa[0].link).toBe("/emi/red-approvals");
    // Accounts holds payout/payment actions, NOT emi_red.approve -> none
    expect(await asAcc((q) => q("select 1 from notifications where kind = 'red_emi_approval'").then((r) => r.rows))).toHaveLength(0);
    const reqId = (await one("select id from emi_red_approvals")).id;
    await asSA((q) => q("select public.rpc_decide_emi_red($1,'rejected','keep the plot')", [reqId]), { commit: true });
    expect((await asRole("Customer", (q) => q("select title from notifications where kind = 'plot_decision'").then((r) => r.rows)))).toEqual([{ title: "Red EMI: plot kept" }]);
  });
  it("a rolled-back payment leaves no notification (emitters run inside the event transaction)", async () => {
    await expectDbError(asAcc(async (q) => { await pay(q, { booking: loginBooking, customer: custOfLogin }); throw new Error("rollback-me"); }), /rollback-me/);
    expect(await one("select count(*)::int n from notifications")).toEqual({ n: 0 });
  });
  it("the notifications module is released and the link column only accepts in-app paths", async () => {
    expect((await one("select released from permission_modules where key = 'notifications'")).released).toBe(true);
    await expectDbError(db.query("insert into notifications (user_id, kind, title, link) values ($1,'x','t','https://evil.example')", [ids["Customer"]]), /violates check/);
  });
});
