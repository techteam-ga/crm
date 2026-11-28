import fs from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page, type Route, type TestInfo } from "@playwright/test";

/** Full-page screenshot to test-evidence/ui/<feature>/<NN>-<step>[-mobile].png, also attached to the HTML report. */
export function shots(feature: string, info: TestInfo) {
  let n = 0;
  const dir = path.join("test-evidence", "ui", feature);
  fs.mkdirSync(dir, { recursive: true });
  const suffix = info.project.name === "desktop" ? "" : `-${info.project.name}`;
  return async (page: Page, step: string) => {
    n += 1;
    const file = path.join(dir, `${String(n).padStart(2, "0")}-${step}${suffix}.png`);
    await page.waitForTimeout(150);
    await page.screenshot({ path: file, fullPage: true });
    await info.attach(step, { path: file, contentType: "image/png" });
  };
}

/** Type like a user (so the live sanitiser runs) and leave the field (so the inline message shows). */
export async function typeAndBlur(field: Locator, value: string) {
  await field.fill("");
  await field.pressSequentially(value, { delay: 2 });
  await field.blur();
}

/** Show every <option> of a native select on screen (a closed native dropdown is not captured by screenshots). */
export async function expandSelect(select: Locator) {
  await select.evaluate((el: HTMLSelectElement) => {
    el.setAttribute("size", String(el.options.length));
    el.style.height = "auto";
  });
}
export async function collapseSelect(select: Locator) {
  await select.evaluate((el: HTMLSelectElement) => {
    el.removeAttribute("size");
    el.style.height = "";
  });
}

export type Captured = { method: string; url: string; body: unknown };
/** Intercept an API path; record each request body and answer with `reply` (status + data). */
export async function mockApi(
  page: Page,
  pattern: string | RegExp,
  reply: (req: Captured, n: number) => { status?: number; data?: unknown; error?: unknown },
): Promise<Captured[]> {
  const calls: Captured[] = [];
  await page.route(pattern, async (route: Route) => {
    const r = route.request();
    let body: unknown = null;
    try {
      body = r.postDataJSON();
    } catch {
      body = r.postData();
    }
    const c = { method: r.method(), url: r.url(), body };
    calls.push(c);
    const out = reply(c, calls.length);
    await route.fulfill({
      status: out.status ?? 200,
      contentType: "application/json",
      body: JSON.stringify(out.error ? { error: out.error } : { data: out.data ?? {} }),
    });
  });
  return calls;
}

export const MSG = {
  mobile: /valid 10-digit mobile number/,
  aadhaar: /valid 12-digit Aadhaar/,
  pan: /valid PAN/,
  gstin: /valid 15-character GSTIN/,
  email: /Enter a valid email address\./,
  utr: /Enter a valid UTR/,
  bankRef: /Enter a valid reference: 6-30/,
};
export const VALID = {
  mobile: "9876543210",
  aadhaar: "234123412346",
  aadhaar2: "498765432102",
  pan: "ABCDE1234F",
  gstin: "27ABCDE1234F1Z0",
  email: "asha.verma@example.com",
  utr: "SBIN0123456789AB",
};

/** Checks one validated field end-to-end: junk is stripped, a wrong value shows `msg`, a valid value clears it. */
export async function checkField(
  scope: Locator | Page,
  id: string,
  cases: { type: string; expectValue?: string; error: RegExp | null }[],
) {
  const field = scope.locator(`#${id}`);
  for (const c of cases) {
    await typeAndBlur(field, c.type);
    if (c.expectValue !== undefined) await expect(field).toHaveValue(c.expectValue);
    const describedBy = await field.getAttribute("aria-describedby");
    if (c.error) {
      await expect(field).toHaveAttribute("aria-invalid", "true");
      expect(describedBy).toBeTruthy();
      await expect(scope.locator(`[id="${describedBy}"]`)).toHaveText(c.error);
    } else {
      await expect(field).not.toHaveAttribute("aria-invalid", "true");
    }
  }
}
