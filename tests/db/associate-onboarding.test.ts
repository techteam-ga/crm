import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/**
 * Associate self-registration through a Sponsor link (migration 20270509100000_associate_onboarding):
 * join with a login → upline / staff approval → profile completion → activation as a Property Advisor.
 */
type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, any>[] }>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
const ids: Record<string, string> = {};
const rank: Record<string, string> = {};
const node: Record<string, string> = {};
const login: Record<string, string> = {};
let sponsorCodeC = "";

const as = <T>(user: string, fn: (q: Q) => Promise<T>, commit = false) =>
  asUser(db, user, fn as never, { commit }) as Promise<T>;
const svc = <T>(fn: (q: Q) => Promise<T>, commit = true) =>
  withRole(db, "service_role", null, fn as never, { commit }) as Promise<T>;
const SA = () => ids["Super Admin"];
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows[0] as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const create = (name: string, rk: string, sponsor: string | null = null) =>
  as(
    SA(),
    (q) =>
      q("select public.rpc_create_associate($1,$2,$3,$4,$5,$6,$7,$8) r", [
        name,
        rank[rk],
        "2026-09-01",
        null,
        randomUUID(),
        sponsor,
        null,
        null,
      ]).then((r) => r.rows[0].r as { id: string; sponsorCode: string | null }),
    true,
  );

/** What the server does: create the Auth account, then call join v2 (service role). */
async function join(name: string, mobile: string, loginId: string, code = sponsorCodeC) {
  const authId = (
    await one("insert into auth.users (email) values ($1) returning id", [
      `${randomUUID()}@users.signature.invalid`,
    ])
  ).id as string;
  const r = await svc((q) =>
    q("select public.rpc_join_associate_v2($1,$2,$3,$4,$5,$6,$7,$8,$9) r", [
      code,
      name,
      mobile,
      null,
      "1990-05-01",
      "Pune",
      "Maharashtra",
      loginId,
      authId,
    ]),
  );
  return { authId, id: r.rows[0].r.id as string };
}
const decide = (
  user: string,
  id: string,
  approve: boolean,
  reason: string | null = null,
  commit = true,
) => as(user, (q) => q("select public.rpc_decide_join($1,$2,$3) r", [id, approve, reason]), commit);
const docTypes = async () =>
  (
    await db.query<{ id: string }>(
      "select id from master_items where master_type = 'associate_document_type' and is_active order by sort_order",
    )
  ).rows.map((r) => r.id);
async function uploadAll(user: string, associateId: string) {
  for (const t of await docTypes())
    await svc((q) =>
      q("select public.rpc_save_onboarding_document($1,$2,$3,$4,$5,$6,$7)", [
        user,
        t,
        `associates/${associateId}/${randomUUID()}.pdf`,
        "doc.pdf",
        "application/pdf",
        1234,
        "a".repeat(64),
      ]),
    );
}
const PROFILE = {
  addressLine: "12 MG Road",
  city: "Pune",
  state: "Maharashtra",
  pincode: "411001",
  pan: "ABCDE1234F",
  aadhaar: "234123412346",
  profession: "Salaried",
  bankAccountHolder: "New Joiner",
  bankAccountNumber: "123456789012",
  bankIfsc: "HDFC0001234",
  bankName: "HDFC",
  nomineeName: "Spouse Name",
  nomineeRelationship: "Spouse",
  nomineePhone: "9876543210",
};
const complete = (user: string, p: Record<string, unknown> = PROFILE) =>
  svc((q) => q("select public.rpc_complete_onboarding($1,$2) r", [user, JSON.stringify(p)]));

