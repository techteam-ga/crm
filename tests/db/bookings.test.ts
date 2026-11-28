// @vitest-environment node
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Week 2 / Milestone 7 — plot reservations and bookings (FR-BKG-001..004, 006, 007). PGlite + shim: proves the SQL,
 * constraints, triggers, RLS, grants and the plot-status integration. PGlite has ONE connection, so true parallel
 * transactions are NOT exercised here (see docs/WEEK_2_BOOKINGS.md "Concurrency"): the database-level guarantees are tested
 * as the unique index + row-lock/state checks that make a second claim impossible.
 */
let db: PGlite;
const ids: Record<string, string> = {};
let proj: string;
let plotA: string;
let plotB: string;
let cust: string; // an ordinary customer
let custOfLogin: string; // the customer record linked to the Customer role's login
const login = (r: string) => r.toLowerCase().replace(/\s+/g, ".") + ".t";

beforeEach(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES) ids[r] = await createUser(db, { userId: login(r), role: r });
  proj = (
    await db.query<{ id: string }>(
      "insert into projects (name, location) values ('Eco Vista', 'Dhanbad') returning id",
    )
  ).rows[0].id;
  const plot = async (no: string) =>
    (
      await db.query<{ id: string }>(
        "insert into plots (project_id, plot_no, rate) values ($1, $2, 2500) returning id",
        [proj, no],
      )
    ).rows[0].id;
  plotA = await plot("A-1");
  plotB = await plot("A-2");
  const src = (
    await db.query<{ id: string }>(
      "select id from master_items where master_type = 'customer_source' limit 1",
    )
  ).rows[0].id;
  cust = (
    await db.query<{ id: string }>(
      "insert into customers (name, source_id) values ('Asha Verma', $1) returning id",
      [src],
    )
  ).rows[0].id;
  custOfLogin = (
    await db.query<{ id: string }>(
      "insert into customers (name, source_id, user_id) values ('Cara Customer', $1, $2) returning id",
      [src, ids["Customer"]],
    )
  ).rows[0].id;
});
afterEach(async () => {
  await db.close();
});

type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
const reserve = (q: Q, plot: string, customer: string) =>
  q("select public.rpc_reserve_plot($1, $2) id", [plot, customer]).then(
    (r) => r.rows[0].id as string,
  );
const confirm = (q: Q, id: string, rate = 2500, discount = 100, plan = "emi") =>
  q("select public.rpc_confirm_booking($1, $2, $3, $4)", [id, rate, discount, plan]);
const release = (q: Q, id: string) => q("select public.rpc_release_reservation($1)", [id]);
const status = async (table: "plots" | "bookings", id: string) =>
  (
    (await db.query(`select status from ${table} where id = $1`, [id])).rows[0] as {
      status: string;
    }
  ).status;
/** Test-only: time travel by rewriting the period (the guard trigger rightly forbids this at runtime, so it is paused). */
const expire = async (id: string) => {
  await db.exec("alter table bookings disable trigger bookings_a_guard");
  await db.query(
    "update bookings set reserved_at = now() - interval '3 days', reserved_until = now() - interval '1 day' where id = $1",
    [id],
  );
  await db.exec("alter table bookings enable trigger bookings_a_guard");
};
const audit = async (action: string) =>
  (await db.query("select * from audit_logs where action = $1 order by id", [action])).rows as {
    actor_login: string;
    entity_id: string;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
  }[];
/** Arrange as Sales Admin and keep the data. */
const reserveAsAdmin = (plot: string, customer = cust) =>
  asUser(db, ids["Sales Admin"], (q) => reserve(q, plot, customer), { commit: true });

