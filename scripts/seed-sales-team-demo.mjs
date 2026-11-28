/**
 * Sales Team demo branch (run: SEED_BASE_URL=http://localhost:3000 node scripts/seed-sales-team-demo.mjs).
 *
 * Adds a small, realistic 3-level downline under the existing CBP associate DEV-ASC-000001 so the directory's Sponsor column, the Team Tree,
 * Sponsor Codes and the Sales / Rank pages have hierarchy to show. Everything goes through the REAL /api/v1 routes as the Super Admin
 * (permission checks, validation, database rules and audit rows all apply); nothing is written to the database directly.
 * Idempotent: an associate whose name already exists is reused, never duplicated. Demo data only (no business rule is introduced).
 * Credentials: read from the git-ignored user_credentials.txt (never printed).
 */
import fs from "node:fs";

const BASE = process.env.SEED_BASE_URL ?? "http://localhost:3000";
const ROOT_CODE = "DEV-ASC-000001";
const BRANCH = [
  // name, rank code, sponsor (name or ROOT), mobile, joining date, profession
  ["Rahul Mehta", "TM", "ROOT", "9811000101", "2026-02-02", "Business"],
  ["Sneha Reddy", "SPA", "Rahul Mehta", "9811000102", "2026-03-10", "Salaried"],
  ["Karan Singh", "PA", "Sneha Reddy", "9811000103", "2026-05-18", "Self-employed"],
  ["Pooja Iyer", "PA", "Sneha Reddy", "9811000104", "2026-06-25", "Salaried"],
  ["Imran Khan", "PA", "Rahul Mehta", "9811000105", "2026-07-07", "Business"],
];

function creds() {
  const txt = fs.readFileSync("user_credentials.txt", "utf8");
  const m = /User ID\s*:\s*(uat\.superadmin)\s+Password\s*:\s*(\S+)/.exec(txt);
  if (!m) throw new Error("uat.superadmin not found in user_credentials.txt");
  return { userId: m[1], password: m[2] };
}

const jar = new Map();
async function call(path, init = {}) {
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const res = await fetch(BASE + path, {
    ...init,
    headers: { "content-type": "application/json", origin: BASE, cookie, ...(init.headers ?? {}) },
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(";");
    const i = pair.indexOf("=");
    jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

const login = await call("/api/v1/auth/login", { method: "POST", body: JSON.stringify(creds()) });
if (login.status !== 200) throw new Error(`login failed: ${login.status}`);

const ranks = Object.fromEntries(
  (await call("/api/v1/associates/ranks")).body.data.ranks.map((r) => [r.code, r.id]),
);
const byName = new Map();
for (let page = 1; page < 50; page++) {
  const { body } = await call(`/api/v1/associates?page=${page}`);
  for (const a of body.data.associates) byName.set(a.fullName, a);
  if (byName.size >= body.data.total || !body.data.associates.length) break;
}
const root = [...byName.values()].find((a) => a.associateCode === ROOT_CODE);
if (!root) throw new Error(`${ROOT_CODE} not found`);

for (const [name, rank, sponsor, mobile, joiningDate, profession] of BRANCH) {
  if (byName.has(name)) {
    console.log(`  = ${name} exists (${byName.get(name).associateCode})`);
    continue;
  }
  const sponsorId = sponsor === "ROOT" ? root.id : byName.get(sponsor)?.id;
  const r = await call("/api/v1/associates", {
    method: "POST",
    body: JSON.stringify({
      fullName: name,
      rankId: ranks[rank],
      joiningDate,
      sponsorId,
      mobile,
      profession,
      idempotencyKey: crypto.randomUUID(),
    }),
  });
  if (r.status >= 300) {
    console.log(`  ✗ ${name}: ${r.status} ${JSON.stringify(r.body.error ?? r.body)}`);
    continue;
  }
  byName.set(name, { id: r.body.data.id, associateCode: r.body.data.associateCode });
  console.log(`  ✓ ${name} (${rank}) under ${sponsor === "ROOT" ? root.fullName : sponsor}`);
}
