import { expect, test } from "@playwright/test";
import { checkField, collapseSelect, expandSelect, mockApi, MSG, shots, typeAndBlur, VALID } from "./ui";

const PROFESSIONS = [
  "Salaried",
  "Business",
  "Self-employed",
  "Professional",
  "Real-estate agent",
  "Retired",
  "Homemaker",
  "Student",
  "Other",
];

test.describe("Fix 2/4/5 — Add Associate form", () => {
  test("profession dropdown shows every option; no Customer Source; every input validated; payload normalised", async ({
    page,
  }, info) => {
    const shot = shots("02-add-associate-form", info);
    await page.goto("/dev-preview/associates");
    await shot(page, "associate-directory");
    await page.getByTestId("add-associate").click();
    await expect(page).toHaveURL(/new=1/);
    const dlg = page.getByRole("dialog", { name: "Add associate" });
    await expect(dlg).toBeVisible();
    await shot(page, "add-form-open");

    // ---- Profession dropdown: visible, every option present, selectable ----
    const prof = dlg.locator("#af-profession");
    await expect(prof).toBeVisible();
    expect(await prof.locator("option").allTextContents()).toEqual(["Select a profession…", ...PROFESSIONS]);
    await expandSelect(prof);
    await shot(page, "profession-dropdown-all-options");
    await collapseSelect(prof);
    for (const p of PROFESSIONS) {
      await prof.selectOption(p);
      await expect(prof).toHaveValue(p);
    }
    await prof.selectOption("Business");
    await shot(page, "profession-selected-business");

    // ---- Customer Source is not part of the associate form ----
    await expect(dlg.getByText(/customer source/i)).toHaveCount(0);

    // ---- Rank dropdown + sponsor dropdown show their options ----
    const rank = dlg.locator("#af-rank");
    expect(await rank.locator("option").count()).toBeGreaterThan(1);
    await expandSelect(rank);
    await shot(page, "rank-dropdown-options");
    await collapseSelect(rank);
    await rank.selectOption({ index: 1 });
    await dlg.locator("#af-name").fill("Asha Verma");

    const save = page.getByRole("button", { name: "Save" });

    // ---- Mobile: digits only, max 10, must start 6-9 ----
    await checkField(dlg, "af-mobile", [
      { type: "98765abc", expectValue: "98765", error: MSG.mobile },
      { type: "987654321012345", expectValue: "9876543210", error: null },
      { type: "1234567890", expectValue: "1234567890", error: MSG.mobile },
    ]);
    // Pasting a number with +91 keeps the real 10 digits.
    await dlg.locator("#af-mobile").fill("+91 98765-43210");
    await expect(dlg.locator("#af-mobile")).toHaveValue("9876543210");
    await checkField(dlg, "af-mobile", [{ type: "1234567890", expectValue: "1234567890", error: MSG.mobile }]);
    await expect(save).toBeDisabled();
    await shot(page, "mobile-invalid");
    await checkField(dlg, "af-mobile", [{ type: VALID.mobile, expectValue: VALID.mobile, error: null }]);
    await shot(page, "mobile-valid");

    // ---- Email ----
    await checkField(dlg, "af-email", [
      { type: "asha@", error: MSG.email },
      { type: "asha @example.com", expectValue: "asha@example.com", error: null },
      { type: "asha@example", error: MSG.email },
    ]);
    await shot(page, "email-invalid");
    await checkField(dlg, "af-email", [{ type: VALID.email, error: null }]);

    // ---- Aadhaar: digits only, grouped, Verhoeff check ----
    await checkField(dlg, "af-aadhaar", [
      { type: "1234abcd5678", expectValue: "1234 5678", error: MSG.aadhaar },
      { type: "123412341234", expectValue: "1234 1234 1234", error: MSG.aadhaar }, // starts with 1
      { type: "234123412345", expectValue: "2341 2341 2345", error: MSG.aadhaar }, // bad check digit
    ]);
    await shot(page, "aadhaar-invalid");
    await checkField(dlg, "af-aadhaar", [{ type: VALID.aadhaar, expectValue: "2341 2341 2346", error: null }]);
    await shot(page, "aadhaar-valid");

    // ---- PAN ----
    await checkField(dlg, "af-pan", [
      { type: "abc12", expectValue: "ABC12", error: MSG.pan },
      { type: "12345abcde", expectValue: "12345ABCDE", error: MSG.pan },
    ]);
    await shot(page, "pan-invalid");
    await checkField(dlg, "af-pan", [{ type: "abcde1234f", expectValue: VALID.pan, error: null }]);

    // ---- GSTIN ----
    await checkField(dlg, "af-gst", [
      { type: "12345GST", expectValue: "12345GST", error: MSG.gstin },
      { type: "27ABCDE1234F1Z5", error: MSG.gstin }, // wrong check character
      { type: "99ABCDE1234F1A0", error: MSG.gstin }, // 14th must be Z
    ]);
    await expect(save).toBeDisabled();
    await shot(page, "gstin-invalid-save-disabled");
    await checkField(dlg, "af-gst", [{ type: VALID.gstin, error: null }]);
    await expect(dlg.locator('[role="alert"]')).toHaveCount(0);
    await expect(save).toBeEnabled();
    await shot(page, "all-fields-valid-save-enabled");

    // ---- Submit: the browser sends normalised values ----
    const calls = await mockApi(page, "**/api/v1/associates", () => ({
      status: 201,
      data: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", associateCode: "DEV-ASC-000099" },
    }));
    const nav = page.waitForRequest((r) => r.url().includes("/associates/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?created=1"));
    await save.click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]!.body).toMatchObject({
      fullName: "Asha Verma",
      profession: "Business",
      mobile: VALID.mobile,
      email: VALID.email,
      aadhaar: "2341 2341 2346",
      pan: VALID.pan,
      gst: VALID.gstin,
    });
    expect(calls[0]!.body).not.toHaveProperty("sourceId");
    // After saving, the app opens the new associate's detail page (with the "created" banner).
    await nav;
  });

  test("required fields: Save stays disabled until name and rank are set; browser Back closes the form", async ({
    page,
  }, info) => {
    const shot = shots("02-add-associate-form", info);
    await page.goto("/dev-preview/associates");
    await page.getByTestId("add-associate").click();
    const dlg = page.getByRole("dialog", { name: "Add associate" });
    const save = page.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    await dlg.locator("#af-name").fill("Only Name");
    await expect(save).toBeDisabled();
    await shot(page, "required-rank-missing");
    await dlg.locator("#af-rank").selectOption({ index: 1 });
    await expect(save).toBeEnabled();
    await page.goBack();
    await expect(dlg).toBeHidden();
    await expect(page).not.toHaveURL(/new=1/);
    await shot(page, "browser-back-closed-form");
    await page.goForward();
    await expect(page.getByRole("dialog", { name: "Add associate" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog", { name: "Add associate" })).toBeHidden();
    await expect(page).not.toHaveURL(/new=1/);
    await shot(page, "cancel-closed-form");
    void typeAndBlur;
  });
});
