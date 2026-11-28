import { expect, test, type Page } from "@playwright/test";

/** Booking & reservation UI against the dev-preview fixtures (no Supabase). API calls are intercepted, never real. */
const CUSTOMERS = {
  data: {
    customers: [
      {
        id: "c1",
        name: "Asha Verma",
        phone: "98765 43210",
        email: null,
        sourceId: "s",
        sourceLabel: "Website",
        documentCount: 2,
        lastUploadedAt: null,
      },
      {
        id: "c2",
        name: "Meera Singh",
        phone: null,
        email: null,
        sourceId: "s",
        sourceLabel: "Reference",
        documentCount: 0,
        lastUploadedAt: null,
      },
    ],
    total: 2,
    page: 1,
    pageSize: 25,
  },
};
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

async function mockApi(
  page: Page,
  handlers: Record<string, (body: unknown) => ReturnType<typeof ok>>,
  seen: { url: string; body: unknown }[],
) {
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace("/api/v1", "");
    const body = req.postData() ? JSON.parse(req.postData()!) : undefined;
    seen.push({ url: `${req.method()} ${path}`, body });
    const h =
      handlers[`${req.method()} ${path}`] ??
      (path.startsWith("/customers") ? () => ok(CUSTOMERS.data) : undefined);
    if (!h) return route.fulfill(fail(404, "NOT_FOUND", "unexpected call"));
    return route.fulfill(h(body));
  });
}

test.describe("booking list and reservations", () => {
  test("list shows every status, the New Booking button, and only the lifecycle actions that apply", async ({
    page,
  }) => {
    await page.goto("/dev-preview/bookings");
    await expect(page.getByRole("heading", { name: "Bookings", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "New Booking" })).toBeVisible();
    for (const s of ["Reserved", "Expired", "Booked", "Released"])
      await expect(page.getByRole("table").getByText(s, { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /^Convert to Booking/ })).toHaveCount(1); // active reservation only
    await expect(page.getByRole("button", { name: /^Release Plot/ })).toHaveCount(1); // expired reservation only
  });

  test("filters: project, status, date range, Filter and Reset", async ({ page }) => {
    await page.goto("/dev-preview/bookings");
    for (const l of ["Project", "Status", "Reserved from", "Reserved to"])
      await expect(page.getByLabel(l, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Filter" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Reset" })).toBeVisible();
    await expect(page.getByLabel("Status", { exact: true }).locator("option")).toHaveText([
      "Any",
      "Reserved",
      "Expired",
      "Booked",
      "Released",
      "Cancelled",
    ]);
  });

  test("Reservations tab only offers reservation statuses", async ({ page }) => {
    await page.goto("/dev-preview/reservations");
    await expect(page.getByRole("heading", { name: "Reservations", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Status", { exact: true }).locator("option")).toHaveText([
      "Any",
      "Reserved",
      "Expired",
    ]);
    await expect(page.getByText("Booked", { exact: true })).toHaveCount(0);
  });

  test("empty state invites the first booking", async ({ page }) => {
    await page.goto("/dev-preview/bookings-empty");
    await expect(page.getByText("No bookings yet")).toBeVisible();
  });

  test("a viewer without Add/Edit sees no New Booking, Convert or Release controls", async ({
    page,
  }) => {
    await page.goto("/dev-preview/bookings-readonly");
    await expect(page.getByRole("link", { name: "New Booking" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Convert to Booking/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Release Plot/ })).toHaveCount(0);
    await expect(page.getByText(/not visible/i).first()).toBeAttached(); // a hidden customer fails closed
  });

  test("Release asks for confirmation, then calls the release endpoint; a server refusal is shown", async ({
    page,
  }) => {
    const seen: { url: string; body: unknown }[] = [];
    let attempt = 0;
    await mockApi(
      page,
      {
        "POST /bookings/b2/release": () =>
          ++attempt === 1
            ? (fail(409, "CONFLICT", "This reservation has not expired yet.") as never)
            : ok({ id: "b2" }),
      },
      seen,
    );
    await page.goto("/dev-preview/reservations");
    const trigger = page.getByRole("button", { name: /^Release Plot/ });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: /Release plot A-2\?/ });
    await expect(dialog.getByText(/returns the plot to Available inventory/)).toBeVisible();
    expect(seen.filter((s) => s.url.includes("release"))).toHaveLength(0); // nothing sent before confirming
    await dialog.getByRole("button", { name: "Release plot" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(/has not expired yet/);
    await dialog.getByRole("button", { name: "Release plot" }).click();
    await expect(dialog).toBeHidden();
    expect(seen.filter((s) => s.url === "POST /bookings/b2/release")).toHaveLength(2);
  });
});

