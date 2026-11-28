import { expect, test } from "@playwright/test";
import { checkField, mockApi, MSG, shots, VALID } from "./ui";

test("Fix 3 — UTR on Record Payment: junk stripped, short / long refused, valid UTR sent upper-cased", async ({
  page,
}, info) => {
  const shot = shots("06-utr-validation", info);
  await page.goto("/dev-preview/record-payment");
  await expect(page.getByText("UTR / Transaction reference (optional)")).toBeVisible();
  await shot(page, "record-payment-form");
  const sel = async (id: string) => {
    const s = page.locator(`#${id}`);
    if ((await s.count()) && !(await s.inputValue())) await s.selectOption({ index: 1 });
  };
  await sel("rp-booking");
  await sel("rp-type");
  await sel("rp-mode");
  const amount = page.locator("#rp-amount");
  await amount.pressSequentially("1,500.50abc");
  await expect(amount).toHaveValue("1500.50");
  const save = page.getByRole("button", { name: "Save Payment" });
  await expect(save).toBeEnabled(); // UTR is optional

  await checkField(page, "rp-ref", [
    { type: "utr-12 ab!@#", expectValue: "UTR12AB", error: MSG.utr },
    { type: "anything you like!!", expectValue: "ANYTHINGYOULIKE", error: MSG.utr }, // free text: no digits
  ]);
  await shot(page, "utr-free-text-refused");
  await checkField(page, "rp-ref", [
    { type: "<script>alert(1)</script>", expectValue: "SCRIPTALERT1SCRIPT", error: MSG.utr },
    { type: "A".repeat(30), expectValue: "A".repeat(22), error: MSG.utr }, // max 22, repeated char
    { type: "000000000000", expectValue: "000000000000", error: MSG.utr },
    { type: "12345678901", expectValue: "12345678901", error: MSG.utr }, // 11 chars
    { type: "12345", expectValue: "12345", error: MSG.utr },
  ]);
  await expect(save).toBeDisabled();
  await shot(page, "utr-too-short-save-disabled");
  await checkField(page, "rp-ref", [{ type: "utr-12 ab!@#", expectValue: "UTR12AB", error: MSG.utr }]);
  await shot(page, "utr-symbols-stripped-still-invalid");

  for (const ok of ["123456789012", VALID.utr, "HDFCR52024112112345678"])
    await checkField(page, "rp-ref", [{ type: ok.toLowerCase(), expectValue: ok, error: null }]);
  await checkField(page, "rp-ref", [{ type: VALID.utr.toLowerCase(), expectValue: VALID.utr, error: null }]);
  await expect(save).toBeEnabled();
  await shot(page, "utr-valid-16-chars");

  const calls = await mockApi(page, "**/api/v1/payments", () => ({
    status: 201,
    data: { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", replayed: false },
  }));
  await save.click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]!.body).toMatchObject({ txnRef: VALID.utr, amount: 1500.5 });
  await page.waitForURL(/\/payments\/dddddddd|\/login/);

  // Payment detail shows the UTR label
  await page.goto("/dev-preview/payment-detail");
  await expect(page.getByText("UTR / Transaction reference")).toBeVisible();
  await shot(page, "payment-detail-utr-label");
});