describe("schema and constraints", () => {
  it("allows only ONE active booking per plot (partial unique index), but a released one frees the plot", async () => {
    const id = await reserveAsAdmin(plotA);
    await expectDbError(
      db.query(
        "insert into bookings (plot_id, customer_id, reserved_until) values ($1, $2, now() + interval '1 day')",
        [plotA, cust],
      ),
      /bookings_one_active_per_plot/,
    );
    await expire(id);
    await asUser(db, ids["Sales Admin"], (q) => release(q, id), { commit: true });
    await db.query(
      "insert into bookings (plot_id, customer_id, reserved_until) values ($1, $2, now() + interval '1 day')",
      [plotA, cust],
    );
  });

  it("enforces row-level invariants", async () => {
    const ins = (cols: string, vals: unknown[]) =>
      db.query(
        `insert into bookings (plot_id, customer_id, reserved_until, ${cols}) values ($1, $2, now() + interval '1 day', ${vals.map((_, i) => `$${i + 3}`).join(",")})`,
        [plotB, cust, ...vals],
      );
    await expectDbError(ins("status", ["weird"]), /check constraint|starts as a reservation/i);
    await expectDbError(ins("rate", [-1]), /check constraint/i);
    await expectDbError(ins("discount", [-1]), /check constraint/i);
    await expectDbError(ins("payment_plan", ["cash"]), /check constraint/i);
    await expectDbError(ins("status", ["booked"]), /always starts as a reservation/i);
    await expectDbError(
      db.query(
        "insert into bookings (plot_id, customer_id, reserved_at, reserved_until) values ($1, $2, now(), now() - interval '1 hour')",
        [plotB, cust],
      ),
      /check constraint/i,
    );
    await expectDbError(
      db.query(
        "insert into bookings (plot_id, customer_id, reserved_until) values (gen_random_uuid(), $1, now() + interval '1 day')",
        [cust],
      ),
      /foreign key/i,
    );
  });

  it("guards identity columns and legal status moves even for the table owner", async () => {
    const id = await reserveAsAdmin(plotA);
    await expectDbError(
      db.query("update bookings set plot_id = $1 where id = $2", [plotB, id]),
      /cannot be changed/i,
    );
    await expectDbError(
      db.query("update bookings set customer_id = $1 where id = $2", [custOfLogin, id]),
      /cannot be changed/i,
    );
    await asUser(db, ids["Sales Admin"], (q) => confirm(q, id), { commit: true });
    await expectDbError(
      db.query("update bookings set status = 'reserved', booked_at = null where id = $1", [id]),
      /cannot change from booked/i,
    );
    await expectDbError(
      db.query("update bookings set rate = 1 where id = $1", [id]),
      /cannot be edited/i,
    );
  });

  it("gives authenticated NO direct write privilege and anon nothing", async () => {
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q(
          "insert into bookings (plot_id, customer_id, reserved_until) values ($1, $2, now() + interval '1 day')",
          [plotA, cust],
        ),
      ),
      /permission denied/i,
    );
    const id = await reserveAsAdmin(plotA);
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) =>
        q("update bookings set discount = 5 where id = $1", [id]),
      ),
      /permission denied/i,
    );
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) => q("delete from bookings where id = $1", [id])),
      /permission denied/i,
    );
    await expectDbError(
      withRole(db, "anon", null, (q) => q("select * from bookings")),
      /permission denied/i,
    );
  });

  it("ships the reservation period as a flagged PLACEHOLDER setting", async () => {
    const s = (
      await db.query(
        "select value, is_placeholder from settings where key = 'bookings.reservation_hold_hours'",
      )
    ).rows[0];
    expect(s).toEqual({ value: 48, is_placeholder: true });
  });

  it("releases the bookings permission module", async () => {
    expect(
      (await db.query("select released from permission_modules where key = 'bookings'")).rows[0],
    ).toEqual({ released: true });
  });
});

