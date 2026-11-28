import { expect, test, type Page } from "@playwright/test";

/** EMI mechanics UI (Week 3 / 3C) against dev-preview fixtures. API calls are intercepted — nothing real is written. */
type Seen = { url: string; body: Record<string, unknown> | undefined };
const ok = (data: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify({ data }),
});
const fail = (status: number, code: string, message: string) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify({ error: { code, message } }),
});
async function capture(
  page: Page,
  pattern: string,
  respond: (n: number) => ReturnType<typeof ok>,
  seen: Seen[],
) {
  let n = 0;
  await page.route(pattern, (route) => {
    seen.push({
      url: `${route.request().method()} ${new URL(route.request().url()).pathname}`,
      body: route.request().postData() ? JSON.parse(route.request().postData()!) : undefined,
    });
    return route.fulfill(respond(++n));
  });
}

test.describe("EMI list and colours", () => {
  test("shows every SRS colour with its meaning, the 'needs a rule' state, and no balance / price / penalty / notification text", async ({
    page,
  }) => {
    await page.goto("/dev-preview/emi");
    await expect(page.getByRole("heading", { name: "EMI tracking", level: 1 })).toBeVisible();
    for (const c of ["Green", "Orange", "Yellow", "Red"])
      await expect(page.getByRole("table").getByText(c, { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("table").getByText("Needs a rule")).toBeVisible();
    await expect(
      page.getByText(/outstanding|balance|total price|penalty|interest|notified|reminder/i),
    ).toHaveCount(0);
  });
  test("filters: colour (incl. 'Needs a rule'), project, customer; Create EMI Schedule only for emi.add", async ({
    page,
  }) => {
    await page.goto("/dev-preview/emi");
    await expect(page.getByLabel("EMI colour").locator("option")).toHaveText([
      "Any",
      "Green",
      "Orange",
      "Yellow",
      "Red",
      "Needs a rule",
    ]);
    for (const l of ["Project", "Customer"])
      await expect(page.getByLabel(l, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create EMI Schedule" })).toBeVisible();
    await page.goto("/dev-preview/emi-readonly");
    await expect(page.getByRole("link", { name: "Create EMI Schedule" })).toHaveCount(0);
    await page.goto("/dev-preview/emi-empty");
    await expect(page.getByText("No EMI schedules yet")).toBeVisible();
  });
});

test.describe("booking EMI section", () => {
  test("lists instalments with paid / remaining and the SRS instalment status; Record payment per unpaid instalment", async ({
    page,
  }) => {
    await page.goto("/dev-preview/booking-detail-emi");
    await expect(page.getByRole("heading", { name: "EMI schedule", level: 2 })).toBeVisible();
    for (const s of ["Paid", "Missed", "Partial", "Pending"])
      await expect(page.getByRole("cell", { name: s, exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /^Record/ })).toHaveCount(3); // the fully paid instalment offers none
    await expect(
      page.getByRole("link", { name: /Record payment for instalment 2/ }),
    ).toHaveAttribute("href", /instalment=i2/);
    await expect(page.getByText(/1st EMI missed/)).toBeVisible();
    await expect(page.getByText(/outstanding|balance|total price|penalty|interest/i)).toHaveCount(
      0,
    );
  });
  test("a booking without a schedule invites an authorised user to create one", async ({
    page,
  }) => {
    await page.goto("/dev-preview/booking-detail-emi-none");
    await expect(page.getByText("No schedule has been created for this booking")).toBeVisible();
    await expect(page.getByRole("link", { name: "Create schedule" })).toHaveAttribute(
      "href",
      /\/emi\/new\?booking=b3/,
    );
  });
});

test.describe("explicit schedule form", () => {
  test("every instalment is typed by the user; numbers follow row order; Save needs valid, increasing dates and amounts", async ({
    page,
  }) => {
    await page.goto("/dev-preview/emi-new");
    const save = page.getByRole("button", { name: "Save Schedule" });
    await expect(page.getByText(/cannot be edited afterwards/)).toBeVisible();
    await expect(page.getByLabel("Amount (₹)")).toHaveValue(""); // nothing prefilled or suggested
    await expect(save).toBeDisabled();
    await page.getByLabel("Due date").first().fill("2027-01-10");
    await page.getByLabel("Amount (₹)").first().fill("1000.505");
    await expect(page.getByText("Above 0, at most 2 decimals.")).toBeVisible();
    await expect(save).toBeDisabled();
    await page.getByLabel("Amount (₹)").first().fill("1000.50");
    await expect(save).toBeEnabled();
    await page.getByRole("button", { name: "Add instalment" }).click();
    await expect(page.getByText("No. 2")).toBeVisible();
    await expect(save).toBeDisabled(); // the new row is empty
    await page.getByLabel("Due date").nth(1).fill("2027-01-10"); // not after the previous
    await page.getByLabel("Amount (₹)").nth(1).fill("5");
    await expect(page.getByText("Must be after the previous due date.")).toBeVisible();
    await expect(save).toBeDisabled();
    await page.getByLabel("Due date").nth(1).fill("2027-02-10");
    await expect(save).toBeEnabled();
    await page.getByRole("button", { name: "Remove instalment 2" }).click();
    await expect(page.getByText("No. 2")).toHaveCount(0);
  });
  test("submits exactly what was typed, numbered 1..n, with the booking's customer", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await capture(
      page,
      "**/api/v1/emi/schedules",
      () => ok({ count: 2, replayed: false }, 201),
      seen,
    );
    await page.goto("/dev-preview/emi-new");
    await page.getByLabel("Due date").first().fill("2027-01-10");
    await page.getByLabel("Amount (₹)").first().fill("1000.50");
    await page.getByRole("button", { name: "Add instalment" }).click();
    await page.getByLabel("Due date").nth(1).fill("2027-02-10");
    await page.getByLabel("Amount (₹)").nth(1).fill("999.5");
    await page.getByRole("button", { name: "Save Schedule" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toEqual({
      url: "POST /api/v1/emi/schedules",
      body: {
        bookingId: "b3",
        customerId: "c1",
        instalments: [
          { seq: 1, dueDate: "2027-01-10", amount: 1000.5 },
          { seq: 2, dueDate: "2027-02-10", amount: 999.5 },
        ],
      },
    });
  });
  test("a server refusal (e.g. a schedule already exists) is shown and nothing else is sent", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await page.route("**/api/v1/emi/schedules", (route) => {
      seen.push({ url: "x", body: undefined });
      return route.fulfill(
        fail(
          409,
          "CONFLICT",
          "this booking already has an EMI schedule and amendments are not defined",
        ),
      );
    });
    await page.goto("/dev-preview/emi-new");
    await page.getByLabel("Due date").first().fill("2027-01-10");
    await page.getByLabel("Amount (₹)").first().fill("5");
    await page.getByRole("button", { name: "Save Schedule" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /.+/ })).toHaveText(
      /already has an EMI schedule/,
    );
    expect(seen).toHaveLength(1);
  });
  test("with no eligible booking there is a clear empty state", async ({ page }) => {
    await page.goto("/dev-preview/emi-new-none");
    await expect(page.getByText("No booking needs a schedule")).toBeVisible();
  });
});

test.describe("payment → instalment allocation", () => {
  test("choosing an instalment sends it explicitly; over-remaining amounts are blocked; nothing is allocated by default", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await page.route("**/api/v1/emi/schedules/b3", (route) =>
      route.fulfill(
        ok({
          instalments: [
            {
              id: "i2",
              bookingId: "b3",
              customerId: "c1",
              seq: 2,
              dueDate: "2026-09-10",
              amount: 1000.5,
              paidAmount: 400.25,
              remainingAmount: 600.25,
              status: "overdue",
              isMissed: true,
              paidOnTime: null,
            },
          ],
          health: null,
        }),
      ),
    );
    await capture(
      page,
      "**/api/v1/payments",
      () => ok({ id: "p1", replayed: false, receiptId: "rc1", receiptNo: "DEV-RCPT-000009" }, 201),
      seen,
    );
    await page.goto("/dev-preview/record-payment-instalment");
    const sel = page.getByLabel("Apply to EMI instalment (optional)");
    await expect(sel).toHaveValue("i2"); // pre-selected from the link, never inferred
    await expect(sel.locator("option")).toHaveCount(2);
    await page.getByLabel("Payment type").selectOption({ index: 1 });
    await page.getByLabel("Payment mode").selectOption({ index: 1 });
    await page.getByLabel("Amount (₹)").fill("600.26");
    await expect(page.getByText("more than this instalment still needs")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save Payment" })).toBeDisabled();
    await page.getByLabel("Amount (₹)").fill("600.25");
    await page.getByRole("button", { name: "Save Payment" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0].body).toMatchObject({ bookingId: "b3", amount: 600.25, instalmentId: "i2" });
  });
  test("a payment detail shows which instalment it was applied to", async ({ page }) => {
    await page.goto("/dev-preview/payment-detail");
    await expect(page.getByText("EMI instalment No. 2")).toBeVisible();
  });
});

test.describe("Red approvals", () => {
  test("lists cases with decision status; Approve / Reject only for pending cases and only for the authorised", async ({
    page,
  }) => {
    await page.goto("/dev-preview/red-approvals");
    await expect(page.getByRole("heading", { name: "Red approvals", level: 1 })).toBeVisible();
    for (const s of ["Pending", "Approved", "Rejected"])
      await expect(page.getByRole("table").getByText(s, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Approve/ })).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^Reject/ })).toHaveCount(1);
    await expect(page.getByText(/Approving only records the decision/)).toBeVisible();
    await expect(
      page
        .getByText(/separately by opening a cancellation case and pressing Cancel & Release/i)
        .first(),
    ).toBeVisible(); // approval only authorises; 3D-C performs it separately
    await page.goto("/dev-preview/red-approvals-readonly");
    await expect(page.getByRole("button", { name: /^Approve|^Reject/ })).toHaveCount(0);
    await page.goto("/dev-preview/red-approvals-empty");
    await expect(page.getByText("No Red cases")).toBeVisible();
  });
  test("deciding needs a remark, states that nothing is released, and calls the matching endpoint once", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await capture(
      page,
      "**/api/v1/emi/red-approvals/r1/approve",
      () => ok({ id: "r1", decision: "approved", replayed: false }),
      seen,
    );
    await page.goto("/dev-preview/red-approvals");
    await page.getByRole("button", { name: /^Approve/ }).click();
    const dialog = page.getByRole("dialog", { name: "Approve release?" });
    await expect(dialog.getByText(/plot is not released and nothing is refunded/)).toBeVisible();
    const confirm = dialog.getByRole("button", { name: "Confirm approval" });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel("Remark (required)").fill("Reviewed, release agreed");
    await confirm.click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toEqual({
      url: "POST /api/v1/emi/red-approvals/r1/approve",
      body: { remark: "Reviewed, release agreed" },
    });
  });
  test("a refusal (already decided / not allowed) is shown in the dialog", async ({ page }) => {
    await page.route("**/api/v1/emi/red-approvals/r1/reject", (route) =>
      route.fulfill(fail(409, "CONFLICT", "this request was already decided (approved)")),
    );
    await page.goto("/dev-preview/red-approvals");
    await page.getByRole("button", { name: /^Reject/ }).click();
    const dialog = page.getByRole("dialog", { name: "Reject release?" });
    await dialog.getByLabel("Remark (required)").fill("no");
    await dialog.getByRole("button", { name: "Confirm rejection" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(/already decided/);
  });
});

