import { cookies } from "next/headers";
import { ACTIVITY_COOKIE, LANDING_PATH } from "@/lib/constants";
import { changePasswordSchema } from "@/lib/schemas";
import { activityCookieOptions, signActivity } from "@/server/auth/activity";
import { createRequestAuthDeps } from "@/server/auth/deps";
import { changeOwnPassword } from "@/server/auth/password-service";
import { getServerEnv } from "@/server/env";
import { protectedRoute } from "@/server/http/handler";

export const POST = protectedRoute(
  { allowPasswordChange: true, body: changePasswordSchema },
  async ({ session, body, meta }) => {
    await changeOwnPassword(
      await createRequestAuthDeps(),
      { authUserId: session.authUserId, userId: session.userId },
      { currentPassword: body.currentPassword, newPassword: body.newPassword },
      meta,
    );
    (await cookies()).set(
      ACTIVITY_COOKIE,
      signActivity(getServerEnv().SESSION_SECRET, session.authUserId, Date.now()),
      activityCookieOptions(),
    );
    return { redirectTo: LANDING_PATH };
  },
);
