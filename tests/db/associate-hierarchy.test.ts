import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, expectDbError, freshDb, ROLE_NAMES, withRole } from "./helpers";

/** Week 4 / 4B-1 — hierarchy, Sponsor Code, public join, downline scope (FR-ASC-002..006, FR-ROL-003). */
type Q = (s: string, p?: unknown[]) => Promise<{ rows: Record<string, any>[] }>; // eslint-disable-line @typescript-eslint/no-explicit-any
let db: PGlite;
const ids: Record<string, string> = {};
const rank: Record<string, string> = {};
const node: Record<string, string> = {};
let advC: string, advA: string, advFree: string;

const as = <T>(user: string, fn: (q: Q) => Promise<T>, commit = false) =>
  asUser(db, user, fn as never, { commit }) as Promise<T>;
const svc = <T>(fn: (q: Q) => Promise<T>, commit = true) =>
  withRole(db, "service_role", null, fn as never, { commit }) as Promise<T>;
const SA = () => ids["Super Admin"];
const one = async (sql: string, p: unknown[] = []) =>
  (await db.query(sql, p)).rows[0] as Record<string, unknown>;
type Created = { id: string; associateCode: string; sponsorCode: string | null; replayed: boolean };
const create = (
  name: string,
  rk: string,
  sponsor: string | null = null,
  mobile: string | null = null,
  key = randomUUID(),
) =>
  as(
    SA(),
    (q) =>
      q("select public.rpc_create_associate($1,$2,$3,$4,$5,$6,$7,$8) r", [
        name,
        rank[rk],
        "2026-09-01",
        null,
        key,
        sponsor,
        mobile,
        null,
      ]).then((r) => r.rows[0].r as Created),
    true,
  );
const visibleNames = (user: string) =>
  as(user, (q) => q("select full_name from associates order by full_name")).then((r) =>
    r.rows.map((x) => x.full_name as string),
  );

beforeAll(async () => {
  db = await freshDb();
  for (const r of ROLE_NAMES)
    ids[r] = await createUser(db, { userId: r.toLowerCase().replace(/\s+/g, ".") + ".h", role: r });
  advC = await createUser(db, { userId: "adv.c", role: "Property Advisor" });
  advA = await createUser(db, { userId: "adv.a", role: "Property Advisor" });
  advFree = await createUser(db, { userId: "adv.free", role: "Property Advisor" });
  for (const c of ["PA", "SPA", "TM", "CBP"])
    rank[c] = (await one("select id from ranks where code = $1", [c])).id as string;
  // A(CBP) -> B(TM) -> C(SPA) -> D(PA), E(PA);  A -> F(SPA)
  node.A = (await create("A Root", "CBP")).id;
  node.B = (await create("B Tm", "TM", node.A)).id;
  node.C = (await create("C Spa", "SPA", node.B)).id;
  node.D = (await create("D Pa", "PA", node.C, "9000000001")).id;
  node.E = (await create("E Pa", "PA", node.C)).id;
  node.F = (await create("F Spa", "SPA", node.A)).id;
  await as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [node.C, advC]), true);
  await as(SA(), (q) => q("select public.rpc_set_associate_login($1,$2)", [node.A, advA]), true);
}, 240_000);
afterAll(async () => {
  await db.close();
});