describe("reserve (FR-BKG-001)", () => {
  it("Super Admin and Sales Admin reserve an Available plot: booking Reserved, plot Reserved, hold = placeholder setting", async () => {
    for (const [role, plot] of [
      ["Super Admin", plotA],
      ["Sales Admin", plotB],
    ] as const) {
      const id = await asUser(db, ids[role], (q) => reserve(q, plot, cust), { commit: true });
      const b = (
        await db.query(
          "select status, created_by, extract(epoch from (reserved_until - reserved_at))/3600 hrs, rate, payment_plan from bookings where id = $1",
          [id],
        )
      ).rows[0] as Record<string, unknown>;
      expect(b.status).toBe("reserved");
      expect(b.created_by).toBe(ids[role]);
      expect(Number(b.hrs)).toBeCloseTo(48, 3);
      expect(b.rate).toBeNull();
      expect(await status("plots", plot)).toBe("reserved");
    }
  });

  it("is audited: bookings.created and plots.updated (status) with the actor", async () => {
    const id = await reserveAsAdmin(plotA);
    const [created] = await audit("bookings.created");
    expect(created.actor_login).toBe(login("Sales Admin"));
    expect(created.entity_id).toBe(id);
    expect(created.after).toMatchObject({ status: "reserved", plot_id: plotA, customer_id: cust });
    const plotAudit = (await audit("plots.updated")).find((a) => a.entity_id === plotA);
    expect(plotAudit?.before).toEqual({ status: "available" });
    expect(plotAudit?.after).toEqual({ status: "reserved" });
  });

  it("refuses roles without bookings.add (Management, Accounts, Customer, Investor)", async () => {
    for (const r of ["Management", "Accounts", "Customer", "Investor"] as const)
      await expectDbError(
        asUser(db, ids[r], (q) => reserve(q, plotA, cust)),
        /not allowed to reserve/i,
      );
    expect(await status("plots", plotA)).toBe("available");
  });

  it("refuses a user whose account is inactive and an anonymous caller", async () => {
    await db.query("update users set status = 'inactive' where id = $1", [ids["Sales Admin"]]);
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => reserve(q, plotA, cust)),
      /not allowed to reserve/i,
    );
    await expectDbError(
      withRole(db, "anon", null, (q) => reserve(q, plotA, cust)),
      /permission denied/i,
    );
  });

  it("fails closed for the Advisor: they hold bookings.add but cannot see a customer that is not theirs (Week 4: own = their associate's customers)", async () => {
    await expectDbError(
      asUser(db, ids["Property Advisor"], (q) => reserve(q, plotA, cust)),
      /customer not found/i,
    );
    expect(await status("plots", plotA)).toBe("available");
  });

  it("an Advisor WITH customer visibility could reserve and sees only their own bookings", async () => {
    await db.query(
      "update role_permissions set data_scope = 'all' where role_id = (select id from roles where name = 'Property Advisor') and module_key = 'customers'",
    );
    await db.query(
      "update role_permissions set can_view = true where role_id = (select id from roles where name = 'Property Advisor') and module_key = 'customers'",
    );
    // Week 4: an Advisor books as HIS associate, so the login must be linked to an associate profile first
    const assoc = await asUser(
      db,
      ids["Super Admin"],
      (q) =>
        q(
          "select public.rpc_create_associate('Adv Assoc', (select id from ranks where code = 'PA'), '2026-01-01', null, gen_random_uuid()) r",
        ),
      { commit: true },
    );
    await asUser(
      db,
      ids["Super Admin"],
      (q) =>
        q("select public.rpc_set_associate_login($1, $2)", [
          (assoc.rows[0].r as { id: string }).id,
          ids["Property Advisor"],
        ]),
      { commit: true },
    );
    const mine = await asUser(db, ids["Property Advisor"], (q) => reserve(q, plotA, cust), {
      commit: true,
    });
    const other = await reserveAsAdmin(plotB);
    const seen = await asUser(db, ids["Property Advisor"], (q) => q("select id from bookings"));
    expect(seen.rows.map((r) => r.id)).toEqual([mine]);
    expect(seen.rows.map((r) => r.id)).not.toContain(other);
  });

  it("rejects unknown customers and plots without changing anything", async () => {
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) =>
        reserve(q, plotA, "00000000-0000-4000-8000-000000000000"),
      ),
      /customer not found/i,
    );
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) =>
        reserve(q, "00000000-0000-4000-8000-000000000000", cust),
      ),
      /plot not found/i,
    );
    expect(await status("plots", plotA)).toBe("available");
    expect((await db.query("select count(*)::int n from bookings")).rows[0]).toEqual({ n: 0 });
  });

  it("rejects Blocked, Reserved and Booked plots; a second claim on the same plot is refused", async () => {
    await db.query("update plots set status = 'blocked' where id = $1", [plotB]);
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => reserve(q, plotB, cust)),
      /not available \(it is blocked\)/i,
    );
    const id = await reserveAsAdmin(plotA);
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) => reserve(q, plotA, custOfLogin)),
      /not available \(it is reserved\)/i,
    );
    await asUser(db, ids["Sales Admin"], (q) => confirm(q, id), { commit: true });
    await expectDbError(
      asUser(db, ids["Super Admin"], (q) => reserve(q, plotA, cust)),
      /not available \(it is booked\)/i,
    );
    expect(
      (await db.query("select count(*)::int n from bookings where plot_id = $1", [plotA])).rows[0],
    ).toEqual({ n: 1 });
  });

  it("two back-to-back claims: exactly one wins and the loser changes nothing", async () => {
    const results = [] as string[];
    for (const r of ["Super Admin", "Sales Admin"] as const) {
      try {
        await asUser(db, ids[r], (q) => reserve(q, plotA, cust), { commit: true });
        results.push("won");
      } catch {
        results.push("lost");
      }
    }
    expect(results).toEqual(["won", "lost"]);
    expect(
      (await db.query("select count(*)::int n from bookings where status in ('reserved','booked')"))
        .rows[0],
    ).toEqual({ n: 1 });
  });

  it("refuses to reserve when the reservation period is not configured", async () => {
    await db.query("delete from settings where key = 'bookings.reservation_hold_hours'");
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => reserve(q, plotA, cust)),
      /reservation period is not configured/i,
    );
    await db.query(
      "insert into settings (key, value) values ('bookings.reservation_hold_hours', '\"soon\"'::jsonb)",
    );
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => reserve(q, plotA, cust)),
      /reservation period is not configured/i,
    );
  });
});