beforeAll(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES)
    ids[r] = await createUser(db, { userId: r.toLowerCase().replace(/\s+/g, ".") + ".o", role: r });
  for (const c of ["PA", "SPA", "TM", "CBP"])
    rank[c] = (await one("select id from ranks where code = $1", [c])).id as string;
  // A(CBP) -> B(TM) -> C(SPA) -> D(PA);  A -> F(SPA)
  node.A = (await create("A Root", "CBP")).id;
  node.B = (await create("B Tm", "TM", node.A)).id;
  const c = await create("C Spa", "SPA", node.B);
  node.C = c.id;
  sponsorCodeC = c.sponsorCode!;
  node.D = (await create("D Pa", "PA", node.C)).id;
  node.F = (await create("F Spa", "SPA", node.A)).id;
  for (const k of ["A", "C", "D", "F"]) {
    login[k] = await createUser(db, {
      userId: `adv.${k.toLowerCase()}.o`,
      role: "Property Advisor",
    });
    await as(
      SA(),
      (q) => q("select public.rpc_set_associate_login($1,$2)", [node[k], login[k]]),
      true,
    );
  }
}, 240_000);
afterAll(async () => {
  await db.close();
});

describe("join v2 (public registration with a login)", () => {
  it("creates a restricted login and a pending request under the sponsor", async () => {
    const j = await join("Joiner One", "9811111111", "joiner.one");
    const a = await one(
      "select approval_status, onboarding_status, applicant_user_id, user_id, sponsor_id, associate_code from associates where id = $1",
      [j.id],
    );
    expect(a).toMatchObject({
      approval_status: "pending",
      onboarding_status: "awaiting_approval",
      applicant_user_id: j.authId,
      user_id: null,
      sponsor_id: node.C,
      associate_code: null,
    });
    const u = await one(
      "select u.user_id, u.must_change_password, u.status, r.name, r.panel from users u join roles r on r.id = u.role_id where u.id = $1",
      [j.authId],
    );
    expect(u).toMatchObject({
      user_id: "joiner.one",
      must_change_password: false,
      status: "active",
      name: "Associate Applicant",
      panel: "advisor",
    });
    const p = await one(
      "select city, date_of_birth::text dob from associate_profiles where associate_id = $1",
      [j.id],
    );
    expect(p).toMatchObject({ city: "Pune", dob: "1990-05-01" });
    // the sponsor and the uplines are notified
    const n = await one(
      "select count(*)::int n from notifications where kind = 'join_request' and entity_id = $1",
      [j.id],
    );
    expect(n.n).toBe(2); // C and A have logins (B has none)
    expect(
      (
        await one(
          "select count(*)::int n from audit_logs where action = 'associates.join_submitted' and entity_id = $1",
          [j.id],
        )
      ).n,
    ).toBe(1);
  });
  it("is callable by the service role only", async () => {
    const args = [sponsorCodeC, "X", "9822222222", null, null, null, null, "x.user", randomUUID()];
    const sql = "select public.rpc_join_associate_v2($1,$2,$3,$4,$5,$6,$7,$8,$9)";
    await expectDbError(
      withRole(db, "anon", null, (q) => q(sql, args)),
      /permission denied/,
    );
    await expectDbError(
      as(SA(), (q) => q(sql, args)),
      /permission denied/,
    );
  });
  it("refuses a taken User ID, a duplicate mobile and an invalid Sponsor Code", async () => {
    await expectDbError(join("Dup Login", "9833333333", "joiner.one"), /User ID is already taken/);
    await expectDbError(
      join("Dup Mobile", "9811111111", "dup.mobile"),
      /mobile number already exists/,
    );
    await expectDbError(
      join("Bad Code", "9844444444", "bad.code", "SP-00000000"),
      /Sponsor Code is not valid/,
    );
    expect(
      (await one("select count(*)::int n from users where user_id in ('dup.mobile','bad.code')")).n,
    ).toBe(0);
  });
  it("the applicant login sees no module data", async () => {
    const u = (await one("select id from users where user_id = 'joiner.one'")).id as string;
    for (const t of ["associates", "customers", "bookings", "plots", "associate_profiles"]) {
      const r = await as(u, (q) => q(`select count(*)::int n from ${t}`));
      expect(r.rows[0].n, t).toBe(t === "associate_profiles" ? 1 : 0); // only its own onboarding row
    }
  });
});

