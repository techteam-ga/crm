import { expect, test } from "@playwright/test";

/** Cancellation + refund-payment UI (Week 3 / 3D-B..D) against dev-preview fixtures. API calls are intercepted — nothing real is written. */
type Seen = { url: string; body: Record<string, unknown> | undefined };
const ok = (data: unknown) => ({
  status: 200,
  contentType: "application/json",
  body: JSON.stringify({ data }),
});
async function capture(
  page: import("@playwright/test").Page,
  pattern: string,
  seen: Seen[],
  status = 200,
  payload: unknown = { id: "case-1" },
) {
  await page.route(pattern, (route) => {
    seen.push({
      url: `${route.request().method()} ${new URL(route.request().url()).pathname}`,
      body: route.request().postData() ? JSON.parse(route.request().postData()!) : undefined,
    });
    return route.fulfill(
      status === 200
        ? ok(payload)
        : {
            status,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: "x", message: "Refused by the server." } }),
          },
    );
  });
}
const NO_FAKE_UI = /Paid Refund|Refund paid|gateway refund|razorpay|outstanding|penalt/i;

test.describe("list", () => {
  test("shows the case states and no refund-payment wording", async ({ page }) => {
    await page.goto("/dev-preview/cancellations");
    await expect(page.getByRole("heading", { name: "Cancellations", level: 1 })).toBeVisible();
    await expect(page.getByRole("table")).toBeVisible();
    expect(await page.locator("main").innerText()).not.toMatch(NO_FAKE_UI);
  });
  test("empty and read-only variants render", async ({ page }) => {
    await page.goto("/dev-preview/cancellations-empty");
    await expect(page.getByRole("heading", { name: "Cancellations", level: 1 })).toBeVisible();
    await page.goto("/dev-preview/cancellations-readonly");
    await expect(page.getByRole("heading", { name: "Cancellations", level: 1 })).toBeVisible();
  });
  test("no horizontal page scroll at 375 / 768 / 1280", async ({ page }) => {
    for (const w of [375, 768, 1280]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto("/dev-preview/cancellations");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    }
  });
});

test.describe("detail by state", () => {
  test("AWAITING: Approve and Withdraw offered, no Cancel & Release", async ({ page }) => {
    await page.goto("/dev-preview/cancellation-awaiting");
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Cancel & Release/ })).toHaveCount(0);
    await expect(page.getByTestId("refund-amount")).toContainText("₹");
  });
  test("ON HOLD: manual-review explanation, refund shown as On hold, ONLY Withdraw (no Approve, no Cancel & Release)", async ({
    page,
  }) => {
    await page.goto("/dev-preview/cancellation-hold");
    await expect(page.getByTestId("refund-amount")).toHaveText("On hold");
    await expect(page.getByTestId("hold-reason")).toContainText("more than the amount paid");
    await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Cancel & Release/ })).toHaveCount(0);
  });
  test("APPROVED: Cancel & Release and Withdraw; no Approve", async ({ page }) => {
    await page.goto("/dev-preview/cancellation-approved");
    await expect(page.getByRole("button", { name: /Cancel & Release/ })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  });
  test("a created / pending online payment DISABLES Cancel & Release and explains why", async ({
    page,
  }) => {
    await page.goto("/dev-preview/cancellation-blocked");
    await expect(page.getByTestId("gateway-block")).toContainText("blocked");
    await expect(page.getByRole("button", { name: /Cancel & Release/ })).toBeDisabled();
  });
  test("NEEDS REVIEW DISABLES Cancel & Release and says it cannot be executed until the gateway transaction is reconciled; nothing was posted", async ({
    page,
  }) => {
    await page.goto("/dev-preview/cancellation-review");
    await expect(page.getByTestId("gateway-review")).toContainText("needs review");
    await expect(page.getByTestId("gateway-review")).toContainText("nothing was posted");
    await expect(page.getByTestId("gateway-review")).toContainText(
      "cannot be executed until the gateway transaction is reconciled",
    );
    await expect(page.getByRole("button", { name: /Cancel & Release/ })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeEnabled();
  });
  for (const s of ["completed", "withdrawn", "readonly"] as const)
    test(`${s.toUpperCase()}: terminal / read-only view offers no state-changing action`, async ({
      page,
    }) => {
      await page.goto(`/dev-preview/cancellation-${s}`);
      await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
      if (s !== "readonly")
        await expect(page.getByRole("button", { name: /Cancel & Release|Withdraw/ })).toHaveCount(
          0,
        );
      expect(await page.locator("main").innerText()).not.toMatch(NO_FAKE_UI);
    });
  test("RED-origin and RESERVED variants render", async ({ page }) => {
    for (const s of ["red", "reserved"]) {
      await page.goto(`/dev-preview/cancellation-${s}`);
      await expect(page.getByTestId("refund-amount")).toBeVisible();
    }
  });
});

