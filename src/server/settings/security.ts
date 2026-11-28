import type { SecuritySettings } from "@/server/auth/ports";

export const SECURITY_KEYS = {
  timeout: "security.session_timeout_minutes",
  attempts: "security.max_failed_logins",
  lockout: "security.lockout_minutes",
  minLength: "security.password_min_length",
} as const;

type Row = { key: string; value: unknown; is_placeholder: boolean };

/** Parses the four security settings; throws (fail closed) if any is missing or not a positive integer. */
export function parseSecuritySettings(rows: Row[]): SecuritySettings {
  const by = new Map(rows.map((r) => [r.key, r]));
  const int = (key: string): number => {
    const v = by.get(key)?.value;
    if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) {
      throw new Error(`Security setting ${key} is missing or invalid`);
    }
    return v;
  };
  return {
    sessionTimeoutMinutes: int(SECURITY_KEYS.timeout),
    maxFailedLogins: int(SECURITY_KEYS.attempts),
    lockoutMinutes: int(SECURITY_KEYS.lockout),
    passwordMinLength: int(SECURITY_KEYS.minLength),
    lockoutIsPlaceholder: by.get(SECURITY_KEYS.lockout)?.is_placeholder === true,
  };
}

/**
 * Small per-instance TTL cache so the proxy does not hit the database on every request. After a save the instance that
 * handled it refreshes immediately; other instances converge within TTL (documented limitation).
 */
export function createSettingsCache(
  load: () => Promise<SecuritySettings>,
  ttlMs = 30_000,
  now: () => number = Date.now,
) {
  let value: SecuritySettings | null = null;
  let at = 0;
  return {
    async get(): Promise<SecuritySettings> {
      if (value && now() - at < ttlMs) return value;
      value = await load();
      at = now();
      return value;
    },
    invalidate() {
      value = null;
    },
  };
}