describe("who may see and decide a pending request", () => {
  let req: { authId: string; id: string };
  beforeAll(async () => {
    req = await join("Joiner Two", "9855555555", "joiner.two");
  });
  it("the sponsor and every upline see it; a sibling and a downline do not", async () => {
    const sees = async (u: string) =>
      (await as(u, (q) => q("select count(*)::int n from associates where id = $1", [req.id])))
        .rows[0].n;
    expect(await sees(login.C)).toBe(1);
    expect(await sees(login.A)).toBe(1);
    expect(await sees(login.F)).toBe(0);
    expect(await sees(login.D)).toBe(0);
  });
  it("a sibling, a downline, Sales Admin (view only) and Accounts cannot decide", async () => {
    await expectDbError(decide(login.F, req.id, true, null, false), /not allowed/);
    await expectDbError(decide(login.D, req.id, true, null, false), /not allowed/);
    await expectDbError(decide(ids["Sales Admin"], req.id, true, null, false), /not allowed/);
    await expectDbError(decide(ids["Accounts"], req.id, true, null, false), /not allowed/);
  });
  it("the sponsor, an upline and the Super Admin can decide (rolled back)", async () => {
    for (const u of [login.C, login.A, SA()]) {
      const r = await decide(u, req.id, true, null, false);
      expect((r as { rows: { r: { status: string } }[] }).rows[0].r.status).toBe("approved");
    }
  });
  it("approval issues the code, places the associate in the tree and asks for the profile", async () => {
    await decide(login.C, req.id, true);
    const a = await one(
      "select approval_status, onboarding_status, associate_code, user_id from associates where id = $1",
      [req.id],
    );
    expect(a.approval_status).toBe("approved");
    expect(a.onboarding_status).toBe("profile_pending");
    expect(a.associate_code).toMatch(/^DEV-ASC-/);
    expect(a.user_id).toBeNull();
    expect(
      (
        await one("select count(*)::int n from associate_closure where descendant_id = $1", [
          req.id,
        ])
      ).n,
    ).toBe(4); // itself, C, B, A
    expect(
      (
        await one(
          "select count(*)::int n from notifications where kind = 'join_decision' and user_id = $1",
          [req.authId],
        )
      ).n,
    ).toBe(1);
    await expectDbError(decide(SA(), req.id, false, "late"), /already decided/);
  });
  it("rejection needs a reason and records it", async () => {
    const r = await join("Joiner Rejected", "9866666666", "joiner.rej");
    await expectDbError(decide(login.A, r.id, false, null), /reason/);
    await decide(login.A, r.id, false, "Incomplete details");
    expect(
      await one(
        "select approval_status, onboarding_status, reject_reason from associates where id = $1",
        [r.id],
      ),
    ).toMatchObject({
      approval_status: "rejected",
      onboarding_status: "rejected",
      reject_reason: "Incomplete details",
    });
    await expectDbError(complete(r.authId), /cannot be completed now/);
  });
});

