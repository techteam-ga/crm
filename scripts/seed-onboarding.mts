/**
 * Idempotent DEMO data for associate self-registration (migration 20270509100000_associate_onboarding). Runs AFTER the comprehensive seed
 * (scripts/seed-comprehensive.mts + supabase/seeds/*.sql), which creates the sponsor login `seed.advisor.spa` (ZZ-SALES Sunita SPA, holds a Sponsor
 * Code) and her upline `seed.advisor.lead`.
 *
 * Everything goes through the REAL write paths, exactly like the app:
 *   Auth Admin API (applicant login) → rpc_join_associate_v2 (service role) → rpc_decide_join signed in AS THE SPONSOR → onboarding documents in the
 *   private kyc-documents bucket + rpc_save_onboarding_document → rpc_complete_onboarding.
 *
 * Result (all logins use SEED_USER_PASSWORD):
 *   demo.join.waiting    pending — sees "Waiting for approval"
 *   demo.join.waiting2   pending — a second request for the sponsor to approve / reject in the UI
 *   demo.join.approved   approved — sees the Complete Profile form
 *   demo.join.rejected   rejected — sees the reason
 *   demo.join.active     approved + profile completed — a normal Property Advisor
 *
 * Run:  ALLOW_REMOTE_SEED=1 node --env-file=.env.local scripts/seed-onboarding.mts
 */
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "host.docker.internal"]);
const fail = (m: string): never => {
  console.error(`seed-onboarding: ${m}`);
  process.exit(1);
};

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? fail("NEXT_PUBLIC_SUPABASE_URL is not set");
const anon =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? fail("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set");
const service =
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? fail("SUPABASE_SERVICE_ROLE_KEY is not set");
const password = process.env.SEED_USER_PASSWORD ?? fail("SEED_USER_PASSWORD is not set");
if (!LOCAL_HOSTS.has(new URL(url).hostname) && process.env.ALLOW_REMOTE_SEED !== "1")
  fail(`refusing to seed non-local host '${new URL(url).hostname}' without ALLOW_REMOTE_SEED=1`);

const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const admin = createClient(url, service, opts);
const emailOf = (loginId: string) => `${loginId}@users.signature.invalid`;

async function must<T>(
  p: PromiseLike<{ data: T; error: { message: string } | null }>,
  what: string,
): Promise<T> {
  const { data, error } = await p;
  if (error) fail(`${what}: ${error.message}`);
  return data;
}

/** A client signed in as a seed login (the app's JWT path: RLS + the database's permission checks apply). */
async function signedIn(loginId: string) {
  const c = createClient(url, anon, opts);
  const { error } = await c.auth.signInWithPassword({ email: emailOf(loginId), password });
  if (error) fail(`sign-in as ${loginId}: ${error.message}`);
  return c;
}

type App = { id: string; onboarding_status: string; applicant_user_id: string };
async function applicationOf(loginId: string): Promise<App | null> {
  const u = await must(
    admin.from("users").select("id").eq("user_id", loginId).maybeSingle(),
    `find ${loginId}`,
  );
  if (!u) return null;
  return must(
    admin
      .from("associates")
      .select("id, onboarding_status, applicant_user_id")
      .eq("applicant_user_id", u.id)
      .maybeSingle(),
    `application of ${loginId}`,
  ) as Promise<App | null>;
}

async function join(
  sponsorCode: string,
  loginId: string,
  fullName: string,
  mobile: string,
  email: string | null,
): Promise<App> {
  const existing = await applicationOf(loginId);
  if (existing) return existing;
  const { data: au, error } = await admin.auth.admin.createUser({
    email: emailOf(loginId),
    password,
    email_confirm: true,
  });
  if (error || !au.user) fail(`auth user ${loginId}: ${error?.message}`);
  const { error: jErr } = await admin.rpc("rpc_join_associate_v2", {
    p_sponsor_code: sponsorCode,
    p_full_name: fullName,
    p_mobile: mobile,
    p_email: email as unknown as string,
    p_date_of_birth: "1993-06-15",
    p_city: "Dhanbad",
    p_state: "Jharkhand",
    p_login_id: loginId,
    p_auth_id: au.user!.id,
  });
  if (jErr) {
    await admin.auth.admin.deleteUser(au.user!.id).catch(() => undefined);
    fail(`join ${loginId}: ${jErr.message}`);
  }
  console.log(`  joined      ${loginId}`);
  return (await applicationOf(loginId))!;
}

