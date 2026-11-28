import "server-only";
import { randomUUID } from "node:crypto";
import { validateNewPassword } from "@/server/auth/password-policy";
import { createSupabaseAdmin, getSecuritySettings } from "@/server/auth/supabase-adapters";
import { createSupabaseAdminClient } from "@/server/db/admin-client";
import { AppError, mapDbError } from "@/server/http/errors";

/**
 * PUBLIC associate operations (Sponsor Code check, Join Form). Server-only, service role, called by the two public routes AFTER same-origin, strict validation
 * and the shared rate limit. Kept apart from associates.ts so that file never touches the service-role client.
 */
/** Public: is this Sponsor Code valid? (valid / invalid only; the sponsor is never named.) Server-only (service role). */
export async function checkSponsorCode(code: string): Promise<boolean> {
  const { data, error } = await createSupabaseAdminClient().rpc("rpc_check_sponsor_code", {
    p_code: code,
  });
  if (error) throw error;
  return data === true;
}

export type JoinInput = {
  sponsorCode: string;
  fullName: string;
  mobile: string;
  email: string | null;
  dateOfBirth: string | null;
  city: string | null;
  state: string | null;
  loginId: string;
  password: string;
};

/**
 * Public Join Form with a login (owner decision 2026-11-21, OI-12). Supabase Auth and Postgres cannot share a transaction, so this is the same
 * saga as Add User (server/auth/admin-users-service.ts createUser):
 *   1. check the password policy (Settings minimum length);
 *   2. create the Auth account (random internal email; the User ID is never in it);
 *   3. rpc_join_associate_v2 creates the "Associate Applicant" login + the PENDING request under the sponsor in ONE transaction;
 *   4. if step 3 fails, delete the Auth account again (an orphan Auth account has no profile, so it can never sign in).
 * The applicant can sign in at once but sees only the Application page until approved and activated.
 */
export async function joinAssociate(v: JoinInput) {
  const settings = await getSecuritySettings();
  const problems = validateNewPassword(v.password, { minLength: settings.passwordMinLength });
  if (problems.length)
    throw new AppError(422, "WEAK_PASSWORD", problems[0]!, { password: problems });

  const admin = createSupabaseAdmin();
  const created = await admin.createUser(`${randomUUID()}@users.signature.invalid`, v.password);
  const { data, error } = await createSupabaseAdminClient().rpc("rpc_join_associate_v2", {
    p_sponsor_code: v.sponsorCode,
    p_full_name: v.fullName,
    p_mobile: v.mobile,
    p_email: (v.email ?? null) as unknown as string,
    p_date_of_birth: (v.dateOfBirth ?? null) as unknown as string,
    p_city: (v.city || null) as unknown as string,
    p_state: (v.state || null) as unknown as string,
    p_login_id: v.loginId,
    p_auth_id: created.id,
  });
  if (error) {
    try {
      await admin.deleteUser(created.id);
    } catch {
      console.error(
        `ORPHAN_AUTH_USER: could not remove auth account ${created.id} after a failed join`,
      );
    }
    const mapped = mapDbError(error);
    if (mapped) {
      const msg = mapped.message;
      if (/User ID/i.test(msg))
        throw new AppError(mapped.status, mapped.code, msg, { loginId: [msg] });
      if (/mobile/i.test(msg))
        throw new AppError(mapped.status, mapped.code, msg, { mobile: [msg] });
      if (/Sponsor Code/i.test(msg))
        throw new AppError(mapped.status, mapped.code, msg, { sponsorCode: [msg] });
      throw mapped;
    }
    throw error;
  }
  return data as { id: string; status: "pending"; loginId: string };
}
