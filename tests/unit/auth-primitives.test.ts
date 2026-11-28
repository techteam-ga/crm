import { describe, expect, it } from "vitest";
import {
  decideActivity,
  isInactive,
  signActivity,
  verifyActivity,
  ACTIVITY_REFRESH_MS,
} from "@/server/auth/activity";
import { generateTemporaryPassword, validateNewPassword } from "@/server/auth/password-policy";
import { clientMeta } from "@/server/auth/request-meta";

const SECRET = "x".repeat(40);
const T0 = 1_800_000_000_000;

describe("password policy (SRS Table 10, W1-11)", () => {
  it("accepts a password with letters and numbers at the minimum length", () => {
    expect(validateNewPassword("abcd1234", { minLength: 8 })).toEqual([]);
  });
  it("rejects short, letters-only and numbers-only passwords", () => {
    expect(validateNewPassword("abc123", { minLength: 8 })[0]).toMatch(/at least 8/);
    expect(validateNewPassword("abcdefghij", { minLength: 8 })).toContain(
      "Password must contain letters and numbers.",
    );
    expect(validateNewPassword("1234567890", { minLength: 8 })).toContain(
      "Password must contain letters and numbers.",
    );
  });
  it("honours a configured minimum length", () => {
    expect(validateNewPassword("abcd1234", { minLength: 12 })[0]).toMatch(/at least 12/);
    expect(validateNewPassword("abcd1234efgh", { minLength: 12 })).toEqual([]);
  });
  it("requires the new password to differ from the current one", () => {
    expect(
      validateNewPassword("abcd1234", { minLength: 8, currentPassword: "abcd1234" })[0],
    ).toMatch(/different/);
  });
  it("caps absurd lengths", () => {
    expect(validateNewPassword("a1".repeat(100), { minLength: 8 }).join()).toMatch(/at most 128/);
  });
  it("generates policy-compliant, unpredictable temporary passwords", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = generateTemporaryPassword();
      expect(validateNewPassword(p, { minLength: 8 })).toEqual([]);
      expect(p).toHaveLength(12);
      expect(p).not.toMatch(/[Il1O0]/);
      seen.add(p);
    }
    expect(seen.size).toBe(200);
    expect(generateTemporaryPassword(4)).toHaveLength(10); // never shorter than 10
  });
});

describe("inactivity cookie (FR-AUT-005)", () => {
  it("round-trips a signed value", () => {
    const v = signActivity(SECRET, "user-1", T0);
    expect(verifyActivity(SECRET, v)).toEqual({ u: "user-1", t: T0 });
  });
  it("rejects a tampered payload, wrong secret, missing and malformed values", () => {
    const v = signActivity(SECRET, "user-1", T0);
    const [payload, mac] = v.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "user-1", t: T0 + 10 ** 9 })).toString(
      "base64url",
    );
    expect(verifyActivity(SECRET, `${forged}.${mac}`)).toBeNull();
    expect(verifyActivity("y".repeat(40), v)).toBeNull();
    expect(verifyActivity(SECRET, undefined)).toBeNull();
    expect(verifyActivity(SECRET, "")).toBeNull();
    expect(verifyActivity(SECRET, payload)).toBeNull();
    expect(verifyActivity(SECRET, `${v}.extra`)).toBeNull();
    expect(verifyActivity(SECRET, "not.base64!")).toBeNull();
  });
  it("treats activity older than the timeout as inactive (boundary inclusive of exactly the timeout)", () => {
    expect(isInactive(T0, 30, T0 + 30 * 60_000)).toBe(false);
    expect(isInactive(T0, 30, T0 + 30 * 60_000 + 1)).toBe(true);
  });
  it("decides ok / refresh / expired", () => {
    const act = { u: "user-1", t: T0 };
    const base = { authUserId: "user-1", timeoutMinutes: 30 };
    expect(decideActivity({ ...base, act, now: T0 + 1000 })).toBe("ok");
    expect(decideActivity({ ...base, act, now: T0 + ACTIVITY_REFRESH_MS + 1 })).toBe("refresh");
    expect(decideActivity({ ...base, act, now: T0 + 31 * 60_000 })).toBe("expired");
    expect(decideActivity({ ...base, act: null, now: T0 })).toBe("expired"); // missing cookie fails closed
    expect(decideActivity({ ...base, act: { u: "someone-else", t: T0 }, now: T0 })).toBe("expired"); // wrong user
  });
  it("respects a configured timeout", () => {
    const act = { u: "u", t: T0 };
    expect(decideActivity({ act, authUserId: "u", timeoutMinutes: 5, now: T0 + 6 * 60_000 })).toBe(
      "expired",
    );
    expect(decideActivity({ act, authUserId: "u", timeoutMinutes: 60, now: T0 + 6 * 60_000 })).toBe(
      "refresh",
    );
  });
});

describe("client metadata for audit rows", () => {
  it("takes the first valid forwarded IP and truncates the agent", () => {
    const m = clientMeta(
      new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1", "user-agent": "a".repeat(500) }),
    );
    expect(m.ip).toBe("203.0.113.9");
    expect(m.userAgent).toHaveLength(200);
  });
  it("drops spoofed / invalid addresses", () => {
    expect(clientMeta(new Headers({ "x-forwarded-for": "'; drop table users;--" })).ip).toBeNull();
    expect(clientMeta(new Headers()).ip).toBeNull();
  });
});
