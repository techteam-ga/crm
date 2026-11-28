import { expect, test } from "@playwright/test";
import { checkField, mockApi, MSG, shots, VALID } from "./ui";

test.describe("Fix 4 — Customer, Edit customer and Nominee forms", () => {
  test("Add Customer: mobile / email / GSTIN / Aadhaar / PAN validated; normalised payload", async ({ page }, info) => {
    const shot = shots("05-customer-form", info);
    await page.goto("/dev-preview/customers");
    await page.getByRole("button", { name: /Add Customer/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Add customer" });
    await expect(dlg).toBeVisible();
    await shot(page, "add-customer-open");
    const save = page.getByRole("button", { name: "Save" });
    await dlg.locator("#cf-name").fill("Asha Verma");
    await expect(save).toBeDisabled(); // source still required here
    await dlg.locator("#cf-source").selectOption({ index: 1 });

    await checkField(dlg, "cf-phone", [
      { type: "abc123", expectValue: "123", error: MSG.mobile },
      { type: "5123456789", error: MSG.mobile },
    ]);
    await checkField(dlg, "cf-email", [{ type: "x@y", error: MSG.email }]);
    await checkField(dlg, "cf-gst", [{ type: "27ABCDE1234F1Z5", error: MSG.gstin }]);
    await checkField(dlg, "cf-aadhaar", [{ type: "234123412345", error: MSG.aadhaar }]);
    await checkField(dlg, "cf-pan", [{ type: "1234567890", error: MSG.pan }]);
    await expect(save).toBeDisabled();
    await shot(page, "every-field-invalid-save-disabled");

    await checkField(dlg, "cf-phone", [{ type: VALID.mobile, error: null }]);
    await checkField(dlg, "cf-email", [{ type: VALID.email, error: null }]);
    await checkField(dlg, "cf-gst", [{ type: "27abcde1234f1z0", expectValue: VALID.gstin, error: null }]);
    await checkField(dlg, "cf-aadhaar", [{ type: VALID.aadhaar, error: null }]);
    await checkField(dlg, "cf-pan", [{ type: VALID.pan, error: null }]);
    await expect(save).toBeEnabled();
    await shot(page, "every-field-valid");

    const calls = await mockApi(page, "**/api/v1/customers", () => ({ status: 201, data: { id: "c1" } }));
    await save.click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]!.body).toMatchObject({
      name: "Asha Verma",
      phone: VALID.mobile,
      email: VALID.email,
      gst: VALID.gstin,
      aadhaar: "2341 2341 2346",
      pan: VALID.pan,
    });
    await expect(dlg).toBeHidden();
  });

  test("Server errors are shown on the field (422 from the API)", async ({ page }, info) => {
    const shot = shots("05-customer-form", info);
    await page.goto("/dev-preview/customers");
    await page.getByRole("button", { name: /Add Customer/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Add customer" });
    await dlg.locator("#cf-name").fill("Asha");
    await dlg.locator("#cf-source").selectOption({ index: 1 });
    await mockApi(page, "**/api/v1/customers", () => ({
      status: 422,
      error: { code: "VALIDATION", message: "Check the highlighted fields.", fields: { phone: ["Enter a valid 10-digit mobile number (starts with 6-9)."] } },
    }));
    await page.getByRole("button", { name: "Save" }).click();
    await expect(dlg.getByText("Check the highlighted fields.")).toBeVisible();
    await expect(dlg.locator("#cf-phone")).toHaveAttribute("aria-invalid", "true");
    await shot(page, "server-422-shown-on-field");
  });

  test("Edit customer and Add nominee", async ({ page }, info) => {
    const shot = shots("05-customer-form", info);
    await page.goto("/dev-preview/customer-detail");
    await shot(page, "customer-detail-aadhaar-masked");
    await page.getByRole("button", { name: /^Edit/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Edit customer" });
    await expect(dlg).toBeVisible();
    await checkField(dlg, "cf-phone", [{ type: "99999", error: MSG.mobile }]);
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await shot(page, "edit-customer-invalid-mobile");
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByRole("button", { name: /Add nominee/ }).click();
    const nd = page.getByRole("dialog", { name: "Add nominee" });
    await nd.locator("#nm-name").fill("Ravi Verma");
    await checkField(nd, "nm-phone", [{ type: "12345abc", expectValue: "12345", error: MSG.mobile }]);
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await shot(page, "nominee-invalid-mobile");
    await checkField(nd, "nm-phone", [{ type: VALID.mobile, error: null }]);
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
    await shot(page, "nominee-valid-mobile");
  });
});
