import { expect } from "@playwright/test";
import { adminApi, as, body, uniq, type RoleKey } from "../admin/helpers";

/**
 * Builds (idempotently, ZZ-QA prefix) the associate fixtures the sales journeys need, through the REAL Super Admin API:
 *   SPA login (uat.spa.60)  ->  PA login (uat.pa.60)      under a ZZ-QA TM sponsor, plus an unrelated ZZ-QA SPA branch.
 * If a UAT login is already linked to an associate, that associate is reused.
 */
export type Fixtures = {
  tm: { id: string; sponsorCode: string };
  spa: { id: string; sponsorCode: string };
  pa: { id: string };
  other: { id: string; sponsorCode: string };
  ranks: Record<string, string>;
};

let cached: Fixtures | null = null;

async function listAll(): Promise<
  { id: string; fullName: string; rank: { code: string } | null; hasLogin: boolean }[]
> {
  const out: { id: string; fullName: string; rank: { code: string } | null; hasLogin: boolean }[] =
    [];
  for (let page = 1; page < 40; page++) {
    const { json } = await adminApi(`/api/v1/associates?page=${page}`);
    out.push(...json.data.associates);
    if (out.length >= json.data.total) break;
  }
  return out;
}

async function create(name: string, rankId: string, sponsorId: string | null, mobile: string) {
  const r = await adminApi("/api/v1/associates", {
    data: {
      fullName: name,
      rankId,
      joiningDate: "2026-01-01",
      sponsorId,
      mobile,
      idempotencyKey: crypto.randomUUID(),
    },
  });
  expect(r.res.status(), `create ${name}: ${JSON.stringify(r.json)}`).toBeLessThan(300);
  return r.json.data as { id: string; sponsorCode: string | null };
}

export async function fixtures(): Promise<Fixtures> {
  if (cached) return cached;
  const ranksRes = await adminApi("/api/v1/associates?page=1");
  void ranksRes;
  // rank ids come from the add form's option list: read them through any associate row's rank is not enough, so use the masters API
  const rk = await adminApi("/api/v1/masters");
  void rk;
  const all = await listAll();
  const existing = (n: string) => all.find((a) => a.fullName === n);

  // ranks: look up through an existing associate of each rank, else fall back to the ranks endpoint of the form
  const ranks: Record<string, string> = {};
  const rres = await (await as("superAdmin")).get("/api/v1/associates/ranks");
  if (rres.status() === 200) for (const r of (await body(rres)).data.ranks) ranks[r.code] = r.id;
  expect(Object.keys(ranks).length, "rank list").toBeGreaterThanOrEqual(9);

  const tag = uniq().slice(-4);
  const mk = async (name: string, rank: string, sponsor: string | null, mob: string) => {
    const hit = existing(name);
    if (hit) {
      const d = await adminApi(`/api/v1/associates/${hit.id}`);
      return { id: hit.id, sponsorCode: (d.json.data.sponsorCode ?? null) as string | null };
    }
    return create(name, ranks[rank], sponsor, mob);
  };
  const n = () =>
    `9${Math.floor(Math.random() * 1e9)
      .toString()
      .padStart(9, "0")}`;
  const tm = await mk("ZZ-QA Sales TM", "TM", null, n());
  const spa = await mk("ZZ-QA Sales SPA", "SPA", tm.id, n());
  const pa = await mk("ZZ-QA Sales PA", "PA", spa.id, n());
  const other = await mk("ZZ-QA Other SPA", "SPA", tm.id, n());
  void tag;

  // link the UAT logins (409 = already linked to someone: fine)
  for (const [assoc, login] of [
    [spa.id, "uat.spa.60"],
    [pa.id, "uat.pa.60"],
  ] as const) {
    const users = await adminApi("/api/v1/users");
    const u = users.json.data.users.find((x: { userId: string }) => x.userId === login);
    if (u)
      await adminApi(`/api/v1/associates/${assoc}/login-user`, {
        method: "PUT",
        data: { userId: u.id },
      });
  }
  cached = {
    tm: { id: tm.id, sponsorCode: tm.sponsorCode! },
    spa: { id: spa.id, sponsorCode: spa.sponsorCode! },
    pa,
    other: { id: other.id, sponsorCode: other.sponsorCode! },
    ranks,
  };
  return cached;
}

export const rolesUnderTest: RoleKey[] = [
  "superAdmin",
  "management",
  "accounts",
  "salesAdmin",
  "advisor",
  "spa",
  "customer",
  "investor",
];