test.describe("New Booking stepper", () => {
  test("Plot → Customer → Price & plan → Review → Confirm: reserves then confirms with the entered values", async ({
    page,
  }) => {
    const seen: { url: string; body: unknown }[] = [];
    await mockApi(
      page,
      {
        "POST /bookings/reserve": () => ok({ id: "bk-1" }, 201),
        "POST /bookings/bk-1/confirm": () => ok({ id: "bk-1" }),
      },
      seen,
    );
    await page.goto("/dev-preview/new-booking");
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled(); // no plot yet
    await page.getByRole("list", { name: "Available plots" }).getByRole("button").first().click();
    await page.getByRole("button", { name: "Next", exact: true }).click();

    await expect(page.getByRole("heading", { name: /2\. Choose the customer/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
    await page.getByLabel("Meera Singh").check();
    await expect(page.getByText("No KYC")).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();

    const review = page.getByRole("button", { name: "Review" });
    await expect(review).toBeDisabled(); // plan not chosen
    await page.getByLabel("Rate").fill("2600.50");
    await page.getByLabel("Discount").fill("-5");
    await expect(page.getByText("Enter 0 or more, up to 2 decimals.")).toBeVisible();
    await expect(review).toBeDisabled();
    await page.getByLabel("Discount").fill("150");
    await page.getByLabel("Full Payment").check();
    await expect(review).toBeEnabled();
    await review.click();

    await expect(page.getByText("Confirming marks the plot")).toBeVisible();
    await page.getByRole("button", { name: "Confirm Booking" }).click();
    await expect.poll(() => seen.filter((s) => s.url.startsWith("POST /bookings")).length).toBe(2);
    const calls = seen.filter((s) => s.url.startsWith("POST /bookings"));
    expect(calls[0].url).toBe("POST /bookings/reserve");
    expect(calls[0].body).toMatchObject({ customerId: "c2" });
    expect(calls[1]).toEqual({
      url: "POST /bookings/bk-1/confirm",
      body: { rate: 2600.5, discount: 150, paymentPlan: "full" },
    });
  });

  test("Reserve only sends just the reservation", async ({ page }) => {
    const seen: { url: string; body: unknown }[] = [];
    await mockApi(page, { "POST /bookings/reserve": () => ok({ id: "bk-2" }, 201) }, seen);
    await page.goto("/dev-preview/new-booking");
    await page.getByRole("list", { name: "Available plots" }).getByRole("button").first().click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByLabel("Asha Verma").check();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByLabel("EMI", { exact: true }).check();
    await page.getByRole("button", { name: "Review" }).click();
    await page.getByRole("button", { name: "Reserve only" }).click();
    await expect.poll(() => seen.filter((s) => s.url.startsWith("POST")).length).toBe(1);
    expect(seen.find((s) => s.url.startsWith("POST"))!.url).toBe("POST /bookings/reserve");
  });

  test("a plot that was taken meanwhile shows the server's refusal and sends no confirm", async ({
    page,
  }) => {
    const seen: { url: string; body: unknown }[] = [];
    await mockApi(
      page,
      {
        "POST /bookings/reserve": () =>
          fail(409, "CONFLICT", "This plot is not available (it is reserved).") as never,
      },
      seen,
    );
    await page.goto("/dev-preview/new-booking");
    await page.getByRole("list", { name: "Available plots" }).getByRole("button").first().click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByLabel("Asha Verma").check();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByLabel("EMI", { exact: true }).check();
    await page.getByRole("button", { name: "Review" }).click();
    await page.getByRole("button", { name: "Confirm Booking" }).click();
    await expect(page.getByRole("alert").first()).toHaveText(/not available \(it is reserved\)/);
    expect(seen.filter((s) => s.url.includes("/confirm"))).toHaveLength(0);
  });

  test("if confirming fails after reserving, the reservation is kept and a retry only confirms", async ({
    page,
  }) => {
    const seen: { url: string; body: unknown }[] = [];
    let n = 0;
    await mockApi(
      page,
      {
        "POST /bookings/reserve": () => ok({ id: "bk-3" }, 201),
        "POST /bookings/bk-3/confirm": () =>
          ++n === 1
            ? (fail(422, "INVALID", "Rate and discount must be zero or more.") as never)
            : ok({ id: "bk-3" }),
      },
      seen,
    );
    await page.goto("/dev-preview/new-booking");
    await page.getByRole("list", { name: "Available plots" }).getByRole("button").first().click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByLabel("Asha Verma").check();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByLabel("EMI", { exact: true }).check();
    await page.getByRole("button", { name: "Review" }).click();
    await page.getByRole("button", { name: "Confirm Booking" }).click();
    await expect(page.getByRole("alert").first()).toHaveText(/The plot is reserved/);
    await expect(page.getByRole("button", { name: "Reserve only" })).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm Booking" }).click();
    await expect
      .poll(() => seen.filter((s) => s.url === "POST /bookings/bk-3/confirm").length)
      .toBe(2);
    expect(seen.filter((s) => s.url === "POST /bookings/reserve")).toHaveLength(1); // never reserved twice
  });

  test("Convert to booking starts at price & plan for the existing reservation and only confirms", async ({
    page,
  }) => {
    const seen: { url: string; body: unknown }[] = [];
    await mockApi(page, { "POST /bookings/b1/confirm": () => ok({ id: "b1" }) }, seen);
    await page.goto("/dev-preview/new-booking-reservation");
    await expect(
      page.getByRole("heading", { name: /3\. Rate, discount and payment plan/ }),
    ).toBeVisible();
    await expect(page.getByLabel("Rate")).toHaveValue("2500");
    await expect(page.getByRole("button", { name: "Back" })).toHaveCount(0);
    await page.getByLabel("EMI", { exact: true }).check();
    await page.getByRole("button", { name: "Review" }).click();
    await expect(page.getByRole("button", { name: "Reserve only" })).toHaveCount(0);
    await page.getByRole("button", { name: "Confirm Booking" }).click();
    await expect.poll(() => seen.filter((s) => s.url.startsWith("POST")).length).toBe(1);
    expect(seen.find((s) => s.url.startsWith("POST"))).toEqual({
      url: "POST /bookings/b1/confirm",
      body: { rate: 2500, discount: 0, paymentPlan: "emi" },
    });
  });

  test("a user who cannot view customers is told so instead of seeing an empty picker", async ({
    page,
  }) => {
    await page.goto("/dev-preview/new-booking-no-customers");
    await page.getByRole("list", { name: "Available plots" }).getByRole("button").first().click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByText(/does not include viewing customers/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  });
});

test.describe("booking details", () => {
  test("booked: shows captured rate, discount and plan, and no lifecycle action", async ({
    page,
  }) => {
    await page.goto("/dev-preview/booking-detail-booked");
    await expect(page.getByText("EMI", { exact: true })).toBeVisible();
    await expect(page.getByText("2,500")).toBeVisible();
    await expect(page.getByRole("button", { name: /Release Plot/ })).toHaveCount(0);
    await expect(page.getByText(/added in a later release/)).toBeVisible();
  });
  test("expired reservation offers Release Plot; active offers Convert", async ({ page }) => {
    await page.goto("/dev-preview/booking-detail-expired");
    await expect(page.getByRole("button", { name: /Release Plot/ })).toBeVisible();
    await page.goto("/dev-preview/booking-detail");
    await expect(page.getByRole("link", { name: /Convert to Booking/ })).toBeVisible();
  });
});

test.describe("plot integration", () => {
  test("the plot panel offers Reserve only for an Available plot, and only to holders of bookings.add", async ({
    page,
  }) => {
    await page.goto("/dev-preview/plots-layout-reserve");
    await page.getByRole("button", { name: /^Plot A-1,/ }).click(); // A-1 is Available in the fixture
    const dialog = page.getByRole("dialog", { name: "Plot A-1" });
    await expect(dialog.getByRole("link", { name: "Reserve" })).toHaveAttribute(
      "href",
      /\/bookings\/new\?project=.*&plot=/,
    );
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /Sold$/ }).first().click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Reserve" })).toHaveCount(0);
  });
  test("without bookings.add there is no Reserve link", async ({ page }) => {
    await page.goto("/dev-preview/plots-layout");
    await page.getByRole("button", { name: /^Plot A-1,/ }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Reserve" })).toHaveCount(0);
  });
});
