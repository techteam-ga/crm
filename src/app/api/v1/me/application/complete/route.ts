import { onboardingCompleteSchema } from "@/lib/schemas";
import { protectedRoute } from "@/server/http/handler";
import { completeOnboarding } from "@/server/services/associate-onboarding";

/**
 * Complete Profile → activation. Session-only (the applicant holds no module permission); the database function re-checks that the application
 * belongs to this login, is approved and not yet active, that every required document is uploaded, and then switches the login to Property Advisor.
 */
export const POST = protectedRoute({ body: onboardingCompleteSchema }, async ({ session, body }) =>
  completeOnboarding(session.authUserId, body),
);