test.describe("actions call the server and nothing else", () => {
  test("Approve posts to /approve", async ({ page }) => {
    const seen: Seen[] = [];
    await capture(page, "**/api/v1/cancellations/**", seen);
    await page.goto("/dev-preview/cancellation-awaiting");
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await page.getByRole("button", { name: "Confirm approval" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0].url).toMatch(/^POST \/api\/v1\/cancellations\/.+\/approve$/);
  });
  test("Withdraw needs a reason before it can be sent", async ({ page }) => {
    const seen: Seen[] = [];
    await capture(page, "**/api/v1/cancellations/**", seen);
    await page.goto("/dev-preview/cancellation-approved");
    await page.getByRole("button", { name: "Withdraw", exact: true }).click();
    const d = page.getByRole("dialog");
    await expect(d.getByRole("button", { name: /Withdraw/ }).last()).toBeDisabled();
    await d.getByRole("textbox").fill("Amounts were wrong");
    await d
      .getByRole("button", { name: /Withdraw/ })
      .last()
      .click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0].url).toMatch(/\/withdraw$/);
    expect(seen[0].body).toEqual({ reason: "Amounts were wrong" });
  });
  test("Cancel & Release asks for confirmation, warns that no refund is paid, then posts to /execute", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await capture(page, "**/api/v1/cancellations/**", seen);
    await page.goto("/dev-preview/cancellation-approved");
    await page.getByRole("button", { name: /Cancel & Release/ }).click();
    await expect(page.getByRole("dialog")).toContainText("No refund is paid by this action");
    expect(seen).toHaveLength(0);
    await page.getByRole("button", { name: "Cancel booking and release plot" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0].url).toMatch(/\/execute$/);
  });
  test("a server refusal is shown and the dialog stays open", async ({ page }) => {
    const seen: Seen[] = [];
    await capture(page, "**/api/v1/cancellations/**", seen, 409);
    await page.goto("/dev-preview/cancellation-approved");
    await page.getByRole("button", { name: /Cancel & Release/ }).click();
    await page.getByRole("button", { name: "Cancel booking and release plot" }).click();
    await expect(page.getByRole("dialog")).toContainText("Refused by the server.");
  });
});

test.describe("open form", () => {
  test("pick state, calculation form, existing-case and gateway notices render", async ({
    page,
  }) => {
    await page.goto("/dev-preview/cancellation-new-pick");
    await expect(page.getByLabel("Booking", { exact: true })).toBeVisible();
    await page.goto("/dev-preview/cancellation-new");
    await expect(page.getByLabel("Reason for cancellation (required)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Calculate and open case" })).toBeDisabled();
    await page.goto("/dev-preview/cancellation-new-open-case");
    await expect(page.locator("main")).toContainText(/open case|already/i);
    await page.goto("/dev-preview/cancellation-new-gateway");
    await expect(page.locator("main")).toContainText(/online payment/i);
  });
  test("submits typed amounts exactly (no rounding, no GST calculation) with an idempotency key", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await capture(page, "**/api/v1/cancellations", seen);
    await page.goto("/dev-preview/cancellation-new");
    await page.getByLabel("Reason for cancellation (required)").fill("Customer withdrew");
    await page.getByLabel("Amount (₹)").first().fill("1000.50");
    await page.getByLabel("Reason (required if the amount is above 0)").fill("Agreed commission");
    await page.getByRole("button", { name: "Add fee" }).click();
    await page.getByLabel("Fee 1 amount (₹)").fill("250");
    await page.getByLabel("Description (required)").fill("Stamp duty");
    await page.getByRole("button", { name: "Calculate and open case" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0].url).toBe("POST /api/v1/cancellations");
    expect(seen[0].body).toMatchObject({
      reason: "Customer withdrew",
      commissionAmount: 1000.5,
      commissionReason: "Agreed commission",
      gstApplicable: false,
      gstAmount: 0,
      governmentFees: [{ amount: 250, description: "Stamp duty", reference: null }],
      otherDeductions: [],
    });
    expect(String(seen[0].body?.idempotencyKey)).toMatch(/^[0-9a-f-]{36}$/);
  });
});

