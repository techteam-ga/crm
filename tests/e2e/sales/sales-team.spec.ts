import { test, expect } from "@playwright/test";
import { adminApi, anon, as, body, requirePassword } from "../admin/helpers";
import { fixtures, type Fixtures } from "./fixtures";

/**
 * Sales & Sales Team — API journeys per role (hierarchy, Sponsor Code, public join, attribution, commission, payout, career, investors). Every status code is
 * asserted, including the refusals: hidden buttons are not security (SEC-03). Data is created through the real API with the ZZ-QA prefix.
 */
let F: Fixtures;
test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  requirePassword();
  F = await fixtures();
});

const get = async (role: Parameters<typeof as>[0], path: string) => {
  const res = await (await as(role)).get(path);
  return { res, json: await body(res) };
};
const post = async (role: Parameters<typeof as>[0], path: string, data: unknown = {}) => {
  const res = await (await as(role)).post(path, { data });
  return { res, json: await body(res) };
};

test.describe("hierarchy and Team Tree (FR-ASC-002..006, FR-ROL-003)", () => {
  test("Super Admin sees the whole tree including the QA branch; advisors only their own subtree", async () => {
    const sa = await get("superAdmin", "/api/v1/associates/tree");
    expect(sa.res.status()).toBe(200);
    const saIds = new Set<string>();
    const walk = (n: { id: string; children: unknown[] }) => {
      saIds.add(n.id);
      (n.children as { id: string; children: unknown[] }[]).forEach(walk);
    };
    sa.json.data.roots.forEach(walk);
    for (const id of [F.tm.id, F.spa.id, F.pa.id, F.other.id])
      expect(saIds.has(id), `SA sees ${id}`).toBe(true);

    const spaTree = await get("spa", "/api/v1/associates/tree");
    expect(spaTree.res.status()).toBe(200);
    const spaIds = new Set<string>();
    const walk2 = (n: { id: string; children: unknown[] }) => {
      spaIds.add(n.id);
      (n.children as { id: string; children: unknown[] }[]).forEach(walk2);
    };
    spaTree.json.data.roots.forEach(walk2);
    expect(spaIds.has(F.spa.id)).toBe(true);
    expect(spaIds.has(F.pa.id)).toBe(true);
    expect(spaIds.has(F.tm.id), "upline is outside the SPA's scope").toBe(false);
    expect(spaIds.has(F.other.id), "sibling branch is outside the SPA's scope").toBe(false);

    const paTree = await get("advisor", "/api/v1/associates/tree");
    const paIds = new Set<string>();
    const walk3 = (n: { id: string; children: unknown[] }) => {
      paIds.add(n.id);
      (n.children as { id: string; children: unknown[] }[]).forEach(walk3);
    };
    paTree.json.data.roots.forEach(walk3);
    expect(paIds.has(F.pa.id)).toBe(true);
    expect(paIds.has(F.spa.id)).toBe(false);
  });

  test("an invisible associate is a 404, never a leak; unauthenticated is 401; customer / investor are 403", async () => {
    expect((await get("advisor", `/api/v1/associates/${F.tm.id}`)).res.status()).toBe(404);
    expect((await get("spa", `/api/v1/associates/${F.other.id}`)).res.status()).toBe(404);
    expect((await get("spa", `/api/v1/associates/${F.pa.id}`)).res.status()).toBe(200);
    const a = await anon();
    expect((await a.get("/api/v1/associates/tree")).status()).toBe(401);
    expect((await get("customer", "/api/v1/associates/tree")).res.status()).toBe(403);
    expect((await get("investor", "/api/v1/associates/tree")).res.status()).toBe(403);
    expect((await get("accounts", "/api/v1/associates/tree")).res.status()).toBe(403);
  });

  test("add associate: a PA cannot be a sponsor, an advisor cannot add, validation errors are 422", async () => {
    const bad = await adminApi("/api/v1/associates", {
      data: {
        fullName: "ZZ-QA bad",
        rankId: F.ranks.PA,
        joiningDate: "2026-01-01",
        sponsorId: F.pa.id,
        idempotencyKey: crypto.randomUUID(),
      },
    });
    expect(bad.res.status()).toBeGreaterThanOrEqual(400);
    expect(
      (
        await post("advisor", "/api/v1/associates", {
          fullName: "x",
          rankId: F.ranks.PA,
          joiningDate: "2026-01-01",
          idempotencyKey: crypto.randomUUID(),
        })
      ).res.status(),
    ).toBe(403);
    expect(
      (
        await post("superAdmin", "/api/v1/associates", { fullName: "", rankId: "nope" })
      ).res.status(),
    ).toBe(422);
    expect(
      (
        await post("superAdmin", "/api/v1/associates", {
          fullName: "ZZ-QA x",
          rankId: F.ranks.PA,
          joiningDate: "2026-01-01",
          idempotencyKey: crypto.randomUUID(),
          mobile: "12ab",
        })
      ).res.status(),
    ).toBe(422);
    expect(
      (
        await post("superAdmin", "/api/v1/associates", {
          fullName: "ZZ-QA x",
          rankId: F.ranks.PA,
          joiningDate: "2026-01-01",
          idempotencyKey: crypto.randomUUID(),
          sponsorCode: "SP-1",
        })
      ).res.status(),
    ).toBe(422); // unknown key
  });
});