// minimal valid one-page PDF (the server-side upload path sniffs %PDF-)
const PDF = new TextEncoder().encode(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

async function main() {
  console.log(`seed-onboarding → ${new URL(url).hostname}`);
  const spaUser = await must(
    admin.from("users").select("id").eq("user_id", "seed.advisor.spa").maybeSingle(),
    "find seed.advisor.spa",
  );
  if (!spaUser) fail("seed.advisor.spa not found — run the comprehensive seed first");
  const sponsor = await must(
    admin.from("associates").select("id, sponsor_code").eq("user_id", spaUser!.id).maybeSingle(),
    "sponsor associate",
  );
  if (!sponsor?.sponsor_code) fail("seed.advisor.spa has no Sponsor Code");
  const code = String(sponsor!.sponsor_code);
  console.log(`  sponsor     seed.advisor.spa  code ${code}`);

  const waiting = await join(
    code,
    "demo.join.waiting",
    "ZZ-DEMO Priya Waiting",
    "9877000001",
    "priya.demo@example.invalid",
  );
  const waiting2 = await join(
    code,
    "demo.join.waiting2",
    "ZZ-DEMO Ritu Waiting",
    "9877000002",
    null,
  );
  const approved = await join(
    code,
    "demo.join.approved",
    "ZZ-DEMO Karan Approved",
    "9877000003",
    null,
  );
  const rejected = await join(
    code,
    "demo.join.rejected",
    "ZZ-DEMO Neha Rejected",
    "9877000004",
    null,
  );
  const active = await join(
    code,
    "demo.join.active",
    "ZZ-DEMO Arjun Active",
    "9877000005",
    "arjun.demo@example.invalid",
  );
  void waiting;
  void waiting2;

  // decisions are made by the SPONSOR through the app's JWT path
  const spa = await signedIn("seed.advisor.spa");
  for (const [a, approve, label] of [
    [approved, true, "demo.join.approved"],
    [rejected, false, "demo.join.rejected"],
    [active, true, "demo.join.active"],
  ] as const) {
    if (a.onboarding_status !== "awaiting_approval") continue;
    await must(
      spa.rpc("rpc_decide_join", {
        p_id: a.id,
        p_approve: approve,
        p_reason: (approve
          ? null
          : "Mobile number could not be verified (demo).") as unknown as string,
      }),
      `decide ${label}`,
    );
    console.log(`  ${approve ? "approved" : "rejected"}    ${label} (by the sponsor)`);
  }

  // demo.join.active: documents + Complete Profile → activation
  const act = (await applicationOf("demo.join.active"))!;
  if (act.onboarding_status === "profile_pending") {
    const types = await must(
      admin
        .from("master_items")
        .select("id, label")
        .eq("master_type", "associate_document_type")
        .eq("is_active", true),
      "document types",
    );
    for (const t of types ?? []) {
      const key = `associates/${act.id}/${randomUUID()}.pdf`;
      const { error: upErr } = await admin.storage
        .from("kyc-documents")
        .upload(key, PDF, { contentType: "application/pdf" });
      if (upErr) fail(`upload ${t.label}: ${upErr.message}`);
      await must(
        admin.rpc("rpc_save_onboarding_document", {
          p_user: act.applicant_user_id,
          p_document_type_id: t.id,
          p_storage_path: key,
          p_filename: `${t.label.split(" ")[0]!.toLowerCase()}-demo.pdf`,
          p_content_type: "application/pdf",
          p_size: PDF.byteLength,
          p_sha256: "0".repeat(64),
        }),
        `save document ${t.label}`,
      );
    }
    await must(
      admin.rpc("rpc_complete_onboarding", {
        p_user: act.applicant_user_id,
        p: {
          addressLine: "Plot 7, Bank More",
          city: "Dhanbad",
          state: "Jharkhand",
          pincode: "826001",
          pan: "ABCDE1234F",
          aadhaar: "234123412346",
          profession: "Salaried",
          bankAccountHolder: "ZZ-DEMO Arjun Active",
          bankAccountNumber: "123456789012",
          bankIfsc: "HDFC0001234",
          bankName: "HDFC Bank",
          nomineeName: "ZZ-DEMO Meera (Nominee)",
          nomineeRelationship: "Spouse",
          nomineePhone: "9876543210",
        } as never,
      }),
      "complete demo.join.active",
    );
    console.log("  activated   demo.join.active (Property Advisor)");
  }

  const rows = await must(
    admin
      .from("associates")
      .select("full_name, approval_status, onboarding_status, associate_code")
      .like("full_name", "ZZ-DEMO%")
      .order("full_name"),
    "summary",
  );
  console.table(rows);
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