describe("plot status integration", () => {
  it("manual editing still allows only Available <-> Blocked: nobody can set Reserved / Booked / Sold / Cancelled by hand", async () => {
    for (const to of ["reserved", "booked", "sold", "cancelled"])
      await expectDbError(
        asUser(db, ids["Super Admin"], (q) =>
          q("update plots set status = $1 where id = $2", [to, plotA]),
        ),
        /not allowed/i,
      );
    await asUser(db, ids["Sales Admin"], (q) =>
      q("update plots set status = 'blocked' where id = $1", [plotA]),
    );
  });

  it("a Reserved or Booked plot cannot be blocked, unblocked or released by hand; the setting cannot be spoofed through a direct edit", async () => {
    const id = await reserveAsAdmin(plotA);
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) =>
        q("update plots set status = 'blocked' where id = $1", [plotA]),
      ),
      /not allowed/i,
    );
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) =>
        q("update plots set status = 'available' where id = $1", [plotA]),
      ),
      /not allowed/i,
    );
    await asUser(db, ids["Sales Admin"], (q) => confirm(q, id), { commit: true });
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) =>
        q("update plots set status = 'available' where id = $1", [plotA]),
      ),
      /not allowed/i,
    );
  });

  it("the booking transitions exist exactly as the SRS describes, and the via flag does not leak after a trusted call", async () => {
    const t = (
      await db.query(
        "select from_status f, to_status t from plot_status_transitions where via = 'booking' order by 1,2",
      )
    ).rows;
    expect(t).toEqual([
      { f: "available", t: "reserved" },
      { f: "reserved", t: "available" },
      { f: "reserved", t: "booked" },
    ]);
    await asUser(db, ids["Sales Admin"], async (q) => {
      await reserve(q, plotA, cust);
      // same transaction, after the trusted function: a manual edit must NOT inherit the 'booking' path
      await expectDbError(
        q("update plots set status = 'booked' where id = $1", [plotA]),
        /not allowed/i,
      );
    });
  });
});

describe("confirm / convert (FR-BKG-003, 004)", () => {
  it("captures rate, discount and plan; booking Booked; plot Booked; audited", async () => {
    const id = await reserveAsAdmin(plotA);
    await asUser(db, ids["Sales Admin"], (q) => confirm(q, id, 2500.5, 150.25, "full"), {
      commit: true,
    });
    const b = (
      await db.query(
        "select status, rate::float8 rate, discount::float8 discount, payment_plan, booked_at is not null as at from bookings where id = $1",
        [id],
      )
    ).rows[0];
    expect(b).toEqual({
      status: "booked",
      rate: 2500.5,
      discount: 150.25,
      payment_plan: "full",
      at: true,
    });
    expect(await status("plots", plotA)).toBe("booked");
    const upd = (await audit("bookings.updated")).find((a) => a.entity_id === id);
    expect(upd?.before).toMatchObject({ status: "reserved" });
    expect(upd?.after).toMatchObject({ status: "booked", payment_plan: "full" });
  });

  it("accepts a zero discount and both plans; refuses bad input", async () => {
    const id = await reserveAsAdmin(plotA);
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => confirm(q, id, 100, 0, "cash")),
      /choose EMI or Full/i,
    );
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => confirm(q, id, -1, 0, "emi")),
      /zero or more/i,
    );
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => confirm(q, id, 100, -5, "emi")),
      /zero or more/i,
    );
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) =>
        q("select public.rpc_confirm_booking($1, null, 0, 'emi')", [id]),
      ),
      /zero or more/i,
    );
    await asUser(db, ids["Sales Admin"], (q) => confirm(q, id, 100, 0, "emi"));
    expect(await status("bookings", id)).toBe("reserved"); // the rolled-back attempts changed nothing
  });

  it("cannot be done twice, on an unknown id, or without bookings.add", async () => {
    const id = await reserveAsAdmin(plotA);
    for (const r of ["Management", "Accounts", "Customer"] as const)
      await expectDbError(
        asUser(db, ids[r], (q) => confirm(q, id)),
        /not allowed to confirm/i,
      );
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => confirm(q, "00000000-0000-4000-8000-000000000000")),
      /booking not found/i,
    );
    await asUser(db, ids["Sales Admin"], (q) => confirm(q, id), { commit: true });
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => confirm(q, id)),
      /only a reservation can be converted/i,
    );
  });

  it("refuses an EXPIRED reservation (it must be released and re-reserved)", async () => {
    const id = await reserveAsAdmin(plotA);
    await expire(id);
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => confirm(q, id)),
      /has expired/i,
    );
    expect(await status("plots", plotA)).toBe("reserved");
  });

  it("an Advisor cannot confirm somebody else's reservation (scope own)", async () => {
    const id = await reserveAsAdmin(plotA);
    await expectDbError(
      asUser(db, ids["Property Advisor"], (q) => confirm(q, id)),
      /booking not found/i,
    );
  });
});

