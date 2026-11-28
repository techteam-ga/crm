import { randomInt } from "node:crypto";

/**
 * SRS Table 10 (Proposed): minimum length (configurable, default 8) with letters AND numbers.
 * Nothing else is enforced (W1-11). A new password must also differ from the current one.
 */
export function validateNewPassword(
  password: string,
  opts: { minLength: number; currentPassword?: string },
): string[] {
  const errors: string[] = [];
  if (password.length < opts.minLength)
    errors.push(`Password must be at least ${opts.minLength} characters.`);
  if (password.length > 128) errors.push("Password must be at most 128 characters.");
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password))
    errors.push("Password must contain letters and numbers.");
  if (opts.currentPassword !== undefined && password === opts.currentPassword) {
    errors.push("The new password must be different from the current password.");
  }
  return errors;
}

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"; // no look-alikes (I l O 0 1 kept out of letters)
const DIGITS = "23456789";

/** Cryptographically random temporary password that always satisfies the policy. Shown once, never stored. */
export function generateTemporaryPassword(length = 12): string {
  const len = Math.max(length, 10);
  const pool = LETTERS + DIGITS;
  const chars = [LETTERS[randomInt(LETTERS.length)], DIGITS[randomInt(DIGITS.length)]];
  while (chars.length < len) chars.push(pool[randomInt(pool.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