describe("tree and Sponsor Code", () => {
  it("builds the closure table for the whole chain", async () => {
    const r = await one("select count(*)::int n from associate_closure where descendant_id = $1", [
      node.D,
    ]);
    expect(r.n).toBe(4); // D itself (depth 0), C, B, A
  });
  it("issues a Sponsor Code only to ranks at or above the minimum (SPA)", async () => {
    const rows = (
      await db.query<{ full_name: string; sponsor_code: string | null }>(
        "select full_name, sponsor_code from associates order by full_name",
      )
    ).rows;
    const by = Object.fromEntries(rows.map((r) => [r.full_name, r.sponsor_code]));
    expect(by["D Pa"]).toBeNull();
    expect(by["C Spa"]).toMatch(/^SP-[0-9A-F]{8}$/);
    expect(by["A Root"]).toMatch(/^SP-/);
  });
  it("refuses a sponsor below the minimum rank, an unknown sponsor and a self / inactive sponsor", async () => {
    await expectDbError(create("X1", "PA", node.D), /cannot sponsor new associates/);
    await expectDbError(create("X2", "PA", randomUUID()), /foreign key|cannot sponsor/);
    const g = (await create("Gone Spa", "SPA")).id;
    await as(SA(), (q) => q("select public.rpc_deactivate_associate($1)", [g]), true);
    await expectDbError(create("X3", "PA", g), /cannot sponsor new associates/);
  });
  it("never changes the sponsor, the Sponsor Code or the rank afterwards (even for the owner)", async () => {
    await expectDbError(
      db.query("update associates set sponsor_id = $1 where id = $2", [node.F, node.D]),
      /sponsor cannot be changed/,
    );
    await expectDbError(
      db.query("update associates set sponsor_code = 'SP-AAAAAAAA' where id = $1", [node.C]),
      /Sponsor Code cannot be changed/,
    );
    await expectDbError(
      db.query("update associates set sponsor_id = id where id = $1", [node.A]),
      /cannot be changed|check/,
    );
  });
  it("end users cannot read or write the closure table", async () => {
    await expectDbError(
      as(SA(), (q) => q("select * from associate_closure")),
      /permission denied/,
    );
    await expectDbError(
      db.query("update associate_closure set depth = 9 where depth = 0"),
      /cannot be edited directly/,
    );
  });
  it("rejects a duplicate mobile number on create", async () => {
    await expectDbError(create("Dup", "PA", node.C, "9000000001"), /mobile number already exists/);
    await expectDbError(create("Bad", "PA", node.C, "12ab"), /valid mobile/);
  });
});

describe("downline data scope (FR-ROL-003)", () => {
  it("Super Admin / Management / Sales Admin see everyone; Accounts, Investor, Customer see nothing", async () => {
    const all = ["A Root", "B Tm", "C Spa", "D Pa", "E Pa", "F Spa"];
    for (const r of ["Super Admin", "Management", "Sales Admin"])
      expect(await visibleNames(ids[r])).toEqual(expect.arrayContaining(all));
    for (const r of ["Accounts", "Investor", "Customer"])
      expect(await visibleNames(ids[r])).toEqual([]);
  });
  it("an Advisor sees own profile + the whole downline, never the upline or a sibling branch", async () => {
    const c = await visibleNames(advC);
    expect(c).toEqual(["C Spa", "D Pa", "E Pa"]);
    expect(c).not.toContain("B Tm");
    expect(c).not.toContain("F Spa");
    expect((await visibleNames(advA)).length).toBeGreaterThanOrEqual(6);
  });
  it("an unlinked advisor sees nothing; the sponsor column hides an invisible upline", async () => {
    expect(await visibleNames(advFree)).toEqual([]);
    const r = await as(advC, (q) =>
      q(
        "select a.full_name, s.full_name sponsor from associates a left join associates s on s.id = a.sponsor_id where a.id = $1",
        [node.C],
      ),
    );
    expect(r.rows[0].sponsor).toBeNull(); // B is outside C's scope
  });
  it("an advisor cannot write associates", async () => {
    await expectDbError(
      as(advC, (q) =>
        q("select public.rpc_create_associate($1,$2,$3,$4,$5)", [
          "Hack",
          rank.PA,
          "2026-09-01",
          null,
          randomUUID(),
        ]),
      ),
      /not allowed to add/,
    );
  });
});