describe("profile completion and activation", () => {
  let req: { authId: string; id: string };
  beforeAll(async () => {
    req = await join("Joiner Three", "9877777777", "joiner.three");
  });
  it("cannot complete or upload before approval", async () => {
    await expectDbError(complete(req.authId), /cannot be completed now/);
    await expectDbError(uploadAll(req.authId, req.id), /only after approval/);
  });
  it("requires every required document and the mandatory fields", async () => {
    await decide(SA(), req.id, true);
    await expectDbError(complete(req.authId), /upload the required documents/);
    await uploadAll(req.authId, req.id);
    await expectDbError(complete(req.authId, { ...PROFILE, pan: "" }), /PAN/);
    await expectDbError(complete(req.authId, { ...PROFILE, nomineeName: "" }), /nominee/);
    await expectDbError(complete(req.authId, { ...PROFILE, bankIfsc: "" }), /bank/);
  });
  it("requires the joining fee only when the setting is above 0", async () => {
    await db.query(
      "update settings set value = '1000'::jsonb where key = 'associates.joining_fee_amount'",
    );
    try {
      await expectDbError(complete(req.authId), /joining fee/);
    } finally {
      await db.query(
        "update settings set value = '0'::jsonb where key = 'associates.joining_fee_amount'",
      );
    }
  });
  it("only the applicant's own login can complete it", async () => {
    await expectDbError(complete(login.D), /application not found/);
    await expectDbError(
      as(req.authId, (q) =>
        q("select public.rpc_complete_onboarding($1,$2)", [req.authId, JSON.stringify(PROFILE)]),
      ),
      /permission denied/,
    );
  });
  it("activates: Property Advisor role, linked login, identity saved, sponsor notified", async () => {
    await complete(req.authId);
    const a = await one(
      "select onboarding_status, user_id, pan, aadhaar, profession, profile_completed_at from associates where id = $1",
      [req.id],
    );
    expect(a).toMatchObject({
      onboarding_status: "active",
      user_id: req.authId,
      pan: "ABCDE1234F",
      aadhaar: "234123412346",
      profession: "Salaried",
    });
    expect(a.profile_completed_at).not.toBeNull();
    expect(
      (
        await one("select r.name from users u join roles r on r.id = u.role_id where u.id = $1", [
          req.authId,
        ])
      ).name,
    ).toBe("Property Advisor");
    expect(
      await one("select bank_ifsc, pincode from associate_profiles where associate_id = $1", [
        req.id,
      ]),
    ).toMatchObject({ bank_ifsc: "HDFC0001234", pincode: "411001" });
    expect(
      (await one("select name from associate_nominees where associate_id = $1", [req.id])).name,
    ).toBe("Spouse Name");
    expect(
      (
        await one(
          "select count(*)::int n from notifications where kind = 'join_activated' and entity_id = $1",
          [req.id],
        )
      ).n,
    ).toBe(2);
    // the new advisor now works like any linked associate: sees itself; its sponsor sees it in the downline
    const me = await as(req.authId, (q) => q("select app.current_associate_id() id"));
    expect(me.rows[0].id).toBe(req.id);
    expect(
      (
        await as(login.C, (q) =>
          q("select count(*)::int n from associates where id = $1", [req.id]),
        )
      ).rows[0].n,
    ).toBe(1);
    await expectDbError(complete(req.authId), /cannot be completed now/);
  });
  it("an approved-but-incomplete applicant cannot approve others", async () => {
    const pending = await join("Joiner Four", "9888888888", "joiner.four");
    await decide(SA(), pending.id, true);
    const other = await join("Joiner Five", "9899999999", "joiner.five");
    await expectDbError(decide(pending.authId, other.id, true, null, false), /not allowed/);
  });
});

describe("legacy and guards", () => {
  it("an old-style request (no login) still approves to an active associate", async () => {
    const r = await svc((q) =>
      q("select public.rpc_join_associate($1,$2,$3,$4) r", [
        sponsorCodeC,
        "Legacy Joiner",
        "9700000001",
        null,
      ]),
    );
    const id = r.rows[0].r.id as string;
    expect(
      (await one("select onboarding_status from associates where id = $1", [id])).onboarding_status,
    ).toBe("awaiting_approval");
    await decide(SA(), id, true);
    expect(
      await one("select onboarding_status, approval_status from associates where id = $1", [id]),
    ).toMatchObject({
      onboarding_status: "active",
      approval_status: "approved",
    });
  });
  it("admin-created associates are active and the onboarding fields are protected", async () => {
    expect(
      (await one("select onboarding_status from associates where id = $1", [node.A]))
        .onboarding_status,
    ).toBe("active");
    await expectDbError(
      db.query("update associates set onboarding_status = 'profile_pending' where id = $1", [
        node.A,
      ]),
      /onboarding step cannot be changed/,
    );
    const u = (await one("select id from users where user_id = 'joiner.two'")).id;
    await expectDbError(
      db.query("update associates set applicant_user_id = $1 where id = $2", [u, node.F]),
      /applicant login cannot be changed/,
    );
  });
  it("onboarding documents are append-only", async () => {
    await expectDbError(db.query("delete from associate_documents"), /append-only/);
  });
});

