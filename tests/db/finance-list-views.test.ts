// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelWorld, type Q, type World } from "./cancel-support";

/** Phase 0/1: the security_invoker list views (cancellation_case_list, pg_transaction_list, booking_emi_list). */
let w: World;
let caseId: string;
beforeAll(async () => {
  w = await cancelWorld();
  const { c } = await w.completedCase(1000, 100); // refund 900.00
  caseId = c.id;
  await w.asSA((q) => w.refund(q, c.id, "300.00", { ref: "NEFT-9" }));
});
afterAll(async () => {
  await w.db.close();
});
const SA = <T>(fn: (q: Q) => Promise<T>) => w.asSA(fn, false);

describe("cancellation_case_list (refund status in the list, B6)", () => {
  it("carries customer / project context and the derived refund summary", async () => {
    const r = await SA((q) =>
      q("select * from cancellation_case_list where id = $1", [caseId]),
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({
      customer_name: "Asha Verma",
      project_name: "Eco Vista",
      state: "completed",
      refund_status: "partially_paid",
    });
    expect(Number(r.rows[0].refunded_amount)).toBe(300);
    expect(Number(r.rows[0].remaining_amount)).toBe(600);
    expect(r.rows[0].last_refund_on).toBeTruthy();
  });
  it("matches the base table row count for the Super Admin and is hidden from roles without accounts / booking access", async () => {
    const base = await SA((q) => q("select count(*)::int n from cancellation_cases"));
    const view = await SA((q) => q("select count(*)::int n from cancellation_case_list"));
    expect(view.rows[0].n).toBe(base.rows[0].n);
    const n = await w.asRole("Property Advisor", (q) => q("select count(*)::int n from cancellation_case_list"));
    expect(n.rows[0].n).toBe(0);
  });
  it("is not readable by anon", async () => {
    await expect(
      w.db.exec("set role anon; select * from cancellation_case_list; reset role;"),
    ).rejects.toThrow();
    await w.db.exec("reset role");
  });
});

describe("pg_transaction_list and booking_emi_list", () => {
  it("expose context columns and stay empty / denied for anon", async () => {
    const t = await SA((q) => q("select customer_name, project_name from pg_transaction_list limit 1"));
    expect(t.rows.length).toBeGreaterThanOrEqual(0);
    const e = await SA((q) => q("select customer_name, project_id, colour from booking_emi_list limit 1"));
    expect(e.rows.length).toBeGreaterThanOrEqual(0);
    for (const v of ["pg_transaction_list", "booking_emi_list"]) {
      await expect(w.db.exec(`set role anon; select * from ${v}; reset role;`)).rejects.toThrow();
      await w.db.exec("reset role");
    }
  });
});
