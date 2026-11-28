/**
 * Creates the FIRST Super Admin for a LOCAL / DEV database. Reads everything from environment
 * variables — no credential is ever stored in the repo. Idempotent: does nothing if the User ID exists.
 *
 *   npm run db:bootstrap-admin          (loads .env.local)
 *
 * Required env:  NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 *                BOOTSTRAP_SUPER_ADMIN_USER_ID, BOOTSTRAP_SUPER_ADMIN_PASSWORD
 * Optional env:  BOOTSTRAP_SUPER_ADMIN_NAME (default "Super Admin"),
 *                ALLOW_REMOTE_BOOTSTRAP=1 (required to target a non-local Supabase URL)
 *
 * What it does (mirrors the Week-1 auth design, IMPLEMENTATION_PLAN §2.1):
 *   1. creates a Supabase Auth user with an unguessable internal email "<uuid>@users.signature.invalid"
 *   2. inserts the public.users profile: role = the protected system role, must_change_password = true
 * The Super Admin is therefore forced to choose a new password at first login (FR-AUT-003, Milestone 3).
 */
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

function need(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing required environment variable: ${name}`);
    process.exit(1);
  }
  return v;
}

const url = need("NEXT_PUBLIC_SUPABASE_URL");
const serviceKey = need("SUPABASE_SERVICE_ROLE_KEY");
const userId = need("BOOTSTRAP_SUPER_ADMIN_USER_ID").toLowerCase();
const password = need("BOOTSTRAP_SUPER_ADMIN_PASSWORD");
const fullName = process.env.BOOTSTRAP_SUPER_ADMIN_NAME || "Super Admin";

const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(url);
if (!isLocal && process.env.ALLOW_REMOTE_BOOTSTRAP !== "1") {
  console.error(
    `Refusing to touch a non-local Supabase project (${new URL(url).host}). Set ALLOW_REMOTE_BOOTSTRAP=1 to override.`,
  );
  process.exit(1);
}
if (!/^[a-z0-9._-]{4,32}$/.test(userId)) {
  console.error("BOOTSTRAP_SUPER_ADMIN_USER_ID must be 4-32 chars of a-z 0-9 . _ -");
  process.exit(1);
}
if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
  console.error(
    "BOOTSTRAP_SUPER_ADMIN_PASSWORD must be at least 8 characters with letters and numbers.",
  );
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const existing = await admin.from("users").select("id").eq("user_id", userId).maybeSingle();
if (existing.error) throw existing.error;
if (existing.data) {
  console.log(`User "${userId}" already exists — nothing to do.`);
  process.exit(0);
}

const role = await admin.from("roles").select("id").eq("is_system", true).single();
if (role.error) {
  console.error(
    "Could not find the system role. Did you apply the migrations and supabase/seed.sql?",
    role.error.message,
  );
  process.exit(1);
}

const authUser = await admin.auth.admin.createUser({
  email: `${randomUUID()}@users.signature.invalid`,
  password,
  email_confirm: true,
});
if (authUser.error || !authUser.data.user)
  throw authUser.error ?? new Error("Auth user was not created");

const profile = await admin.from("users").insert({
  id: authUser.data.user.id,
  user_id: userId,
  full_name: fullName,
  role_id: role.data.id,
  must_change_password: true,
});
if (profile.error) {
  await admin.auth.admin.deleteUser(authUser.data.user.id); // roll back the orphaned auth user
  throw profile.error;
}

await admin.from("audit_logs").insert({
  actor_login: "bootstrap-script",
  action: "user.created",
  entity_type: "users",
  entity_id: authUser.data.user.id,
  after: { user_id: userId, role: "system", via: "scripts/bootstrap-super-admin.mts" },
});

console.log(`Created Super Admin "${userId}". They must change the password at first login.`);
