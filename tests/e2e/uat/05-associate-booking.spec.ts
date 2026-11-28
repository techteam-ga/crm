import { expect, test } from "@playwright/test";
import { saveState } from "./state";
import { login, mobile, shots, tag, typeAndBlur, VALID } from "./uat";

test.describe("Fix 6 — booking details while adding an associate (customer details like a customer)", () => {
  test("associate + new customer (no source) + confirmed booking in one form", async ({ page }, info) => {
    const shot = shots("05-associate-with-booking", info);
    await login(page);
    await page.goto("/associates?new=1");
    const dlg = page.getByRole("dialog", { name: "Add associate" });
    await expect(dlg).toBeVisible();

    const name = tag("Seller");
    await dlg.locator("#af-name").fill(name);
    const rankValues = await dlg
      .locator("#af-rank option")
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
    await dlg.locator("#af-rank").selectOption(rankValues[0]!);
    await dlg.locator("#af-profession").selectOption("Real-estate agent");
    await typeAndBlur(page, "#af-mobile", mobile());

    await page.getByTestId("toggle-booking").click();
    await expect(dlg.locator("#af-booking")).toBeVisible();
    await shot(page, "booking-section-open");

    // Find a project that has an available plot.
    const projects = await dlg
      .locator("#af-project option")
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    let found = false;
    for (const p of projects) {
      await dlg.locator("#af-project").selectOption(p);
      await expect(dlg.getByText("Loading available plots…")).toBeHidden({ timeout: 30_000 });
      if ((await dlg.getByRole("list", { name: "Available plots" }).count()) > 0) {
        found = true;
        break;
      }
    }
    test.skip(!found, "No project on this database has an available plot.");
    await dlg.getByRole("list", { name: "Available plots" }).getByRole("button").first().click();

    // Customer: new customer — the same details as the Customers form, but NO Customer Source field.
    await expect(dlg.getByText(/customer source/i)).toHaveCount(0);
    const customer = tag("Buyer");
    await dlg.locator("#af-c-name").fill(customer);
    await typeAndBlur(page, "#af-c-phone", "12345");
    await expect(dlg.getByText(/valid 10-digit mobile/)).toBeVisible();
    await typeAndBlur(page, "#af-c-aadhaar", "111122223333");
    await expect(dlg.getByText(/valid 12-digit Aadhaar/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await shot(page, "customer-fields-invalid");
    await typeAndBlur(page, "#af-c-phone", mobile());
    await typeAndBlur(page, "#af-c-email", `zz.uat.buyer.${Date.now()}@example.com`);
    await typeAndBlur(page, "#af-c-aadhaar", VALID.aadhaar2);
    await typeAndBlur(page, "#af-c-pan", "PQRSX6789K");

    const rate = dlg.locator("#af-rate");
    if (!(await rate.inputValue())) await rate.fill("1500");
    await dlg.locator("#af-discount").fill("0");
    await dlg.getByLabel("Full Payment").check();
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
    await shot(page, "booking-details-filled");

    await page.getByRole("button", { name: "Save" }).click();
    await page.waitForURL(/\/associates\/[0-9a-f-]{36}\?.*booking=/, { timeout: 90_000 });
    await expect(page.getByTestId("associate-created")).toContainText("The booking was confirmed");
    await shot(page, "associate-and-booking-saved");
    const bookingId = new URL(page.url()).searchParams.get("booking")!;

    await page.getByTestId("created-booking-link").click();
    await page.waitForURL(new RegExp(`/bookings/${bookingId}`));
    await expect(page.getByText(customer).first()).toBeVisible();
    await expect(page.getByText(name).first()).toBeVisible(); // selling associate
    await expect(page.getByText(/Booked/).first()).toBeVisible();
    await shot(page, "booking-detail-seller-and-customer");

    // The customer was created without a source and shows as an associate referral.
    const custLink = page.getByRole("link", { name: customer }).first();
    if (await custLink.count()) {
      await custLink.click();
      await page.waitForURL(/\/customers\/[0-9a-f-]{36}/);
      await expect(page.getByText("Associate referral")).toBeVisible();
      await expect(page.getByText("XXXX XXXX 2102")).toBeVisible();
      await shot(page, "customer-no-source-associate-referral");
      saveState({ customerId: page.url().match(/customers\/([0-9a-f-]{36})/)![1] });
    }
    saveState({ bookingId, bookingCustomerName: customer });
  });
});
