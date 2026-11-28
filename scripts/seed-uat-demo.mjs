/**
 * Repeatable demo/UAT data for the `uat.*` test logins (run: node scripts/seed-uat-demo.mjs).
 *
 * Runs AFTER the comprehensive seed (it reuses that data) and the `uat.*` users exist. It does NOT invent business rules: every value is
 * demo data tagged "ZZ-DEMO" and uses only existing tables / columns. It
 *   1. links each portal / advisor login to a record that already has activity (customer with bookings, investor with an investment,
 *      a Property Advisor and a Senior Property Advisor associate with commissions / sales),
 *   2. gives every uat user a set of notifications (read, unread and archived) built from the real notification kinds,
 *   3. fills the empty onboarding tables (profile, nominee, joining fee) and one payment-gateway reconciliation note.
 * Safe to run again: it updates or skips what is already there. Reads credentials from .env (server-side keys only; never printed).
 */
import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";

const env = Object.fromEntries(
  fs
    .readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")];
    }),
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const log = (...a) => console.log(...a);
const ok = (label, error, extra = "") => log(error ? `  ✗ ${label}: ${error.message}` : `  ✓ ${label}${extra ? " — " + extra : ""}`);

const users = Object.fromEntries(
  (await db.from("users").select("id,user_id").like("user_id", "uat.%")).data.map((u) => [u.user_id, u.id]),
);
if (!users["uat.superadmin"]) throw new Error("uat.* users not found in this database");

// ── 1. links ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
log("1. Linking logins to records that already have activity");
{
  const bookings = (await db.from("bookings").select("customer_id,associate_id").limit(2000)).data ?? [];
  const perCust = {};
  const sold = {};
  for (const b of bookings) {
    perCust[b.customer_id] = (perCust[b.customer_id] || 0) + 1;
    if (b.associate_id) sold[b.associate_id] = (sold[b.associate_id] || 0) + 1;
  }
  // Customer
  const cur = await db.from("customers").select("id,name").eq("user_id", users["uat.customer"]).maybeSingle();
  if (cur.data && perCust[cur.data.id]) log(`  ✓ customer already linked: ${cur.data.name} (${perCust[cur.data.id]} bookings)`);
  else {
    const free = ((await db.from("customers").select("id,name,user_id").is("user_id", null).limit(500)).data ?? [])
      .filter((c) => perCust[c.id])
      .sort((a, b) => perCust[b.id] - perCust[a.id])[0];
    if (free) {
      await db.from("customers").update({ user_id: null }).eq("user_id", users["uat.customer"]);
      const r = await db.from("customers").update({ user_id: users["uat.customer"] }).eq("id", free.id);
      ok("uat.customer →", r.error, `${free.name} (${perCust[free.id]} bookings)`);
    }
  }
  // Investor (keep the existing link; it has an investment)
  const inv = await db.from("investors").select("id,full_name").eq("user_id", users["uat.investor"]).maybeSingle();
  log(`  ✓ uat.investor → ${inv.data?.full_name ?? "(none)"}`);
  // Advisors: the free PA / SPA associate with the most commissions + sales
  const comm = {};
  for (const c of (await db.from("commissions").select("associate_id").limit(5000)).data ?? [])
    comm[c.associate_id] = (comm[c.associate_id] || 0) + 1;
  const free = (
    await db
      .from("associates")
      .select("id,full_name,user_id,rank:ranks(code)")
      .is("user_id", null)
      .eq("status", "active")
      .limit(500)
  ).data ?? [];
  for (const [login, code] of [
    ["uat.pa", "PA"],
    ["uat.spa", "SPA"],
  ]) {
    const mine = await db.from("associates").select("id,full_name").eq("user_id", users[login]).maybeSingle();
    if (mine.data) {
      log(`  ✓ ${login} already linked: ${mine.data.full_name}`);
      continue;
    }
    const pick = free
      .filter((a) => a.rank?.code === code)
      .sort((a, b) => (comm[b.id] || 0) + (sold[b.id] || 0) - ((comm[a.id] || 0) + (sold[a.id] || 0)))[0];
    if (!pick) {
      log(`  ✗ ${login}: no free ${code} associate`);
      continue;
    }
    const r = await db.from("associates").update({ user_id: users[login] }).eq("id", pick.id);
    ok(`${login} →`, r.error, `${pick.full_name} (${code}; ${comm[pick.id] || 0} commissions, ${sold[pick.id] || 0} sales)`);
    free.splice(free.indexOf(pick), 1);
  }
}

