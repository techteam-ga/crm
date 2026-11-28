import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ACTIVITY_COOKIE, LOGIN_PATH } from "@/lib/constants";
import { getPublicEnv } from "@/lib/env";
import {
  activityCookieOptions,
  decideActivity,
  signActivity,
  verifyActivity,
} from "@/server/auth/activity";  
import { hardenCookieOptions } from "@/server/auth/cookies";
import { clientMeta } from "@/server/auth/request-meta";
import { expireSession } from "@/server/auth/session-end";
import {
  createSupabaseAdmin,
  createSupabaseAuthRepo,
  createSupabaseGateway,
  getSecuritySettings,
} from "@/server/auth/supabase-adapters";
import { getServerEnv } from "@/server/env";

/**
 * Next.js 16 `proxy` (formerly middleware): runs on every non-static request BEFORE rendering.
 *  1. refreshes the Supabase session cookies;
 *  2. enforces the inactivity timeout (FR-AUT-005) and audits `auth.session_expired`;
 *  3. slides the signed activity cookie;
 *  4. rejects unauthenticated requests (pages -> /login, API -> 401).
 * It is NOT the only security boundary: every page and /api/v1 handler re-validates the session, the active
 * user/role and the required permission on the server (server/auth/session.ts, server/http/handler.ts).
 */
// The gateway webhook is machine-to-machine: it carries no session and is accepted ONLY with a valid gateway signature over the raw body.
// Associate Join (FR-ASC-005): the public Join page, the Join submit and the Sponsor Code check carry no session; both API routes are throttled and strict.
const PUBLIC_PATHS = [
  /^\/login$/,
  /^\/join$/,
  /^\/api\/v1\/auth\/(login|logout)$/,
  /^\/api\/v1\/pg\/webhook$/,
  /^\/api\/v1\/associates\/join$/,
  /^\/api\/v1\/sponsor\/[A-Za-z0-9-]{1,32}$/,
];
// Visual-QA pages, 404 in production (see their page files).
const DEV_ONLY = /^\/(design-system|dev-preview)(\/|$)/;

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isApi = pathname.startsWith("/api/");
  if (PUBLIC_PATHS.some((r) => r.test(pathname))) return NextResponse.next();
  if (process.env.NODE_ENV !== "production" && DEV_ONLY.test(pathname)) return NextResponse.next();

  const deny = (status: 401 | 503, code: string, reason?: string) =>
    isApi
      ? NextResponse.json(
          { error: { code, message: status === 503 ? "Service unavailable." : "Please sign in." } },
          { status, headers: { "Cache-Control": "no-store" } },
        )
      : status === 503
        ? new NextResponse("Service unavailable", { status: 503 })
        : NextResponse.redirect(
            new URL(`${LOGIN_PATH}${reason ? `?reason=${reason}` : ""}`, request.url),
          );

  try {
    const env = getPublicEnv();
    const secret = getServerEnv().SESSION_SECRET;
    let response = NextResponse.next({ request });
    const supabase = createServerClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      {
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll: (items) => {
            items.forEach(({ name, value }) => request.cookies.set(name, value));
            response = NextResponse.next({ request });
            items.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, hardenCookieOptions(options)),
            );
          },
        },
      },
    );

    const { data } = await supabase.auth.getUser();
    if (!data.user) return deny(401, "UNAUTHENTICATED");

    const now = Date.now();
    const { sessionTimeoutMinutes } = await getSecuritySettings();
    const act = verifyActivity(secret, request.cookies.get(ACTIVITY_COOKIE)?.value);

    const decision = decideActivity({
      act,
      authUserId: data.user.id,
      timeoutMinutes: sessionTimeoutMinutes,
      now,
    });
    if (decision === "expired") {
      await expireSession(
        {
          gateway: createSupabaseGateway(supabase),
          admin: createSupabaseAdmin(),
          repo: createSupabaseAuthRepo(),
        },
        data.user.id,
        clientMeta(request.headers),
      );
      const out = isApi
        ? NextResponse.json(
            { error: { code: "SESSION_EXPIRED", message: "Your session has expired." } },
            { status: 401, headers: { "Cache-Control": "no-store" } },
          )
        : NextResponse.redirect(new URL(`${LOGIN_PATH}?reason=timeout`, request.url));
      response.cookies.getAll().forEach((c) => out.cookies.set(c));
      out.cookies.delete(ACTIVITY_COOKIE);
      return out;
    }

    if (decision === "refresh") {
      response.cookies.set(
        ACTIVITY_COOKIE,
        signActivity(secret, data.user.id, now),
        activityCookieOptions(),
      );
    }
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (err) {
    console.error("PROXY_ERROR:", err instanceof Error ? err.message : "unknown");
    return deny(503, "UNAVAILABLE"); // fail closed
  }
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|css|js|map|txt)$).*)",
  ],
};
