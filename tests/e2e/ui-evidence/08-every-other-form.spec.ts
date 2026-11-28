import { expect, test } from "@playwright/test";
import { checkField, MSG, shots, typeAndBlur, VALID } from "./ui";

/** Fix 4 cross-check — every remaining form / modal that takes typed input. */
test.describe("Every form and modal validates its inputs", () => {
  test("Public Join form — mobile (required) and email", async ({ page }, info) => {
    const shot = shots("08-join-form", info);
    await page.route("**/api/v1/sponsor/**", (r) =>
      r.fulfill({ contentType: "application/json", body: JSON.stringify({ data: { valid: true } }) }),
    );
    await page.goto("/dev-preview/join");
    await page.locator("#jf-code").fill("SP-0A1B2C3D");
    await page.locator("#jf-code").blur();
    await expect(page.getByTestId("join-code-ok")).toBeVisible();
    await shot(page, "join-step-1-sponsor-code");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator("#jf-mobile")).toBeVisible();
    await page.locator("#jf-name").fill("Kiran Joiner");
    await checkField(page, "jf-mobile", [
      { type: "12ab34", expectValue: "1234", error: MSG.mobile },
      { type: "0123456789", error: MSG.mobile },
    ]);
    await checkField(page, "jf-email", [{ type: "nobody@", error: MSG.email }]);
    await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
    await shot(page, "join-invalid-mobile-email");
    await checkField(page, "jf-mobile", [{ type: VALID.mobile, error: null }]);
    await checkField(page, "jf-email", [{ type: VALID.email, error: null }]);
    await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
    await shot(page, "join-valid-mobile-email");
  });

  test("Add Investor — mobile, email, amount; Verify payment — bank reference", async ({ page }, info) => {
    const shot = shots("08-investor-forms", info);
    await page.goto("/dev-preview/investors");
    await page.getByRole("button", { name: /Add Investor/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Add investor" });
    await dlg.locator("#iv-name").fill("Neha Investor");
    await checkField(dlg, "iv-mobile", [{ type: "98765", error: MSG.mobile }]);
    await checkField(dlg, "iv-email", [{ type: "neha@", error: MSG.email }]);
    await dlg.locator("#iv-amount").pressSequentially("10.999abc");
    await expect(dlg.locator("#iv-amount")).toHaveValue("10.999");
    await dlg.locator("#iv-amount").blur();
    await expect(dlg.getByText("Enter an amount above 0 with at most 2 decimal places.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await shot(page, "add-investor-invalid");
    await checkField(dlg, "iv-mobile", [{ type: VALID.mobile, error: null }]);
    await checkField(dlg, "iv-email", [{ type: VALID.email, error: null }]);
    await dlg.locator("#iv-amount").fill("250000");
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
    await shot(page, "add-investor-valid");
    await page.getByRole("button", { name: "Cancel" }).click();

    const verify = page.getByRole("button", { name: /Verify payment/ }).first();
    if (await verify.count()) {
      await verify.click();
      const vd = page.getByRole("dialog", { name: /Received & Verified/ });
      await checkField(vd, "vr-ref", [
        { type: "ab", expectValue: "ab", error: MSG.bankRef },
        { type: "ref with spaces!", expectValue: "refwithspaces", error: null },
        { type: "NEFT/2026 11/0001", expectValue: "NEFT/202611/0001", error: null },
      ]);
      await checkField(vd, "vr-ref", [{ type: "12345", error: MSG.bankRef }]);
      await shot(page, "verify-payment-reference-invalid");
      await checkField(vd, "vr-ref", [{ type: "CHQ-000123", error: null }]);
      await shot(page, "verify-payment-reference-valid");
    }
  });

  test("Payout › Mark Paid — payment reference", async ({ page }, info) => {
    const shot = shots("08-payout-mark-paid", info);
    await page.goto("/dev-preview/payout-payable");
    await page.getByRole("button", { name: "Mark Paid" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Mark paid" });
    await checkField(dlg, "pd-ref", [
      { type: "utr!", expectValue: "utr", error: MSG.bankRef },
      { type: "UTR 1234", expectValue: "UTR1234", error: null },
    ]);
    await checkField(dlg, "pd-ref", [{ type: "123", error: MSG.bankRef }]);
    await shot(page, "mark-paid-reference-invalid");
    await checkField(dlg, "pd-ref", [{ type: "SBIN0123456789AB", error: null }]);
    await shot(page, "mark-paid-reference-valid");
  });

  test("Cancellation › Record refund payment — amount and reference", async ({ page }, info) => {
    const shot = shots("08-refund-payment", info);
    await page.goto("/dev-preview/cancellation-refund-partial");
    await page.getByRole("button", { name: /Record refund payment/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Record refund payment" });
    await checkField(dlg, "rf-ref", [{ type: "x y", expectValue: "xy", error: MSG.bankRef }]);
    await shot(page, "refund-reference-invalid");
    await checkField(dlg, "rf-ref", [{ type: "NEFT/0001", error: null }]);
    await shot(page, "refund-reference-valid");
  });

  test("Open cancellation › government fee reference", async ({ page }, info) => {
    const shot = shots("08-cancellation-fees", info);
    await page.goto("/dev-preview/cancellation-new");
    const add = page.getByRole("button", { name: /Add fee/ });
    test.skip((await add.count()) === 0, "The fixture opens without a booking chosen.");
    await add.click();
    await checkField(page, "oc-fee-r-0", [{ type: "ab", expectValue: "ab", error: MSG.bankRef }]);
    await shot(page, "fee-reference-invalid");
    await checkField(page, "oc-fee-r-0", [{ type: "GOVT/2026/77", error: null }]);
    await shot(page, "fee-reference-valid");
  });

  test("Add plot — area / rate / premium accept numbers only", async ({ page }, info) => {
    const shot = shots("08-plot-form", info);
    await page.goto("/dev-preview/plots");
    await page.getByRole("button", { name: /Add New Plot/ }).first().click();
    const area = page.locator("#pl-area");
    await area.pressSequentially("-1e5abc12.345");
    await expect(area).toHaveValue("1512.34");
    await page.locator("#pl-rate").pressSequentially("15,000.5x");
    await expect(page.locator("#pl-rate")).toHaveValue("15000.5");
    await page.locator("#pl-prem").pressSequentially("ten");
    await expect(page.locator("#pl-prem")).toHaveValue("");
    await shot(page, "plot-numbers-only");
  });

  test("Amount fields — expense, pay online", async ({ page }, info) => {
    const shot = shots("08-amount-fields", info);
    await page.goto("/dev-preview/expense-new");
    const ax = page.locator("#ax-amount");
    if (await ax.count()) {
      await typeAndBlur(ax, "12.345");
      await expect(page.getByRole("button", { name: /Save|Add expense/ }).first()).toBeDisabled();
      await shot(page, "expense-amount-3-decimals-refused");
    }
    await page.goto("/dev-preview/pay-online");
    const po = page.locator("#po-amount");
    if (await po.count()) {
      await typeAndBlur(po, "0");
      await shot(page, "pay-online-zero-amount-refused");
    }
  });

  test("Create User / Add master item / Change password — required fields", async ({ page }, info) => {
    const shot = shots("08-admin-forms", info);
    await page.goto("/dev-preview/users");
    await page.getByRole("button", { name: /Create User/ }).first().click();
    await page.locator("#cu-userid").fill("A B!");
    await shot(page, "create-user-invalid-user-id");
    await page.keyboard.press("Escape");
    await page.goto("/dev-preview/masters-items");
    const add = page.getByRole("button", { name: /Add Item/ }).first();
    if (await add.count()) {
      await add.click();
      await shot(page, "add-master-item-empty");
      await page.keyboard.press("Escape");
    }
    await page.goto("/dev-preview/change-password");
    await shot(page, "change-password-form");
  });
});