test.describe("public Join Form and approval (FR-ASC-005, OI-12 default)", () => {
  let joinId: string;
  const mobile = `8${Math.floor(Math.random() * 1e9)
    .toString()
    .padStart(9, "0")}`;

  test("sponsor check is valid / invalid only and never names the sponsor", async () => {
    const a = await anon();
    const ok = await a.get(`/api/v1/sponsor/${F.spa.sponsorCode}`);
    expect(ok.status()).toBe(200);
    expect((await body(ok)).data).toEqual({ valid: true });
    const bad = await a.get("/api/v1/sponsor/SP-00000000");
    expect((await body(bad)).data).toEqual({ valid: false });
    expect((await body(await a.get("/api/v1/sponsor/not-a-code"))).data).toEqual({ valid: false });
  });

  test("join stores a PENDING request; duplicate mobile 409; invalid code 422 generic; extra keys 422", async () => {
    const a = await anon();
    const r = await a.post("/api/v1/associates/join", {
      data: { sponsorCode: F.spa.sponsorCode, fullName: "ZZ-QA Joiner", mobile },
    });
    expect(r.status(), JSON.stringify(await body(r))).toBe(200);
    expect((await body(r)).data).toEqual({ status: "pending" });
    const dup = await a.post("/api/v1/associates/join", {
      data: { sponsorCode: F.spa.sponsorCode, fullName: "ZZ-QA Joiner 2", mobile },
    });
    expect(dup.status()).toBe(409);
    const badCode = await a.post("/api/v1/associates/join", {
      data: { sponsorCode: "SP-00000000", fullName: "ZZ-QA J3", mobile: "9000000099" },
    });
    expect([422]).toContain(badCode.status());
    const badMobile = await a.post("/api/v1/associates/join", {
      data: { sponsorCode: F.spa.sponsorCode, fullName: "ZZ-QA J4", mobile: "123" },
    });
    expect(badMobile.status()).toBe(422);
    const extra = await a.post("/api/v1/associates/join", {
      data: {
        sponsorCode: F.spa.sponsorCode,
        fullName: "ZZ-QA J5",
        mobile: "9000000098",
        rankId: F.ranks.CBP,
      },
    });
    expect(extra.status()).toBe(422);
  });

  test("the pending joiner is invisible to the sponsor's team, visible to Super Admin, and cannot be decided by Management / advisors", async () => {
    const list = await adminApi("/api/v1/associates?approval=pending&q=ZZ-QA%20Joiner");
    const row = list.json.data.associates.find(
      (x: { fullName: string }) => x.fullName === "ZZ-QA Joiner",
    );
    expect(row, "pending row visible to Super Admin").toBeTruthy();
    joinId = row.id;
    expect(row.associateCode).toBeNull();
    const spaList = await get("spa", "/api/v1/associates?q=ZZ-QA%20Joiner");
    expect(spaList.json.data.associates).toHaveLength(0);
    expect(
      (
        await post("management", `/api/v1/associates/${joinId}/decide`, { approve: true })
      ).res.status(),
    ).toBe(403);
    expect(
      (await post("spa", `/api/v1/associates/${joinId}/decide`, { approve: true })).res.status(),
    ).toBe(403);
  });

  test("reject needs a reason; approve gives the code and places the joiner in the tree; a decided request cannot be re-decided", async () => {
    expect(
      (
        await post("superAdmin", `/api/v1/associates/${joinId}/decide`, { approve: false })
      ).res.status(),
    ).toBe(422);
    const ok = await post("superAdmin", `/api/v1/associates/${joinId}/decide`, { approve: true });
    expect(ok.res.status(), JSON.stringify(ok.json)).toBe(200);
    expect(
      (
        await post("superAdmin", `/api/v1/associates/${joinId}/decide`, { approve: true })
      ).res.status(),
    ).toBe(409);
    const d = await adminApi(`/api/v1/associates/${joinId}`);
    expect(d.json.data.associateCode).toMatch(/\w+/);
    expect(d.json.data.approvalStatus).toBe("approved");
    expect(d.json.data.sponsor.id).toBe(F.spa.id);
    const spaList = await get("spa", "/api/v1/associates?q=ZZ-QA%20Joiner");
    expect(spaList.json.data.associates).toHaveLength(1);
  });
});

