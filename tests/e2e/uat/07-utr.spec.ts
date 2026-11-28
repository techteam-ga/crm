import { expect, test } from "@playwright/test";
import { readState } from "./state";
import { login, shots, typeAndBlur, VALID } from "./uat";

test.describe("Fix 3 — UTR input validation on Record Payment", () => {
  test("junk is stripped or rejected, a valid UTR is saved and shown", async ({ page }, info) => {
    const shot = shots("07-utr-validation", info);
    await login(page);
    const { bookingId } = readState();
    await page.goto(bookingId ? `/payments/new?booking=${bookingId}` : "/payments/new");
    const bookingSel = page.locator("#rp-booking");
    if (await bookingSel.count()) {
      const opts = await bookingSel
        .locator("option")
        .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
      test.skip(opts.length === 0, "No confirmed booking to pay against.");
      if (!(await bookingSel.inputValue())) await bookingSel.selectOption(opts[0]!);
    }
    for (const id of ["#rp-type", "#rp-mode"]) {
      const sel = page.locator(id);
      const v = await sel
        .locator("option")
        .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
      await sel.selectOption(v[0]!);
    }
    await page.locator("#rp-amount").fill("1");
    await expect(page.getByText("UTR / Transaction reference (optional)")).toBeVisible();
    const save = page.getByRole("button", { name: "Save Payment" });

    // Symbols / spaces never enter the field; text is upper-cased.
    await typeAndBlur(page, "#rp-ref", "utr-12 ab!@#");
    await expect(page.locator("#rp-ref")).toHaveValue("UTR12AB");
    await expect(page.getByText(/Enter a valid UTR/)).toBeVisible();
    await expect(save).toBeDisabled();
    await shot(page, "utr-junk-rejected");
    // Too long is cut at 22.
    await typeAndBlur(page, "#rp-ref", "A".repeat(30));
    await expect(page.locator("#rp-ref")).toHaveValue("A".repeat(22));
    // Too short.
    await typeAndBlur(page, "#rp-ref", "12345");
    await expect(page.getByText(/Enter a valid UTR/)).toBeVisible();
    await shot(page, "utr-too-short");

    // The server rejects free text even if the browser check is bypassed.
    const api = await page.request.post("/api/v1/payments", {
      data: {
        bookingId: "11111111-1111-4111-8111-111111111111",
        customerId: "11111111-1111-4111-8111-111111111111",
        amount: 1,
        paymentTypeId: "11111111-1111-4111-8111-111111111111",
        paymentModeId: "11111111-1111-4111-8111-111111111111",
        paymentDate: "2026-11-21",
        idempotencyKey: crypto.randomUUID(),
        txnRef: "anything you like!!",
      },
    });
    expect(api.status()).toBe(422);
    expect(((await api.json()) as { error: { fields: object } }).error.fields).toHaveProperty("txnRef");

    // Valid UTR → saved → shown on the payment detail.
    await typeAndBlur(page, "#rp-ref", VALID.utr16.toLowerCase());
    await expect(page.locator("#rp-ref")).toHaveValue(VALID.utr16);
    await expect(save).toBeEnabled();
    await shot(page, "utr-valid");
    if (!bookingId) return; // never record a payment against real data
    await save.click();
    await page.waitForURL(/\/payments\/[0-9a-f-]{36}$/, { timeout: 60_000 });
    await expect(page.getByTestId("payment-utr")).toHaveText(VALID.utr16);
    await shot(page, "payment-saved-with-utr");
  });
});
