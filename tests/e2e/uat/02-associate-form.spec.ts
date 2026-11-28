import { expect, test } from "@playwright/test";
import { saveState } from "./state";
import { login, mobile, shots, tag, typeAndBlur, VALID } from "./uat";

test.describe("Fix 2/3/4/5 — Add Associate: profession, validation, no customer source", () => {
  test("profession dropdown, field validation, submit and detail page", async ({ page }, info) => {
    const shot = shots("02-add-associate-form", info);
    await login(page);
    await page.goto("/associates");
    await shot(page, "associate-directory");

    await page.getByTestId("add-associate").click();
    await expect(page).toHaveURL(/[?&]new=1/);
    const dlg = page.getByRole("dialog", { name: "Add associate" });
    await expect(dlg).toBeVisible();
    await shot(page, "add-form-open");

    // Profession dropdown is visible and has every option.
    const prof = dlg.locator("#af-profession");
    await expect(prof).toBeVisible();
    const options = await prof.locator("option").allTextContents();
    expect(options).toEqual([
      "Select a profession…",
      "Salaried",
      "Business",
      "Self-employed",
      "Professional",
      "Real-estate agent",
      "Retired",
      "Homemaker",
      "Student",
      "Other",
    ]);
    await prof.selectOption("Business");
    await expect(prof).toHaveValue("Business");

    // "Customer source" is NOT part of the associate form.
    await expect(dlg.getByText(/customer source/i)).toHaveCount(0);

    // ---- invalid input is blocked / flagged ----
    const save = page.getByRole("button", { name: "Save" });
    await dlg.locator("#af-name").fill(tag("Associate"));
    const rank = dlg.locator("#af-rank");
    const rankValues = await rank.locator("option").evaluateAll((os) =>
      os.map((o) => (o as HTMLOptionElement).value).filter(Boolean),
    );
    expect(rankValues.length).toBeGreaterThan(0);
    await rank.selectOption(rankValues[0]!);

    await typeAndBlur(page, "#af-mobile", "98765abc");
    await expect(dlg.locator("#af-mobile")).toHaveValue("98765"); // letters never enter the field
    await expect(dlg.getByText(/valid 10-digit mobile/)).toBeVisible();
    await typeAndBlur(page, "#af-mobile", "987654321012345");
    await expect(dlg.locator("#af-mobile")).toHaveValue("9876543210"); // max 10 digits
    await typeAndBlur(page, "#af-mobile", "1234567890");
    await expect(dlg.getByText(/valid 10-digit mobile/)).toBeVisible(); // must start 6-9

    await typeAndBlur(page, "#af-email", "not-an-email@");
    await expect(dlg.getByText("Enter a valid email address.")).toBeVisible();
    await typeAndBlur(page, "#af-aadhaar", "123412341234");
    await expect(dlg.getByText(/valid 12-digit Aadhaar/)).toBeVisible();
    await typeAndBlur(page, "#af-pan", "abc12");
    await expect(dlg.locator("#af-pan")).toHaveValue("ABC12");
    await expect(dlg.getByText(/valid PAN/)).toBeVisible();
    await typeAndBlur(page, "#af-gst", "12345GST");
    await expect(dlg.getByText(/valid 15-character GSTIN/)).toBeVisible();
    await expect(save).toBeDisabled();
    await shot(page, "invalid-fields-flagged-save-disabled");

    // ---- valid values ----
    const m = mobile();
    await typeAndBlur(page, "#af-mobile", m);
    await typeAndBlur(page, "#af-email", `zz.uat.${Date.now()}@example.com`);
    await typeAndBlur(page, "#af-aadhaar", VALID.aadhaar);
    await expect(dlg.locator("#af-aadhaar")).toHaveValue("2341 2341 2346");
    await typeAndBlur(page, "#af-pan", VALID.pan);
    await typeAndBlur(page, "#af-gst", VALID.gstin);
    await expect(dlg.getByRole("alert")).toHaveCount(0);
    await expect(save).toBeEnabled();
    await shot(page, "valid-fields-ready");

    // Server re-validates too: a bad UTR-style payload is refused with 422 field errors.
    const api = await page.request.post("/api/v1/associates", {
      data: {
        fullName: "x",
        rankId: rankValues[0],
        joiningDate: "2026-11-01",
        mobile: "12345",
        aadhaar: "1",
        pan: "x",
        profession: "Astronaut",
        idempotencyKey: crypto.randomUUID(),
      },
    });
    expect(api.status()).toBe(422);
    const err = (await api.json()) as { error: { fields: Record<string, string[]> } };
    expect(Object.keys(err.error.fields).sort()).toEqual(["aadhaar", "mobile", "pan", "profession"]);

    await save.click();
    await page.waitForURL(/\/associates\/[0-9a-f-]{36}\?/);
    await expect(page.getByTestId("associate-created")).toBeVisible();
    const id = page.url().match(/associates\/([0-9a-f-]{36})/)![1]!;
    await expect(page.getByText("Business", { exact: true })).toBeVisible();
    await expect(page.getByText("XXXX XXXX 2346")).toBeVisible();
    await expect(page.getByText(VALID.pan, { exact: true })).toBeVisible();
    await expect(page.getByText(m, { exact: true })).toBeVisible();
    await shot(page, "associate-saved-detail-page");
    saveState({ associateId: id, associateName: tag("Associate") });
  });
});
