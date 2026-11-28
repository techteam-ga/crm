import { cookies } from "next/headers";
import { ACTIVITY_COOKIE } from "@/lib/constants";
import { createRequestAuthDeps } from "@/server/auth/deps";
import { logout } from "@/server/auth/session-end";
import { createSupabaseUserClient } from "@/server/db/user-client";
import { json, publicRoute } from "@/server/http/handler";

/** Always succeeds from the caller's point of view; audits auth.logout when a valid session existed. */
export const POST = publicRoute({}, async ({ meta }) => {
  const client = await createSupabaseUserClient();
  const { data } = await client.auth.getUser();
  await logout(await createRequestAuthDeps(), data.user?.id ?? null, meta);
  (await cookies()).delete(ACTIVITY_COOKIE);
  return json({ ok: true });
});
