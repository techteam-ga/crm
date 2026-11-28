import { associateJoinSchema } from "@/lib/schemas";
import { publicRoute } from "@/server/http/handler";
import { enforcePublicLimit } from "@/server/security/public-limits";
import { joinAssociate } from "@/server/services/associates-public";

/**
 * Public Join Form (FR-ASC-005, P24). No session. Same-origin + strict zod + a shared per-address throttle. Creates a PENDING request under the
 * sponsor AND the applicant's own login (owner decision 2026-11-21, OI-12): the login can sign in at once but sees only the Application page
 * until the sponsor / an upline / staff approves and the applicant completes the profile. Nothing enters the tree before approval.
 */
export const POST = publicRoute({ body: associateJoinSchema }, async ({ req, body }) => {
  await enforcePublicLimit(req, "associate_join");
  const r = await joinAssociate({
    sponsorCode: body.sponsorCode,
    fullName: body.fullName,
    mobile: body.mobile,
    email: body.email ?? null,
    dateOfBirth: body.dateOfBirth ?? null,
    city: body.city ?? null,
    state: body.state ?? null,
    loginId: body.loginId,
    password: body.password,
  });
  return { status: "pending", loginId: r.loginId };
});
