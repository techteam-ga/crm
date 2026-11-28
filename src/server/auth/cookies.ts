/**
 * Session-cookie hardening. Supabase's SSR helper defaults to JavaScript-readable cookies so a browser client can read
 * the session. Signature never authenticates from the browser (all auth runs through /api/v1 on the server), so we
 * force httpOnly: an XSS bug can no longer lift the access/refresh tokens. sameSite=lax and secure (production) are kept.
 */
type CookieOpts = {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: boolean | "lax" | "strict" | "none";
  [k: string]: unknown;
};

export function hardenCookieOptions<T extends CookieOpts>(
  options: T | undefined,
  isProd = process.env.NODE_ENV === "production",
): T {
  const o = (options ?? {}) as T;
  return {
    ...o,
    httpOnly: true,
    sameSite: o.sameSite === "strict" ? "strict" : "lax",
    secure: isProd ? true : o.secure,
  };
}