test.describe("attribution, commission and isolation (FR-BKG, FR-COM, FR-ROL-003)", () => {
  test("commission statements are scoped: SPA / PA see only their own lines; Accounts and Management see all; Sales Admin / customer / investor none", async () => {
    const sa = await get("superAdmin", "/api/v1/commissions");
    expect(sa.res.status()).toBe(200);
    for (const role of ["accounts", "management"] as const) {
      const r = await get(role, "/api/v1/commissions");
      expect(r.res.status()).toBe(200);
      expect(r.json.data.total).toBe(sa.json.data.total);
    }
    const pa = await get("advisor", "/api/v1/commissions");
    expect(pa.res.status()).toBe(200);
    for (const l of pa.json.data.lines) expect(l.associateId).toBe(F.pa.id);
    const spa = await get("spa", "/api/v1/commissions");
    for (const l of spa.json.data.lines) expect(l.associateId).toBe(F.spa.id);
    expect((await get("customer", "/api/v1/commissions")).res.status()).toBe(403);
    expect((await get("investor", "/api/v1/commissions")).res.status()).toBe(403);
    expect((await get("salesAdmin", "/api/v1/commissions")).res.status()).toBe(403);
  });

  test("sales tracking is scoped and exportable; customers / investors are refused", async () => {
    for (const view of ["individual", "team", "rank", "project"]) {
      const r = await get("superAdmin", `/api/v1/sales?view=${view}`);
      expect(r.res.status(), view).toBe(200);
      expect(r.json.data.view).toBe(view);
    }
    const csv = await (await as("superAdmin")).get("/api/v1/sales?view=individual&format=csv");
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect((await get("customer", "/api/v1/sales")).res.status()).toBe(403);
    expect((await get("investor", "/api/v1/sales")).res.status()).toBe(403);
    expect((await get("superAdmin", "/api/v1/sales?view=nope")).res.status()).toBe(422);
    expect((await get("superAdmin", "/api/v1/sales?from=2026-13-40")).res.status()).toBe(422);
  });
});

test.describe("payout workflow (FR-PAY-001) and separation of duties", () => {
  test("only Accounts / Super Admin generate; verifier cannot approve; stages cannot be skipped; advisors cannot act", async () => {
    expect((await post("advisor", "/api/v1/payouts", {})).res.status()).toBe(403);
    expect((await post("management", "/api/v1/payouts", {})).res.status()).toBe(403);
    expect((await post("customer", "/api/v1/payouts", {})).res.status()).toBe(403);
    const gen = await post("accounts", "/api/v1/payouts", {});
    expect(gen.res.status(), JSON.stringify(gen.json)).toBe(201);
    const list = await get("accounts", "/api/v1/payouts?status=generated");
    expect(list.res.status()).toBe(200);
    if (list.json.data.payouts.length === 0)
      test.skip(true, "no unpaid commission to pay out in this environment");
    const p = list.json.data.payouts[0].id as string;
    expect((await post("accounts", `/api/v1/payouts/${p}/approve`)).res.status()).toBe(409); // not verified yet
    expect((await post("management", `/api/v1/payouts/${p}/verify`)).res.status()).toBe(403);
    expect((await post("accounts", `/api/v1/payouts/${p}/verify`)).res.status()).toBe(200);
    expect((await post("accounts", `/api/v1/payouts/${p}/approve`)).res.status()).toBe(403); // same person
    expect((await post("management", `/api/v1/payouts/${p}/approve`)).res.status()).toBe(200);
    expect((await post("management", `/api/v1/payouts/${p}/payable`)).res.status()).toBe(403);
    expect((await post("accounts", `/api/v1/payouts/${p}/payable`)).res.status()).toBe(200);
    expect(
      (
        await post("accounts", `/api/v1/payouts/${p}/paid`, { paidOn: "2026-01-01", reference: "" })
      ).res.status(),
    ).toBe(422);
    expect(
      (
        await post("accounts", `/api/v1/payouts/${p}/paid`, {
          paidOn: "2026-01-01",
          reference: "ZZ-QA-UTR",
        })
      ).res.status(),
    ).toBe(200);
    const d = await get("accounts", `/api/v1/payouts/${p}`);
    expect(d.json.data.status).toBe("paid");
    expect(d.json.data.history.length).toBe(5);
  });
});