test.describe("3F-B schedule-derived amounts (not an outstanding balance)", () => {
  test("a booking's EMI section shows the schedule amounts with neutral labels, exactly as derived", async ({
    page,
  }) => {
    await page.goto("/dev-preview/booking-detail-emi");
    const strip = page.getByLabel("Schedule amounts");
    await expect(strip).toBeVisible();
    await expect(page.getByTestId("emi-amt-scheduled")).toHaveText("₹3,000.50");
    await expect(page.getByTestId("emi-amt-paid")).toHaveText("₹1,650.25");
    await expect(page.getByTestId("emi-amt-unpaid")).toHaveText("₹2,350.25");
    await expect(page.getByTestId("emi-amt-overdue")).toHaveText("₹600.25 (1)");
    await expect(page.getByTestId("emi-amt-next")).toHaveText("10 Dec 2026");
    for (const l of [
      "Scheduled total",
      "Paid against schedule",
      "Unpaid (schedule)",
      "Overdue",
      "Next due",
    ])
      await expect(strip.getByText(l, { exact: true })).toBeVisible();
    expect(await strip.innerText()).not.toMatch(
      /outstanding|balance|billed|pending|penalt|interest|price/i,
    );
  });
  test("existing 3C status and colour are unchanged next to the new strip", async ({ page }) => {
    await page.goto("/dev-preview/booking-detail-emi");
    for (const s of ["Paid", "Missed", "Partial", "Pending"])
      await expect(page.getByRole("cell", { name: s, exact: true }).first()).toBeVisible();
    await expect(page.getByText(/1st EMI missed/)).toBeVisible();
  });
  test("no schedule, no amounts strip", async ({ page }) => {
    await page.goto("/dev-preview/booking-detail-emi-none");
    await expect(page.getByLabel("Schedule amounts")).toHaveCount(0);
  });
  test("the EMI list shows Unpaid and Overdue (count) from 1280 px and all five amount columns at wide screens, colours unchanged", async ({
    page,
  }, info) => {
    test.skip(
      (info.project.use.viewport?.width ?? 0) < 1280,
      "the amount columns are progressively hidden on narrower screens by design",
    );
    await page.setViewportSize({ width: 1600, height: 900 }); // all five columns (2xl)
    await page.goto("/dev-preview/emi");
    for (const h of ["Scheduled", "Paid", "Unpaid", "Overdue", "Next due"])
      await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: "A-4" });
    for (const v of [
      "₹1,20,000.00",
      "₹70,000.25",
      "₹49,999.75",
      "₹10,000.00",
      "(1)",
      "10 Nov 2026",
    ])
      await expect(row.getByText(v, { exact: false }).first()).toBeVisible();
    await expect(row.getByText("Orange", { exact: true })).toBeVisible();
    await expect(page.getByRole("table").getByText("Needs a rule")).toBeVisible();
    expect(await page.locator("main").innerText()).not.toMatch(
      /outstanding|balance|billed|pending amount|penalt/i,
    );
  });
  test("at 1280 px Unpaid and Overdue are shown and the table still fits (row actions stay reachable)", async ({
    page,
  }, info) => {
    test.skip(
      (info.project.use.viewport?.width ?? 0) !== 1280,
      "checked at the 1280 px desktop project",
    );
    await page.goto("/dev-preview/emi");
    await expect(page.getByRole("columnheader", { name: "Unpaid", exact: true })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Overdue", exact: true })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Scheduled", exact: true })).toBeHidden();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
  });
  test("the due-date filter is labelled as an operational 'unpaid due' range (not the Outstanding report) and is sent through the URL (the preview page does not read it back; the real page does, see the unit test)", async ({
    page,
  }) => {
    await page.goto("/dev-preview/emi");
    await page.getByLabel("Unpaid due from").fill("2026-10-01");
    await page.getByLabel("Unpaid due to").fill("2026-12-31");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page).toHaveURL(/dueFrom=2026-10-01/);
    await expect(page).toHaveURL(/dueTo=2026-12-31/);
    expect(await page.locator("main").innerText()).not.toMatch(/outstanding/i);
  });
  test("the page has no horizontal overflow with the amount columns", async ({ page }) => {
    await page.goto("/dev-preview/emi");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
  });
});
