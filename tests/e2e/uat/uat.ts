import fs from "node:fs";
import path from "node:path";
import { expect, type Page, type TestInfo } from "@playwright/test";

/**
 * UAT evidence helpers. Credentials are read at runtime from test_credentials.md (same format as tests/e2e/admin/helpers.ts) and are never
 * written to code, logs or screenshots (the password field is filled, never displayed).
 */
function readCreds(): Record<string, string> {
  const f = path.join(process.cwd(), "test_credentials.md");
  const out: Record<string, string> = {};
  if (!fs.existsSync(f)) return out;
  const re = /User ID:\s*`([^`]+)`\s+Password:\s*`([^`]+)`/g;
  const txt = fs.readFileSync(f, "utf8");
  let m: RegExpExecArray | null;
  while ((m = re.exec(txt))) out[m[1]] = m[2];
  return out;
}
/** UAT_USER / UAT_PASSWORD from the environment or the git-ignored .env.local (the login of the database the app is pointed at). */
function localEnv(): Record<string, string> {
  const f = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(f)) return {};
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = /^\s*(UAT_USER|UAT_PASSWORD)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]!] = m[2]!.replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}
const LOCAL = localEnv();
const CREDS = readCreds();
export const SUPER = process.env.UAT_USER ?? LOCAL.UAT_USER ?? "uat.superadmin.60";
if (LOCAL.UAT_USER && LOCAL.UAT_PASSWORD) CREDS[LOCAL.UAT_USER] = LOCAL.UAT_PASSWORD;

export const RUN = process.env.UAT_RUN ?? new Date().toISOString().slice(5, 16).replace(/[-:T]/g, "");
export const tag = (s: string) => `ZZ-UAT ${s} ${RUN}`;

/** A unique valid Indian mobile per call (starts 9, 10 digits). */
let seq = 0;
export const mobile = () => `9${String(Date.now() % 1e8).padStart(8, "0")}${++seq % 10}`.slice(0, 10);

export const VALID = {
  aadhaar: "234123412346",
  aadhaar2: "498765432102",
  pan: "ABCDE1234F",
  gstin: "27ABCDE1234F1Z0",
  utr16: "SBIN0123456789AB",
};

export async function login(page: Page, userId = SUPER) {
  const pw = CREDS[userId] ?? process.env.UAT_PASSWORD ?? "";
  if (!pw) throw new Error(`No password for ${userId} (test_credentials.md or UAT_PASSWORD).`);
  await page.goto("/login");
  await page.getByLabel("User ID").fill(userId);
  await page.getByLabel("Password", { exact: true }).fill(pw);
  await page.getByRole("button", { name: /^log ?in$/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 90_000 });
  await expect(page.locator("main")).toBeVisible();
}

/** Full-page screenshot saved as test-evidence/uat/<feature>/<NN>-<step>[-mobile].png and attached to the HTML report. */
export function shots(feature: string, info: TestInfo) {
  let n = 0;
  const dir = path.join("test-evidence", "uat", feature);
  fs.mkdirSync(dir, { recursive: true });
  const suffix = info.project.name === "desktop" ? "" : `-${info.project.name}`;
  return async (page: Page, step: string) => {
    n += 1;
    const file = path.join(dir, `${String(n).padStart(2, "0")}-${step}${suffix}.png`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.screenshot({ path: file, fullPage: true });
    await info.attach(step, { path: file, contentType: "image/png" });
  };
}

/** Type into a validated field and leave it (blur) so the inline message shows. */
export async function typeAndBlur(page: Page, selector: string, value: string) {
  const el = page.locator(selector);
  await el.fill("");
  await el.pressSequentially(value, { delay: 5 });
  await el.blur();
}
