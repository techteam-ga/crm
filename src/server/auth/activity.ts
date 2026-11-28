import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Inactivity tracking (FR-AUT-005). A signed, httpOnly cookie records the last authenticated activity time.
 * The server (proxy + handlers) treats a missing / forged / stale cookie as an expired session.
 * Cookie value:  base64url(JSON{u: authUserId, t: epochMs}) + "." + base64url(HMAC-SHA256).
 */
const b64 = (s: string) => Buffer.from(s).toString("base64url");

export function signActivity(secret: string, authUserId: string, nowMs: number): string {
  const payload = b64(JSON.stringify({ u: authUserId, t: nowMs }));
  const mac = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${mac}`;
}

export function verifyActivity(
  secret: string,
  value: string | undefined | null,
): { u: string; t: number } | null {
  if (!value) return null;
  const [payload, mac, extra] = value.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      u?: unknown;
      t?: unknown;
    };
    if (typeof parsed.u !== "string" || typeof parsed.t !== "number" || !Number.isFinite(parsed.t))
      return null;
    return { u: parsed.u, t: parsed.t };
  } catch {
    return null;
  }
}

export function isInactive(lastActivityMs: number, timeoutMinutes: number, nowMs: number): boolean {
  return nowMs - lastActivityMs > timeoutMinutes * 60_000;
}

/** Re-sign at most this often, to avoid a Set-Cookie on every single request. */
export const ACTIVITY_REFRESH_MS = 30_000;

export const activityCookieOptions = () =>
  ({
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  }) as const;

export type ActivityDecision = "ok" | "refresh" | "expired";

/**
 * Pure decision used by the proxy and covered by unit tests. A missing, forged, wrong-user or stale activity cookie is
 * "expired" (fail closed); a valid but ageing one is re-signed ("refresh") at most every ACTIVITY_REFRESH_MS.
 */
export function decideActivity(input: {
  act: { u: string; t: number } | null;
  authUserId: string;
  timeoutMinutes: number;
  now: number;
}): ActivityDecision {
  const { act, authUserId, timeoutMinutes, now } = input;
  if (!act || act.u !== authUserId || isInactive(act.t, timeoutMinutes, now)) return "expired";
  return now - act.t > ACTIVITY_REFRESH_MS ? "refresh" : "ok";
}
