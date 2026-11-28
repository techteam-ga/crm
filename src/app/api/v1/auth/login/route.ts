import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ACTIVITY_COOKIE, GENERIC_LOGIN_ERROR } from "@/lib/constants";
import { loginSchema } from "@/lib/schemas";
import { activityCookieOptions, signActivity } from "@/server/auth/activity";
import { createRequestAuthDeps } from "@/server/auth/deps";
import { login } from "@/server/auth/login-service";
import { getServerEnv } from "@/server/env";
import { json, publicRoute } from "@/server/http/handler";
import { getLoginRateLimiter } from "@/server/security/rate-limit";

export const POST = publicRoute({ body: loginSchema }, async ({ body, meta }) => {
  // Development-grade, per-process throttle keyed by client address ONLY (never by User ID, so it reveals nothing about
  // accounts). Not distributed — production rate limiting is infrastructure item W1-14.
  const gate = await getLoginRateLimiter().hit(meta.ip ?? "unknown");
  if (!gate.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: "Too many attempts. Please wait a moment and try again.",
        },
      },
      {
        status: 429,
        headers: { "Cache-Control": "no-store", "Retry-After": String(gate.retryAfterSeconds) },
      },
    );
  }
  const result = await login(await createRequestAuthDeps(), body, meta);
  if (!result.ok) {
    // One generic response for every failure (unknown ID, bad password, locked, inactive, inactive role).
    return NextResponse.json(
      { error: { code: "INVALID_CREDENTIALS", message: GENERIC_LOGIN_ERROR } },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  (await cookies()).set(
    ACTIVITY_COOKIE,
    signActivity(getServerEnv().SESSION_SECRET, result.authUserId, Date.now()),
    activityCookieOptions(),
  );
  return json({ redirectTo: result.redirectTo, mustChangePassword: result.mustChangePassword });
});