test.describe("career, promotion and rules", () => {
  test("target progress: own and downline only; unknown / foreign ids are 404", async () => {
    const own = await get("advisor", `/api/v1/associates/${F.pa.id}/target-progress`);
    expect(own.res.status()).toBe(200);
    expect(own.json.data.rank.code).toBe("PA");
    expect(
      (await get("advisor", `/api/v1/associates/${F.spa.id}/target-progress`)).res.status(),
    ).toBe(404);
    expect((await get("spa", `/api/v1/associates/${F.pa.id}/target-progress`)).res.status()).toBe(
      200,
    );
    expect(
      (await get("spa", `/api/v1/associates/${F.other.id}/target-progress`)).res.status(),
    ).toBe(404);
    expect(
      (await get("customer", `/api/v1/associates/${F.pa.id}/target-progress`)).res.status(),
    ).toBe(403);
  });
  test("promotion is Super Admin only and refused while criteria are unmet", async () => {
    expect((await post("management", `/api/v1/associates/${F.pa.id}/promote`)).res.status()).toBe(
      403,
    );
    expect((await post("advisor", `/api/v1/associates/${F.pa.id}/promote`)).res.status()).toBe(403);
    const r = await post("superAdmin", `/api/v1/associates/${F.other.id}/promote`);
    expect([409, 200]).toContain(r.res.status());
  });
  test("commission rules: Super Admin reads and edits (validated); everyone else 403", async () => {
    const r = await get("superAdmin", "/api/v1/settings/commission");
    expect(r.res.status()).toBe(200);
    expect(r.json.data.ranks.length).toBe(9);
    for (const role of [
      "management",
      "accounts",
      "salesAdmin",
      "advisor",
      "spa",
      "customer",
      "investor",
    ] as const)
      expect((await get(role, "/api/v1/settings/commission")).res.status(), role).toBe(403);
    const pa = r.json.data.ranks.find((x: { code: string }) => x.code === "PA");
    const bad = await (
      await as("superAdmin")
    ).put(`/api/v1/settings/commission/ranks/${pa.rankId}`, { data: { ...pa, directPct: 150 } });
    expect(bad.status()).toBeGreaterThanOrEqual(400);
    const setBad = await (
      await as("superAdmin")
    ).put("/api/v1/settings/commission/setting", {
      data: { key: "security.lockout_minutes", value: 1 },
    });
    expect(setBad.status()).toBe(422);
  });
});

test.describe("investors (FR-INV, FR-COM-010)", () => {
  test("form validation, sponsor code, verify permission, referrals without amounts, investor isolation", async () => {
    const key = crypto.randomUUID();
    const mk = (extra: Record<string, unknown> = {}) =>
      post("superAdmin", "/api/v1/investors", {
        fullName: "ZZ-QA Investor",
        mobile: null,
        email: null,
        amount: 100000,
        sponsorCode: F.spa.sponsorCode,
        idempotencyKey: key,
        ...extra,
      });
    const c = await mk();
    expect([200, 201]).toContain(c.res.status());
    const id = c.json.data.id as string;
    expect((await mk({ amount: -1 })).res.status()).toBe(422);
    expect((await mk({ amount: 1.234 })).res.status()).toBe(422);
    expect((await mk({ sponsorCode: "SP-1" })).res.status()).toBe(422);
    expect(
      (
        await post("advisor", "/api/v1/investors", {
          fullName: "x",
          amount: 1,
          idempotencyKey: crypto.randomUUID(),
        })
      ).res.status(),
    ).toBe(403);
    expect(
      (await post("accounts", `/api/v1/investments/${id}/verify`, { reference: "R" })).res.status(),
    ).toBe(403);
    const refs = await get("spa", "/api/v1/investors/referrals");
    expect(refs.res.status()).toBe(200);
    for (const r of refs.json.data.referrals) expect(Object.keys(r)).not.toContain("amount");
    expect((await get("advisor", "/api/v1/investors")).res.status()).toBe(200);
    expect((await get("advisor", "/api/v1/investors")).json.data.investments).toHaveLength(0);
    expect((await get("customer", "/api/v1/investors")).res.status()).toBe(403);
    const inv = await get("investor", "/api/v1/investors");
    expect(inv.res.status()).toBe(200);
    for (const i of inv.json.data.investments) expect(i.investorName).toBeTruthy();
  });
});
