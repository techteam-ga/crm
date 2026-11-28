import { expect, test } from "@playwright/test";
import { login, mobile, shots, tag, typeAndBlur, VALID } from "./uat";

test.describe("Fix 4 — mobile / Aadhaar / PAN / GSTIN / email validated in every form", () => {
  test("Add Customer form", async ({ page }, info) => {
    const shot = shots("06-customer-form-validation", info);
    await login(page);
    await page.goto("/customers");
    await page.getByRole("button", { name: /Add customer/i }).first().click();
    const dlg = page.getByRole("dialog", { name: "Add customer" });
    await expect(dlg).toBeVisible();
    await dlg.locator("#cf-name").fill(tag("Customer"));
    const src = await dlg
      .locator("#cf-source option")
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
    if (src.length) await dlg.locator("#cf-source").selectOption(src[0]!);

    await typeAndBlur(page, "#cf-phone", "abc123");
    await expect(dlg.locator("#cf-phone")).toHaveValue("123");
    await expect(dlg.getByText(/valid 10-digit mobile/)).toBeVisible();
    await typeAndBlur(page, "#cf-email", "x@y");
    await expect(dlg.getByText("Enter a valid email address.")).toBeVisible();
    await typeAndBlur(page, "#cf-gst", "27ABCDE1234F1Z5"); // wrong check character
    await expect(dlg.getByText(/valid 15-character GSTIN/)).toBeVisible();
    await typeAndBlur(page, "#cf-aadhaar", "234123412345"); // Verhoeff fails
    await expect(dlg.getByText(/valid 12-digit Aadhaar/)).toBeVisible();
    await typeAndBlur(page, "#cf-pan", "1234567890");
    await expect(dlg.getByText(/valid PAN/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await shot(page, "customer-invalid-fields");

    await typeAndBlur(page, "#cf-phone", mobile());
    await typeAndBlur(page, "#cf-email", `zz.uat.c.${Date.now()}@example.com`);
    await typeAndBlur(page, "#cf-gst", VALID.gstin);
    await typeAndBlur(page, "#cf-aadhaar", VALID.aadhaar);
    await typeAndBlur(page, "#cf-pan", VALID.pan);
    await expect(dlg.getByRole("alert")).toHaveCount(0);
    await shot(page, "customer-valid-fields");
    if (src.length) {
      await page.getByRole("button", { name: "Save" }).click();
      await expect(dlg).toBeHidden({ timeout: 30_000 });
      await shot(page, "customer-saved");
    }

    // The API refuses the same bad values (server is the authority).
    const r = await page.request.post("/api/v1/customers", {
      data: { name: "x", phone: "98765", email: "bad", gst: "X", aadhaar: "1", pan: "2", sourceId: src[0] },
    });
    expect(r.status()).toBe(422);
    const body = (await r.json()) as { error: { fields: Record<string, string[]> } };
    expect(Object.keys(body.error.fields).sort()).toEqual(["aadhaar", "email", "gst", "pan", "phone"]);
  });

  test("Nominee mobile", async ({ page }, info) => {
    const shot = shots("06-nominee-validation", info);
    await login(page);
    await page.goto("/customers?q=ZZ-UAT");
    const first = page.getByRole("link", { name: /ZZ-UAT/ }).first();
    test.skip((await first.count()) === 0, "No ZZ-UAT customer to open.");
    await first.click();
    await page.waitForURL(/\/customers\/[0-9a-f-]{36}/);
    await page.getByRole("button", { name: /Add nominee/ }).click();
    const dlg = page.getByRole("dialog", { name: "Add nominee" });
    await dlg.locator("#nm-name").fill("ZZ-UAT Nominee");
    await typeAndBlur(page, "#nm-phone", "55555");
    await expect(dlg.getByText(/valid 10-digit mobile/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await shot(page, "nominee-invalid-mobile");
    await typeAndBlur(page, "#nm-phone", mobile());
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
    await shot(page, "nominee-valid-mobile");
    await page.getByRole("button", { name: "Cancel" }).click();
  });

  test("Public Join form mobile / email", async ({ page }, info) => {
    const shot = shots("06-join-form-validation", info);
    await page.goto("/join");
    const m = page.locator("#jf-mobile");
    test.skip((await m.count()) === 0, "Join form not available.");
    await typeAndBlur(page, "#jf-mobile", "12ab34");
    await expect(m).toHaveValue("1234");
    await expect(page.getByText(/valid 10-digit mobile/)).toBeVisible();
    await typeAndBlur(page, "#jf-email", "nobody@");
    await expect(page.getByText("Enter a valid email address.")).toBeVisible();
    await shot(page, "join-invalid-mobile-email");
  });
});
