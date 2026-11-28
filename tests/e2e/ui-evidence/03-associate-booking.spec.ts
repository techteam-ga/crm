import { expect, test, type Page } from "@playwright/test";
import { checkField, mockApi, MSG, shots, VALID } from "./ui";

const ASSOC = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CUST = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const BOOK = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PLOTS = [
  { id: "p0000001-0000-4000-8000-000000000001", plotNo: "A-01", size: "30x40", area: 1200, rate: 1500, facing: "East", isCorner: false, premium: null },
  { id: "p0000001-0000-4000-8000-000000000002", plotNo: "A-02", size: "30x50", area: 1500, rate: 1450, facing: "North", isCorner: true, premium: null },
];

async function fillAssociate(page: Page) {
  await page.goto("/dev-preview/associates?new=1");
  const dlg = page.getByRole("dialog", { name: "Add associate" });
  await dlg.locator("#af-name").fill("Ravi Seller");
  await dlg.locator("#af-rank").selectOption({ index: 1 });
  await dlg.locator("#af-profession").selectOption("Real-estate agent");
  return dlg;
}

test.describe("Fix 6 — booking details while adding an associate", () => {
  test("project → plot → new customer (validated, NO Customer Source) → rate / plan → associate + customer + booking", async ({
    page,
  }, info) => {
    const shot = shots("03-associate-with-booking", info);
    await mockApi(page, "**/api/v1/bookings/available-plots**", () => ({ data: { plots: PLOTS } }));
    const dlg = await fillAssociate(page);
    await page.getByTestId("toggle-booking").click();
    await expect(dlg.getByRole("list", { name: "Available plots" })).toBeVisible();
    await shot(page, "booking-section-open-plots-loaded");
    await dlg.getByRole("button", { name: /A-02/ }).click();
    await expect(dlg.locator("#af-rate")).toHaveValue("1450"); // prefilled from the plot

    // Customer details like the Customers form — but no Customer Source
    await expect(dlg.getByText(/customer source/i)).toHaveCount(0);
    await dlg.locator("#af-c-name").fill("Sunita Buyer");
    await checkField(dlg, "af-c-phone", [{ type: "55555", expectValue: "55555", error: MSG.mobile }]);
    await checkField(dlg, "af-c-email", [{ type: "sunita@", error: MSG.email }]);
    await checkField(dlg, "af-c-aadhaar", [{ type: "111122223333", error: MSG.aadhaar }]);
    await checkField(dlg, "af-c-pan", [{ type: "PAN123", expectValue: "PAN123", error: MSG.pan }]);
    // price fields: letters never enter, 3 decimals refused
    await dlg.locator("#af-discount").fill("");
    await dlg.locator("#af-discount").pressSequentially("10.505abc");
    await expect(dlg.locator("#af-discount")).toHaveValue("10.505");
    await expect(dlg.getByText("Enter 0 or more, up to 2 decimals.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await shot(page, "customer-and-price-invalid");

    await checkField(dlg, "af-c-phone", [{ type: "9123456780", error: null }]);
    await checkField(dlg, "af-c-email", [{ type: "sunita@example.com", error: null }]);
    await checkField(dlg, "af-c-aadhaar", [{ type: VALID.aadhaar2, expectValue: "4987 6543 2102", error: null }]);
    await checkField(dlg, "af-c-pan", [{ type: "pqrsx6789k", expectValue: "PQRSX6789K", error: null }]);
    await dlg.locator("#af-discount").fill("0");
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled(); // payment plan still missing
    await dlg.getByLabel("Full Payment").check();
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
    await shot(page, "booking-details-valid");

    const assoc = await mockApi(page, "**/api/v1/associates", () => ({ status: 201, data: { id: ASSOC } }));
    const cust = await mockApi(page, "**/api/v1/customers", () => ({ status: 201, data: { id: CUST } }));
    const reserve = await mockApi(page, "**/api/v1/bookings/reserve", () => ({ status: 201, data: { id: BOOK } }));
    const confirm = await mockApi(page, `**/api/v1/bookings/${BOOK}/confirm`, () => ({ data: { id: BOOK } }));
    const nav = page.waitForRequest((r) => r.url().includes(`/associates/${ASSOC}?created=1&booking=${BOOK}`));
    await page.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => confirm.length).toBe(1);
    expect(assoc).toHaveLength(1);
    expect(cust[0]!.body).toEqual({
      name: "Sunita Buyer",
      phone: "9123456780",
      email: "sunita@example.com",
      aadhaar: "4987 6543 2102",
      pan: "PQRSX6789K",
      origin: "associate_booking",
      associateId: ASSOC,
    });
    expect(reserve[0]!.body).toEqual({ plotId: PLOTS[1]!.id, customerId: CUST, associateId: ASSOC });
    expect(confirm[0]!.body).toEqual({ rate: 1450, discount: 0, paymentPlan: "full" });
    await nav; // then the new associate's detail page opens with the booking link
  });

  test("a failed booking step keeps the saved associate, locks it and retries without creating anything twice", async ({
    page,
  }, info) => {
    const shot = shots("03-associate-with-booking", info);
    await mockApi(page, "**/api/v1/bookings/available-plots**", () => ({ data: { plots: PLOTS } }));
    const dlg = await fillAssociate(page);
    await page.getByTestId("toggle-booking").click();
    await dlg.getByRole("button", { name: /A-01/ }).click();
    await dlg.locator("#af-c-name").fill("Retry Buyer");
    await dlg.getByLabel("EMI").check();
    const assoc = await mockApi(page, "**/api/v1/associates", () => ({ status: 201, data: { id: ASSOC } }));
    const cust = await mockApi(page, "**/api/v1/customers", () => ({ status: 201, data: { id: CUST } }));
    const reserve = await mockApi(page, "**/api/v1/bookings/reserve", (_c, n) =>
      n === 1
        ? { status: 409, error: { code: "CONFLICT", message: "This plot is no longer available." } }
        : { status: 201, data: { id: BOOK } },
    );
    await mockApi(page, `**/api/v1/bookings/${BOOK}/confirm`, () => ({ data: { id: BOOK } }));
    await page.getByRole("button", { name: "Save" }).click();
    await expect(dlg.getByText(/The associate was saved, but the booking was not completed/)).toBeInViewport();
    await expect(dlg.locator("#af-name")).toBeDisabled();
    await expect(page.getByTestId("skip-booking")).toBeVisible();
    await shot(page, "booking-failed-associate-kept-retry-offered");
    const nav = page.waitForRequest((r) => r.url().includes(`/associates/${ASSOC}?created=1`));
    await page.getByRole("button", { name: "Save" }).click();
    await nav;
    expect(assoc).toHaveLength(1); // not created twice
    expect(cust).toHaveLength(1);
    expect(reserve).toHaveLength(2);
  });

  test("existing customer can be picked instead of a new one", async ({ page }, info) => {
    const shot = shots("03-associate-with-booking", info);
    await mockApi(page, "**/api/v1/bookings/available-plots**", () => ({ data: { plots: PLOTS } }));
    await mockApi(page, /\/api\/v1\/customers(\?.*)?$/, () => ({
      data: {
        customers: [
          { id: CUST, name: "Asha Verma", phone: "9876543210", email: "asha@example.com", sourceId: null, sourceLabel: "—", documentCount: 2, lastUploadedAt: null },
        ],
      },
    }));
    const dlg = await fillAssociate(page);
    await page.getByTestId("toggle-booking").click();
    await dlg.getByLabel("Existing customer").check();
    await dlg.getByRole("radio", { name: /Asha Verma/ }).check();
    await shot(page, "existing-customer-picked");
  });
});