describe("assign a booking right after approval (pop-up after Approve)", () => {
  let req: { authId: string; id: string };
  let plot: string;
  let plot2: string;
  let cust: string;
  beforeAll(async () => {
    await db.query("select app.load_rank_sheet()"); // commission percentages (the client sheet as data)
    req = await join("Joiner Booked", "9811112222", "joiner.booked");
    await decide(SA(), req.id, true);
    const proj = (
      await one(
        "insert into projects (name, location) values ('Onboarding Vista','Dhanbad') returning id",
      )
    ).id;
    plot = (
      await one(
        "insert into plots (project_id, plot_no, rate) values ($1,'OB-1',100000) returning id",
        [proj],
      )
    ).id;
    plot2 = (
      await one(
        "insert into plots (project_id, plot_no, rate) values ($1,'OB-2',100000) returning id",
        [proj],
      )
    ).id;
  });
  it("staff create the customer for the new associate (introducing associate = the new associate)", async () => {
    cust = await as(
      SA(),
      (q) =>
        q(
          "insert into customers (name, associate_id) values ('Customer of the joiner', $1) returning id",
          [req.id],
        ).then((r) => r.rows[0].id as string),
      true,
    );
    expect(
      (await one("select associate_id from customers where id = $1", [cust])).associate_id,
    ).toBe(req.id);
  });
  it("staff reserve and confirm the plot with the newly approved associate as the seller; commission follows", async () => {
    const booking = await as(
      SA(),
      (q) =>
        q("select public.rpc_reserve_plot($1,$2,$3) id", [plot, cust, req.id]).then(
          (r) => r.rows[0].id as string,
        ),
      true,
    );
    await as(
      SA(),
      (q) => q("select public.rpc_confirm_booking($1,100000,0,'full')", [booking]),
      true,
    );
    const b = await one("select status, associate_id from bookings where id = $1", [booking]);
    expect(b).toMatchObject({ status: "booked", associate_id: req.id });
    expect((await one("select status from plots where id = $1", [plot])).status).toBe("booked");
    const lines = (
      await db.query<{ associate_id: string; type: string }>(
        "select associate_id, type from commissions where booking_id = $1",
        [booking],
      )
    ).rows;
    expect(lines.some((l) => l.associate_id === req.id && l.type === "direct")).toBe(true);
    expect(lines.length).toBeGreaterThan(1); // + leadership lines for the uplines
    // the booking does not skip the applicant's own Complete Profile step
    expect(
      (await one("select onboarding_status from associates where id = $1", [req.id]))
        .onboarding_status,
    ).toBe("profile_pending");
  });
  it("the sponsor (an advisor) cannot book on behalf of the new associate", async () => {
    // the joiner's customer is invisible to the sponsor (advisors see their own customers only)
    await expectDbError(
      as(login.C, (q) => q("select public.rpc_reserve_plot($1,$2,$3)", [plot2, cust, req.id])),
      /customer not found/,
    );
    // even with her own customer, an advisor always books as herself
    const own = await as(
      login.C,
      (q) =>
        q("insert into customers (name) values ('Customer of the sponsor') returning id").then(
          (r) => r.rows[0].id as string,
        ),
      true,
    );
    await expectDbError(
      as(login.C, (q) => q("select public.rpc_reserve_plot($1,$2,$3)", [plot2, own, req.id])),
      /you can only book as yourself/,
    );
  });
});