describe("release (FR-BKG-002)", () => {
  it("an authorised user releases an EXPIRED reservation: plot Available again, booking Released, audited, re-reservable", async () => {
    const id = await reserveAsAdmin(plotA);
    await expire(id);
    await asUser(db, ids["Sales Admin"], (q) => release(q, id), { commit: true });
    const b = (
      await db.query(
        "select status, released_by, released_at is not null as at from bookings where id = $1",
        [id],
      )
    ).rows[0];
    expect(b).toEqual({ status: "released", released_by: ids["Sales Admin"], at: true });
    expect(await status("plots", plotA)).toBe("available");
    const upd = (await audit("bookings.updated")).find((a) => a.entity_id === id);
    expect(upd?.after).toMatchObject({ status: "released" });
    await asUser(db, ids["Super Admin"], (q) => reserve(q, plotA, custOfLogin), { commit: true });
    expect(await status("plots", plotA)).toBe("reserved");
  });

  it("refuses an active (not yet expired) reservation, a booked one, and callers without bookings.edit", async () => {
    const id = await reserveAsAdmin(plotA);
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => release(q, id)),
      /has not expired yet/i,
    );
    for (const r of ["Management", "Accounts", "Property Advisor", "Customer"] as const)
      await expectDbError(
        asUser(db, ids[r], (q) => release(q, id)),
        /not allowed to release/i,
      );
    await asUser(db, ids["Sales Admin"], (q) => confirm(q, id), { commit: true });
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => release(q, id)),
      /only a reservation can be released/i,
    );
    expect(await status("plots", plotA)).toBe("booked");
  });

  it("releasing twice is refused", async () => {
    const id = await reserveAsAdmin(plotA);
    await expire(id);
    await asUser(db, ids["Sales Admin"], (q) => release(q, id), { commit: true });
    await expectDbError(
      asUser(db, ids["Sales Admin"], (q) => release(q, id)),
      /only a reservation can be released/i,
    );
  });
});

describe("RLS: who sees which bookings", () => {
  it("'all' roles see every booking; the Customer sees only bookings of their linked customer record; anon none", async () => {
    const a = await reserveAsAdmin(plotA, cust);
    const b = await reserveAsAdmin(plotB, custOfLogin);
    const idsOf = async (role: string) =>
      (
        await asUser(db, ids[role], (q) => q("select id from bookings order by created_at, id"))
      ).rows.map((r) => r.id);
    for (const r of ["Super Admin", "Sales Admin", "Management", "Accounts"])
      expect((await idsOf(r)).sort()).toEqual([a, b].sort());
    expect(await idsOf("Customer")).toEqual([b]);
    expect(await idsOf("Investor")).toEqual([]); // no grant by default
    expect(await idsOf("Property Advisor")).toEqual([]); // created none
  });

  it("a role with view revoked sees nothing, and a self_downline scope fails closed", async () => {
    await reserveAsAdmin(plotA);
    await db.query(
      "update role_permissions set data_scope = 'self_downline' where role_id = (select id from roles where name = 'Management') and module_key = 'bookings'",
    );
    expect((await asUser(db, ids["Management"], (q) => q("select id from bookings"))).rows).toEqual(
      [],
    );
    await db.query(
      "update role_permissions set can_view = false where role_id = (select id from roles where name = 'Accounts') and module_key = 'bookings'",
    );
    expect((await asUser(db, ids["Accounts"], (q) => q("select id from bookings"))).rows).toEqual(
      [],
    );
  });
});

describe("no financial objects", () => {
  it("the only refund table is 3D-D's append-only refund_payments (commission / payout tables arrived with Week 4)", async () => {
    const t = (
      await db.query(
        "select tablename from pg_tables where schemaname = 'public' and tablename ~ 'refund'",
      )
    ).rows;
    expect(t).toEqual([{ tablename: "refund_payments" }]);
  });
});
