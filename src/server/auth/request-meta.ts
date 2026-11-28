import { isIP } from "node:net";

export type ClientMeta = { ip: string | null; userAgent: string | null };

/** Best-effort client address / agent for audit rows. Behind a proxy the platform must set x-forwarded-for. */
export function clientMeta(headers: Headers): ClientMeta {
  const fwd = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const real = headers.get("x-real-ip")?.trim();
  const candidate = fwd || real || "";
  return {
    ip: isIP(candidate) ? candidate : null,
    userAgent: headers.get("user-agent")?.slice(0, 200) ?? null,
  };
}
