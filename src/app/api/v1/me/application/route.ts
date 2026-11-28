import { protectedRoute } from "@/server/http/handler";
import { AppError } from "@/server/http/errors";
import { getMyApplication } from "@/server/services/associate-onboarding";

/** The signed-in applicant's own application (status, documents, what is still needed). Keyed by the session only. */
export const GET = protectedRoute({}, async ({ session }) => {
  const application = await getMyApplication(session.authUserId);
  if (!application) throw new AppError(404, "NOT_FOUND", "No application is linked to this login.");
  return { application };
});