// ── 2. notifications ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
log("2. Notifications for every uat user");
{
  const all = (await db.from("notifications").select("kind,title,body,entity_type,entity_id,link").limit(500)).data ?? [];
  const byKind = new Map();
  for (const n of all) if (!byKind.has(n.kind)) byKind.set(n.kind, n);
  const templates = [...byKind.values()].slice(0, 6);
  log(`  using kinds: ${templates.map((t) => t.kind).join(", ")}`);
  const rows = [];
  for (const [login, uid] of Object.entries(users)) {
    templates.forEach((t, i) => {
      rows.push({
        user_id: uid,
        kind: t.kind,
        title: `${t.title}`,
        body: `[ZZ-DEMO] ${t.body ?? ""}`.trim(),
        entity_type: t.entity_type,
        entity_id: t.entity_id,
        link: t.link,
        dedupe_key: `zz-demo:${login}:${t.kind}`,
        read_at: i % 3 === 1 ? new Date(Date.now() - 36e5 * (i + 1)).toISOString() : null,
        archived_at: i === 5 ? new Date().toISOString() : null,
        created_at: new Date(Date.now() - 36e5 * 5 * (i + 1)).toISOString(),
      });
    });
  }
  const have = new Set(
    ((await db.from("notifications").select("dedupe_key").like("dedupe_key", "zz-demo:%")).data ?? []).map((n) => n.dedupe_key),
  );
  const fresh = rows.filter((r) => !have.has(r.dedupe_key));
  const r = fresh.length ? await db.from("notifications").insert(fresh) : { error: null };
  ok(`${fresh.length} new notifications (${rows.length - fresh.length} already present, ${Object.keys(users).length} users)`, r.error);
}

// ── 3. empty onboarding / reconciliation tables ───────────────────────────────────────────────────────────────────────────────────
log("3. Filling empty tables");
{
  const linked = (await db.from("associates").select("id,full_name").in("user_id", [users["uat.pa"], users["uat.spa"]])).data ?? [];
  const extra = (await db.from("associates").select("id,full_name").eq("status", "active").limit(8)).data ?? [];
  const targets = [...new Map([...linked, ...extra].map((a) => [a.id, a])).values()];
  const cities = [
    ["Pune", "Maharashtra", "411001"],
    ["Mumbai", "Maharashtra", "400001"],
    ["Bengaluru", "Karnataka", "560001"],
    ["Hyderabad", "Telangana", "500001"],
    ["Jaipur", "Rajasthan", "302001"],
  ];
  const profiles = [];
  const nominees = [];
  const fees = [];
  targets.forEach((a, i) => {
    const [city, state, pincode] = cities[i % cities.length];
    profiles.push({
      associate_id: a.id,
      date_of_birth: `199${i % 10}-0${(i % 9) + 1}-1${i % 9}`,
      address_line: `${10 + i}, Demo Residency, ${city}`,
      city,
      state,
      pincode,
      bank_account_holder: a.full_name.slice(0, 100),
      bank_account_number: String(120000000000 + i * 1111),
      bank_ifsc: "HDFC0001234",
      bank_name: "HDFC Bank",
    });
    nominees.push({ associate_id: a.id, name: `ZZ-DEMO Nominee ${i + 1}`, relationship: ["Spouse", "Parent", "Sibling"][i % 3], phone: `98000000${String(10 + i).padStart(2, "0")}` });
    fees.push({
      associate_id: a.id,
      amount: 5000 + i * 500,
      mode: ["UPI", "Bank transfer", "Cheque"][i % 3],
      reference: `ZZ-DEMO-JF-${String(i + 1).padStart(4, "0")}`,
      paid_on: `2026-11-${String(1 + (i % 20)).padStart(2, "0")}`,
      status: i % 2 === 0 ? "verified" : "recorded",
      verified_by: i % 2 === 0 ? users["uat.superadmin"] : null,
      verified_at: i % 2 === 0 ? new Date().toISOString() : null,
    });
  });
  ok(`associate_profiles ×${profiles.length}`, (await db.from("associate_profiles").upsert(profiles, { onConflict: "associate_id" })).error);
  ok(`associate_nominees ×${nominees.length}`, (await db.from("associate_nominees").upsert(nominees, { onConflict: "associate_id" })).error);
  ok(`associate_joining_fees ×${fees.length}`, (await db.from("associate_joining_fees").upsert(fees, { onConflict: "associate_id" })).error);

  const tx = (await db.from("pg_transactions").select("id,status").limit(3)).data ?? [];
  const rec = tx.map((t, i) => ({
    pg_transaction_id: t.id,
    note: `ZZ-DEMO reconciled against the gateway statement (${i + 1})`,
    status_at_time: t.status,
    reconciled_by: users["uat.accounts"],
  }));
  if (rec.length) ok(`pg_reconciliations ×${rec.length}`, (await db.from("pg_reconciliations").upsert(rec, { onConflict: "pg_transaction_id", ignoreDuplicates: true })).error);
}
log("Done.");
