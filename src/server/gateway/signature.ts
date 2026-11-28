import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** HMAC-SHA256 as lowercase hex. `data` is the EXACT bytes that were signed (for a webhook: the raw request body, never re-serialised JSON). */
export const hmacSha256Hex = (secret: string, data: string | Buffer): string =>
  createHmac("sha256", secret).update(data).digest("hex");

export const sha256Hex = (data: string | Buffer): string =>
  createHash("sha256").update(data).digest("hex");

/** Constant-time comparison of two hex signatures. A missing / malformed / wrong-length value is simply "not equal". */
export function safeEqualHex(expected: string, given: string | null | undefined): boolean {
  if (!given || !/^[0-9a-fA-F]+$/.test(given)) return false;
  const a = Buffer.from(expected.toLowerCase(), "utf8");
  const b = Buffer.from(given.toLowerCase(), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