test.describe("EMI after cancellation and Red approvals", () => {
  test("a cancelled booking's EMI shows Closed instalments with no overdue wording and no Record action", async ({
    page,
  }) => {
    await page.goto("/dev-preview/booking-detail-emi-cancelled");
    await expect(page.locator("main")).toContainText("Closed");
    expect(await page.locator("main").innerText()).not.toMatch(/outstanding|penalt/i);
    await expect(page.getByRole("link", { name: /Record/ })).toHaveCount(0);
  });
  test("Red approvals: a superseded request links to its cancellation case", async ({ page }) => {
    await page.goto("/dev-preview/red-approvals-cancellation");
    await expect(page.getByRole("heading", { name: "Red approvals", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /case/i }).first()).toBeVisible();
  });
});

test.describe("refund payments (3D-D)", () => {
  const val = (page: import("@playwright/test").Page, id: string) => page.getByTestId(id);
  test("completed, nothing paid yet: approved / refunded / remaining / status, empty history, Record refund payment offered", async ({
    page,
  }) => {
    await page.goto("/dev-preview/cancellation-refund-none");
    await expect(val(page, "refund-approved")).toContainText("1,15,300.25");
    await expect(val(page, "refund-refunded")).toContainText("0.00");
    await expect(val(page, "refund-remaining")).toContainText("1,15,300.25");
    await expect(val(page, "refund-status")).toContainText("Not started");
    await expect(val(page, "refund-empty")).toBeVisible();
    await expect(page.getByRole("button", { name: "Record refund payment" })).toBeVisible();
    expect(await page.locator("main").innerText()).not.toMatch(NO_FAKE_UI);
  });
  test("partially paid: two parts in the history, remaining shown, control still offered", async ({
    page,
  }) => {
    await page.goto("/dev-preview/cancellation-refund-partial");
    await expect(val(page, "refund-refunded")).toContainText("65,300.25");
    await expect(val(page, "refund-remaining")).toContainText("50,000.00");
    await expect(val(page, "refund-status")).toContainText("Partially paid");
    await expect(
      page.getByRole("table", { name: "Refund payment history" }).locator("tbody tr"),
    ).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Record refund payment" })).toBeVisible();
  });
  test("paid in full: remaining 0.00, status Paid, NO payment control", async ({ page }) => {
    await page.goto("/dev-preview/cancellation-refund-paid");
    await expect(val(page, "refund-remaining")).toContainText("0.00");
    await expect(val(page, "refund-status")).toContainText("Paid");
    await expect(page.getByRole("button", { name: "Record refund payment" })).toHaveCount(0);
  });
  test("approved refund 0.00: shown as fully satisfied, no history table, no payment action", async ({
    page,
  }) => {
    await page.goto("/dev-preview/cancellation-refund-zero");
    await expect(val(page, "refund-status")).toContainText("No refund due");
    await expect(val(page, "refund-zero")).toContainText("already fully satisfied");
    await expect(page.getByRole("button", { name: "Record refund payment" })).toHaveCount(0);
    await expect(page.getByRole("table", { name: "Refund payment history" })).toHaveCount(0);
  });
  test("a role that may NOT record refunds sees the figures and history but no mutation control", async ({
    page,
  }) => {
    await page.goto("/dev-preview/cancellation-refund-readonly");
    await expect(val(page, "refund-remaining")).toContainText("50,000.00");
    await expect(page.getByRole("button", { name: "Record refund payment" })).toHaveCount(0);
    await expect(val(page, "refund-no-control")).toContainText(
      "Only the Super Admin and roles allowed to record refunds",
    );
  });
  test("only COMPLETED cases show a refund section", async ({ page }) => {
    for (const s of ["awaiting", "approved", "hold", "withdrawn"]) {
      await page.goto(`/dev-preview/cancellation-${s}`);
      await expect(page.getByTestId("refund-approved")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Record refund payment" })).toHaveCount(0);
    }
  });
  test("the dialog validates before sending: empty, zero and above-remaining amounts keep Record payment disabled", async ({
    page,
  }) => {
    await page.goto("/dev-preview/cancellation-refund-partial");
    await page.getByRole("button", { name: "Record refund payment" }).click();
    const d = page.getByRole("dialog");
    const go = d.getByRole("button", { name: "Record payment" });
    await expect(go).toBeDisabled();
    for (const v of ["0", "50000.01", "abc"]) {
      await d.getByLabel("Amount (₹)").fill(v);
      await expect(go, v).toBeDisabled();
    }
    // the box is sanitised as typed: a sign cannot be entered and a 3rd decimal is dropped
    await d.getByLabel("Amount (₹)").fill("-5");
    await expect(d.getByLabel("Amount (₹)")).toHaveValue("5");
    await d.getByLabel("Amount (₹)").fill("10.005");
    await expect(d.getByLabel("Amount (₹)")).toHaveValue("10.00");
    await d.getByLabel("Amount (₹)").fill("50000");
    await expect(go).toBeEnabled();
  });
  test("posts exactly the typed amount (never rounded) to /refunds with an idempotency key", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await capture(page, "**/api/v1/cancellations/**/refunds", seen);
    await page.goto("/dev-preview/cancellation-refund-partial");
    await page.getByRole("button", { name: "Record refund payment" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Amount (₹)").fill("1234.50");
    await d.getByLabel("Reference (optional)").fill("UTR-ZZ-9");
    await d.getByRole("button", { name: "Record payment" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0].url).toMatch(/^POST \/api\/v1\/cancellations\/.+\/refunds$/);
    expect(seen[0].body).toMatchObject({ amount: 1234.5, reference: "UTR-ZZ-9" });
    expect(String(seen[0].body?.paidOn)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(String(seen[0].body?.idempotencyKey)).toMatch(/^[0-9a-f-]{36}$/);
  });
  test("a retry of the SAME entry after a server error reuses the same idempotency key; a changed entry gets a new one", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    let n = 0;
    await page.route("**/api/v1/cancellations/**/refunds", (route) => {
      seen.push({ url: route.request().method(), body: JSON.parse(route.request().postData()!) });
      return ++n < 3
        ? route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: "x", message: "Try again." } }),
          })
        : route.fulfill(ok({ id: "rp9", replayed: false }));
    });
    await page.goto("/dev-preview/cancellation-refund-partial");
    await page.getByRole("button", { name: "Record refund payment" }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Amount (₹)").fill("100");
    await d.getByRole("button", { name: "Record payment" }).click();
    await expect(d).toContainText("Try again.");
    await d.getByRole("button", { name: "Record payment" }).click();
    await expect.poll(() => seen.length).toBe(2);
    expect(seen[1].body?.idempotencyKey).toBe(seen[0].body?.idempotencyKey);
    await d.getByLabel("Amount (₹)").fill("101");
    await d.getByRole("button", { name: "Record payment" }).click();
    await expect.poll(() => seen.length).toBe(3);
    expect(seen[2].body?.idempotencyKey).not.toBe(seen[0].body?.idempotencyKey);
  });
  for (const [status, code, message] of [
    [403, "FORBIDDEN", "You do not have permission to do that."],
    [409, "CONFLICT", "refund payments can only be recorded for a completed cancellation case"],
    [422, "VALIDATION", "the amount is more than the remaining refund (remaining 50000.00)"],
  ] as const)
    test(`a ${status} refusal is shown in the dialog and the dialog stays open`, async ({
      page,
    }) => {
      await page.route("**/api/v1/cancellations/**/refunds", (route) =>
        route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify({ error: { code, message } }),
        }),
      );
      await page.goto("/dev-preview/cancellation-refund-partial");
      await page.getByRole("button", { name: "Record refund payment" }).click();
      const d = page.getByRole("dialog");
      await d.getByLabel("Amount (₹)").fill("10");
      await d.getByRole("button", { name: "Record payment" }).click();
      await expect(d).toContainText(message);
    });
  test("no horizontal page scroll at 375 / 768 / 1280 (refund card, table and dialog)", async ({
    page,
  }) => {
    for (const w of [375, 768, 1280]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.goto("/dev-preview/cancellation-refund-partial");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.getByRole("button", { name: "Record refund payment" }).click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    }
  });
});