describe("public join (FR-ASC-005) and approval", () => {
  let code: string;
  let pending: string;
  beforeAll(async () => {
    code = (await one("select sponsor_code::text c from associates where id = $1", [node.C]))
      .c as string;
  });
  const join = (c: string, name = "Joiner One", mobile = "9111111111") =>
    svc((q) =>
      q("select public.rpc_join_associate($1,$2,$3,$4) r", [c, name, mobile, null]).then(
        (r) => r.rows[0].r as { id: string; status: string },
      ),
    );

  it("the sponsor check is valid / invalid only, and only for the server", async () => {
    expect(
      (await svc((q) => q("select public.rpc_check_sponsor_code($1) ok", [code]))).rows[0].ok,
    ).toBe(true);
    expect(
      (await svc((q) => q("select public.rpc_check_sponsor_code($1) ok", ["SP-NOPE0000"]))).rows[0]
        .ok,
    ).toBe(false);
    await expectDbError(
      withRole(db, "anon", null, (q) => q("select public.rpc_check_sponsor_code($1)", [code])),
      /permission denied/,
    );
    await expectDbError(
      as(SA(), (q) =>
        q("select public.rpc_join_associate($1,$2,$3,$4)", [code, "x", "9222222222", null]),
      ),
      /permission denied/,
    );
  });
  it("stores a pending request: no code, no history, not in the tree; visible to the sponsor (to approve it) and Super Admin only", async () => {
    const r = await join(code);
    pending = r.id;
    expect(r.status).toBe("pending");
    const row = await one(
      "select associate_code, approval_status, sponsor_id from associates where id = $1",
      [pending],
    );
    expect(row.associate_code).toBeNull();
    expect(row.approval_status).toBe("pending");
    expect(row.sponsor_id).toBe(node.C);
    expect(
      (
        await one("select count(*)::int n from associate_closure where descendant_id = $1", [
          pending,
        ])
      ).n,
    ).toBe(0);
    expect(
      (
        await one("select count(*)::int n from associate_rank_history where associate_id = $1", [
          pending,
        ])
      ).n,
    ).toBe(0);
    // since 20270509100000_associate_onboarding the sponsor (and its uplines) see the pending request placed under them
    expect(await visibleNames(advC)).toContain("Joiner One");
    expect(await visibleNames(advFree)).not.toContain("Joiner One");
    expect(await visibleNames(SA())).toContain("Joiner One");
  });
  it("refuses an invalid code with the generic error, and a duplicate mobile", async () => {
    await expectDbError(join("SP-NOPE0000", "Y", "9333333333"), /Sponsor Code is not valid/);
    await expectDbError(join(code), /already exists/);
    await expectDbError(join(code, "", "9333333333"), /enter your name/);
    await expectDbError(join(code, "Z", "98"), /valid mobile/);
  });
  it("staff with associates.edit (scope all) or the sponsor / an upline can decide; Management, Sales Admin and an unrelated advisor cannot", async () => {
    for (const u of [ids.Management, advFree, ids["Sales Admin"]])
      await expectDbError(
        as(u, (q) => q("select public.rpc_decide_join($1,true,null)", [pending])),
        /not allowed to decide/,
      );
    // the sponsor may (rolled back; the Super Admin decides it below)
    const r = await as(advC, (q) => q("select public.rpc_decide_join($1,true,null) r", [pending]));
    expect((r as { rows: { r: { status: string } }[] }).rows[0].r.status).toBe("approved");
  });
  it("rejecting needs a reason and cannot be undone; approving gives code + history + tree position + login-ready", async () => {
    const other = (await join(code, "Rejected One", "9444444444")).id;
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_decide_join($1,false,null)", [other])),
      /reason/,
    );
    await as(
      SA(),
      (q) => q("select public.rpc_decide_join($1,false,'duplicate lead')", [other]),
      true,
    );
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_decide_join($1,true,null)", [other])),
      /already decided/,
    );
    // a rejected number can be used again
    await join(code, "Rejected Again", "9444444444");

    await as(SA(), (q) => q("select public.rpc_decide_join($1,true,null)", [pending]), true);
    const a = await one(
      "select associate_code, approval_status, sponsor_code from associates where id = $1",
      [pending],
    );
    expect(a.approval_status).toBe("approved");
    expect(String(a.associate_code)).toMatch(/^DEV-ASC-/);
    expect(a.sponsor_code).toBeNull(); // joins at the lowest rank (PA)
    expect(
      (
        await one("select count(*)::int n from associate_rank_history where associate_id = $1", [
          pending,
        ])
      ).n,
    ).toBe(1);
    expect(await visibleNames(advC)).toContain("Joiner One");
    expect(await visibleNames(advA)).toContain("Joiner One");
    expect(await visibleNames(advFree)).toEqual([]);
  });
  it("cannot be approved if the sponsor was deactivated meanwhile", async () => {
    const s = (await create("Soon Gone", "SPA")).id;
    const c = (await one("select sponsor_code::text c from associates where id = $1", [s]))
      .c as string;
    const j = (await join(c, "Orphan", "9555555555")).id;
    await as(SA(), (q) => q("select public.rpc_deactivate_associate($1)", [s]), true);
    await expectDbError(
      as(SA(), (q) => q("select public.rpc_decide_join($1,true,null)", [j])),
      /can no longer sponsor/,
    );
    await expectDbError(join(c, "New", "9666666666"), /Sponsor Code is not valid/);
  });
});
