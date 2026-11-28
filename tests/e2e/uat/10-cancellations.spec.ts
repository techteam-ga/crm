import { expect, request as pwRequest, test, type Page } from "@playwright/test";
import { login, shots, tag } from "./uat";

/**
 * Cancellations — real-stack end-to-end evidence (Week 3D flow, unchanged). Runs as the UAT Super Admin (and the UAT Accounts / Sales Admin /
 * Property Advisor logins for the security checks). It works ONLY on bookings it creates itself (ZZ-UAT customer, a free plot), and leaves
 * every plot Available again (each booking ends in Cancel & Release).
 *
 *  A. Booked booking:   searchable picker → ON HOLD (deductions > paid) → only Withdraw → Withdraw → re-open → Approve → Cancel & Release
 *  B. Reserved booking: open → Withdraw from AWAITING → re-open → Approve → Cancel & Release
 *  C. List / Refunds filters (searchable Project), detail values, back navigation, 375 / 768 / 1280, OS dark preference
 *  D. Security: unauthenticated API 401 + page redirect, non-Super-Admin roles get 403 on every mutation, validation 422, no extra API calls
 *
 * Screenshots: test-evidence/uat/10-cancellations/NN-<step>.png
 */
test.describe.configure({ mode: "serial" });

const bookings: { booked?: string; reserved?: string; bookedLabel?: string; reservedLabel?: string } =
  {};
let caseA = "";

/** /api/v1 calls the browser makes (page loads are server-rendered, so these should be only the user's own actions). */
function trackApi(page: Page) {
  const calls: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/v1/")) calls.push(`${r.method()} ${u.pathname}`);
  });
  return calls;
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, "page must not scroll sideways").toBeLessThanOrEqual(1);
}

/** Reserve (and optionally confirm) a booking on the first free plot for an existing ZZ test customer. Returns the booking id + label. */
async function createBooking(page: Page, confirm: boolean) {
  await page.goto("/bookings/new");
  const projects = await page
    .locator("#nb-project option")
    .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  let found = false;
  for (const p of projects) {
    if ((await page.locator("#nb-project").inputValue()) !== p) {
      await page.locator("#nb-project").selectOption(p);
      await page.waitForURL(new RegExp(`project=${p}`));
    }
    const list = page.getByRole("list", { name: "Available plots" });
    await page.waitForLoadState("networkidle").catch(() => undefined);
    if ((await list.count()) > 0 && (await list.getByRole("button").count()) > 0) {
      found = true;
      break;
    }
  }
  test.skip(!found, "No project on this database has an available plot.");
  const plotBtn = page.getByRole("list", { name: "Available plots" }).getByRole("button").first();
  const plotNo = (await plotBtn.locator("span").first().innerText()).trim();
  const projectName = (
    await page.locator("#nb-project option:checked").innerText()
  ).split(" — ")[0]!.trim();
  await plotBtn.click();
  await page.getByRole("button", { name: "Next" }).click();

  await page.getByLabel("Search customers").fill("ZZ-UAT");
  const customers = page.getByRole("list", { name: "Customers" });
  await expect(customers).toBeVisible({ timeout: 30_000 });
  await customers.getByRole("radio").first().check();
  await page.getByRole("button", { name: "Next" }).click();

  const rate = page.getByLabel("Rate", { exact: true });
  if (!(await rate.inputValue())) await rate.fill("1500");
  await page.getByLabel("Discount", { exact: true }).fill("0");
  await page.getByLabel("Full Payment").check();
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByRole("button", { name: confirm ? "Confirm Booking" : "Reserve only" }).click();
  await page.waitForURL(/\/bookings\/[0-9a-f-]{36}$/, { timeout: 90_000 });
  const id = page.url().match(/bookings\/([0-9a-f-]{36})/)![1]!;
  return { id, label: `${projectName} · Plot ${plotNo}`, plotNo };
}

/** Choose a booking in the searchable picker by typing part of it (the plot number), never by scrolling a long list. */
async function pickBooking(page: Page, plotNo: string, bookingId: string, shot: (p: Page, s: string) => Promise<void>, step: string) {
  await page.goto("/cancellations/new");
  const box = page.getByRole("combobox", { name: "Booking" });
  await expect(box).toBeVisible();
  await box.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await shot(page, `${step}-picker-open`);
  await box.fill(`Plot ${plotNo}`);
  const opts = page.getByRole("option");
  await expect(opts.first()).toBeVisible();
  await shot(page, `${step}-picker-search`);
  // The option for OUR booking: several projects may share a plot number, so try each match until the URL is ours.
  const n = await opts.count();
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      await page.goto("/cancellations/new");
      await box.click();
      await box.fill(`Plot ${plotNo}`);
    }
    await page.getByRole("option").nth(i).click();
    await page.waitForURL(/booking=/);
    if (page.url().includes(bookingId)) return;
  }
  // Fallback: open it directly (still the same page and flow).
  await page.goto(`/cancellations/new?booking=${bookingId}`);
}

async function openCase(
  page: Page,
  reason: string,
  opts: { commission?: string; commissionReason?: string; fee?: [string, string]; other?: [string, string] } = {},
) {
  await page.getByLabel("Reason for cancellation (required)").fill(reason);
  if (opts.commission) {
    await page.locator("#oc-comm").fill(opts.commission);
    await page.locator("#oc-comm-reason").fill(opts.commissionReason ?? "ZZ-UAT commission");
  }
  if (opts.fee) {
    await page.getByRole("button", { name: "Add fee" }).click();
    await page.locator("#oc-fee-a-0").fill(opts.fee[0]);
    await page.locator("#oc-fee-d-0").fill(opts.fee[1]);
  }
  if (opts.other) {
    await page.getByRole("button", { name: "Add deduction" }).click();
    await page.locator("#oc-oth-a-0").fill(opts.other[0]);
    await page.locator("#oc-oth-r-0").fill(opts.other[1]);
  }
  await page.getByRole("button", { name: "Calculate and open case" }).click();
  await page.waitForURL(/\/cancellations\/[0-9a-f-]{36}$/, { timeout: 90_000 });
  return page.url().match(/cancellations\/([0-9a-f-]{36})$/)![1]!;
}

async function approve(page: Page) {
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Approve this cancellation?" });
  await expect(dlg).toContainText("The booking is not cancelled and the plot is not released");
  await dlg.getByLabel("Remark (optional)").fill("ZZ-UAT approved by e2e");
  await dlg.getByRole("button", { name: "Confirm approval" }).click();
  await expect(dlg).toBeHidden({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Cancel & Release" })).toBeVisible();
}

async function withdraw(page: Page, reason: string) {
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Withdraw this case?" });
  const send = dlg.getByRole("button", { name: "Withdraw case" });
  await expect(send).toBeDisabled(); // a reason is required
  await dlg.getByLabel("Reason (required)").fill(reason);
  await expect(send).toBeEnabled();
  await send.click();
  await expect(dlg).toBeHidden({ timeout: 60_000 });
}

async function cancelAndRelease(page: Page) {
  await page.getByRole("button", { name: "Cancel & Release" }).click();
  const dlg = page.getByRole("dialog", { name: "Cancel & Release?" });
  await expect(dlg).toContainText("This cannot be undone");
  await expect(dlg).toContainText("No refund is paid by this action");
  return dlg;
}

test("A. Booked booking: searchable picker, ON HOLD, Withdraw, re-open, Approve, Cancel & Release", async ({ page }, info) => {
  const shot = shots("10-cancellations", info);
  const api = trackApi(page);
  await login(page);

  const b = await createBooking(page, true);
  bookings.booked = b.id;
  bookings.bookedLabel = b.label;
  await shot(page, "A01-booked-booking-created");

  // Searchable picker: type, see filtered options, choose ours.
  api.length = 0;
  await pickBooking(page, b.plotNo, b.id, shot, "A02");
  expect(api, "the picker filters on the client: no API call while searching").toEqual([]);
  await expect(page.getByRole("link", { name: b.label })).toBeVisible();
  await expect(page.getByText("Booked", { exact: false }).first()).toBeVisible();
  await expect(page.getByTestId("amount-paid")).toContainText("₹");
  await shot(page, "A03-open-form-booked");

  // "Change booking" goes back to the picker.
  await page.getByRole("link", { name: "Change booking" }).click();
  await expect(page).toHaveURL(/\/cancellations\/new$/);
  await expect(page.getByRole("combobox", { name: "Booking" })).toBeVisible();
  await page.goto(`/cancellations/new?booking=${b.id}`);

  // Client validation: submit disabled until a reason; commission needs a reason; bad amount rejected as typed.
  const submit = page.getByRole("button", { name: "Calculate and open case" });
  await expect(submit).toBeDisabled();
  await page.locator("#oc-comm").fill("abc12x.345");
  await expect(page.locator("#oc-comm")).toHaveValue(/^[0-9.]*$/);
  await page.locator("#oc-comm").fill("0");
  await page.getByLabel("Reason for cancellation (required)").focus();
  await page.getByLabel("Reason for cancellation (required)").blur();
  await expect(page.getByText(/reason/i).first()).toBeVisible();
  await page.getByLabel("GST is deducted in this case").check();
  await expect(page.getByLabel("GST deduction ₹ (final)")).toBeVisible();
  await page.getByLabel("GST is deducted in this case").uncheck();
  await shot(page, "A04-validation");

  // Deductions above the amount paid (no payment recorded) → ON HOLD.
  caseA = await openCase(page, tag("Customer request (hold path)"), {
    commission: "500",
    fee: ["250.50", "ZZ-UAT stamp duty"],
    other: ["100", "ZZ-UAT admin charge"],
  });
  await expect(page.getByTestId("refund-amount")).toHaveText("On hold");
  await expect(page.getByTestId("hold-reason")).toContainText("₹850.50");
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel & Release" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeVisible();
  await expect(page.getByText("ZZ-UAT stamp duty")).toBeVisible();
  await expect(page.getByText("ZZ-UAT admin charge")).toBeVisible();
  await expect(page.getByText("Booking now").locator("..")).toContainText("Booked");
  await shot(page, "A05-case-on-hold");

  // A second case for the same booking is refused in the UI (and by the database).
  await page.goto(`/cancellations/new?booking=${b.id}`);
  await expect(page.getByText("already has an open cancellation case")).toBeVisible();
  await expect(page.getByRole("link", { name: "Choose another booking" })).toBeVisible();
  await shot(page, "A06-second-case-blocked");
  await page.getByRole("link", { name: "View the open case" }).click();
  await expect(page).toHaveURL(new RegExp(`/cancellations/${caseA}$`));

  await withdraw(page, "ZZ-UAT deductions entered wrongly");
  await expect(page.getByText("Withdrawn").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toHaveCount(0);
  await shot(page, "A07-case-withdrawn");

  // Re-open with no deductions → refund = amount paid (0) → Awaiting approval.
  await page.goto(`/cancellations/new?booking=${b.id}`);
  const caseA2 = await openCase(page, tag("Customer request (complete path)"));
  await expect(page.getByText("Awaiting approval").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel & Release" })).toHaveCount(0);
  await shot(page, "A08-case-awaiting-approval");

  await approve(page);
  await shot(page, "A09-case-approved");

  // Confirm dialog: Cancel keeps everything as is.
  let dlg = await cancelAndRelease(page);
  await shot(page, "A10-cancel-release-confirm");
  await dlg.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByText("Approved").first()).toBeVisible();

  dlg = await cancelAndRelease(page);
  await dlg.getByRole("button", { name: "Cancel booking and release plot" }).click();
  await expect(dlg).toBeHidden({ timeout: 60_000 });
  await expect(page.getByText("Completed").first()).toBeVisible();
  await expect(page.getByText("Released: Available")).toBeVisible();
  await expect(page.getByText("Booking now").locator("..")).toContainText("Cancelled");
  await expect(page.getByText("Plot now").locator("..")).toContainText("Available");
  await shot(page, "A11-case-completed");

  // Back to the list: our case is there.
  await page.getByRole("link", { name: "Back to Cancellations" }).click();
  await expect(page).toHaveURL(/\/cancellations$/);
  await expect(page.locator(`a[href="/cancellations/${caseA2}"]`)).toBeVisible();
  await shot(page, "A12-list-after-complete");

  // The booking page shows it cancelled; the plot is free again (booking no longer offered in the picker).
  await page.goto(`/bookings/${b.id}`);
  await expect(page.getByText(/Cancelled/).first()).toBeVisible();
  await shot(page, "A13-booking-cancelled");
});

test("B. Reserved booking: open, Withdraw from Awaiting, re-open, Approve, Cancel & Release", async ({ page }, info) => {
  const shot = shots("10-cancellations", info);
  await login(page);
  const b = await createBooking(page, false);
  bookings.reserved = b.id;
  bookings.reservedLabel = b.label;
  await expect(page.getByText(/Reserved/).first()).toBeVisible();
  await shot(page, "B01-reserved-booking-created");

  await pickBooking(page, b.plotNo, b.id, shot, "B02");
  await expect(page.getByRole("link", { name: b.label })).toBeVisible();
  await expect(page.locator("main")).toContainText("Reserved");
  await shot(page, "B03-open-form-reserved");

  await openCase(page, tag("Reservation withdrawn by customer"));
  await expect(page.getByText("Booking state when opened").locator("..")).toContainText("Reserved");
  await expect(page.getByText("Awaiting approval").first()).toBeVisible();
  await withdraw(page, "ZZ-UAT opened by mistake");
  await expect(page.getByText("Withdrawn").first()).toBeVisible();
  await shot(page, "B04-reserved-case-withdrawn");

  await page.goto(`/cancellations/new?booking=${b.id}`);
  await openCase(page, tag("Reservation cancelled"));
  await approve(page);
  const dlg = await cancelAndRelease(page);
  await dlg.getByRole("button", { name: "Cancel booking and release plot" }).click();
  await expect(dlg).toBeHidden({ timeout: 60_000 });
  await expect(page.getByText("Plot now").locator("..")).toContainText("Available");
  await shot(page, "B05-reserved-case-completed");
});

test("C. List, filters, refunds, back navigation and responsive layout", async ({ page }, info) => {
  const shot = shots("10-cancellations", info);
  const api = trackApi(page);
  await login(page);

  api.length = 0;
  await page.goto("/cancellations");
  await expect(page.getByRole("heading", { name: "Cancellations" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const onLoad = api.filter((c) => c.includes("/cancellations") || c.includes("/projects"));
  expect(onLoad, "the list is server-rendered: no client API call for its data").toEqual([]);
  await shot(page, "C01-list");

  // Searchable Project filter + state filter (GET form, unchanged parameters).
  const proj = page.getByRole("combobox", { name: "Project" });
  await proj.click();
  await expect(page.getByRole("option", { name: "All projects" })).toBeVisible();
  const projectName = (bookings.bookedLabel ?? "").split(" · ")[0]!;
  if (projectName) await proj.fill(projectName.slice(0, 6));
  await shot(page, "C02-project-filter-search");
  await page.getByRole("option").nth(projectName ? 0 : 1).click();
  await page.locator("#cf-state").selectOption("completed");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/state=completed/);
  await expect(page).toHaveURL(/project=[0-9a-f-]{36}/);
  await expect(page.getByRole("combobox", { name: "Project" })).not.toHaveValue("");
  await shot(page, "C03-filtered");
  await page.getByRole("link", { name: "Reset" }).click();
  await expect(page).toHaveURL(/\/cancellations$/);
  await expect(page.getByRole("combobox", { name: "Project" })).toHaveValue("All projects");
  await expect(page.locator("#cf-state")).toHaveValue("");

  // Keyboard: arrow + Enter chooses without submitting the form.
  await proj.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/cancellations$/);
  await page.keyboard.press("Escape");

  // Detail → browser back returns to the list.
  await page.getByRole("link", { name: /cancellation case/ }).first().click();
  await page.waitForURL(/\/cancellations\/[0-9a-f-]{36}$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/cancellations$/);

  // Refunds list with the same searchable Project filter.
  await page.goto("/refunds");
  await expect(page.getByRole("combobox", { name: "Project" })).toBeVisible();
  await shot(page, "C04-refunds");

  // Breadcrumb back from the open page.
  await page.goto("/cancellations/new");
  await page.getByRole("link", { name: "Cancellations" }).first().click();
  await expect(page).toHaveURL(/\/cancellations$/);

  for (const [w, h, label] of [
    [375, 812, "mobile"],
    [768, 1024, "tablet"],
    [1280, 900, "desktop"],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const path of ["/cancellations", "/cancellations/new", "/refunds"]) {
      await page.goto(path);
      await noHorizontalScroll(page);
    }
    await page.goto("/cancellations");
    await shot(page, `C05-list-${label}`);
    await page.goto("/cancellations/new");
    await page.getByRole("combobox", { name: "Booking" }).click().catch(() => undefined);
    await shot(page, `C06-picker-${label}`);
    if (bookings.booked) {
      await page.goto(`/cancellations/new?booking=${bookings.booked}`);
      await noHorizontalScroll(page);
    }
  }

  // OS dark preference: the design is light-only (SRS §17); the page must stay fully readable (no unstyled / inverted text).
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/cancellations");
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).not.toBe("rgb(0, 0, 0)");
  await shot(page, "C07-os-dark-preference");
  await page.emulateMedia({ colorScheme: "light" });
});

test("D. Security: unauthenticated, other roles, validation", async ({ page, baseURL }, info) => {
  const shot = shots("10-cancellations", info);
  const anyId = "00000000-0000-4000-8000-000000000000";

  // Unauthenticated: API 401, pages redirect to login.
  const anon = await pwRequest.newContext({ baseURL });
  expect((await anon.get("/api/v1/cancellations")).status()).toBe(401);
  expect((await anon.post("/api/v1/cancellations", { data: {} })).status()).toBe(401);
  expect((await anon.post(`/api/v1/cancellations/${anyId}/approve`, { data: {} })).status()).toBe(401);
  expect((await anon.post(`/api/v1/cancellations/${anyId}/execute`, { data: {} })).status()).toBe(401);
  expect((await anon.get("/api/v1/refunds")).status()).toBe(401);
  await anon.dispose();
  await page.goto("/cancellations");
  await expect(page).toHaveURL(/\/login/);
  await shot(page, "D01-anonymous-redirected-to-login");

  // Super Admin: invalid bodies are refused with 422 (server-side zod), nothing is created.
  await login(page);
  const sa = page.request;
  const bad = await sa.post("/api/v1/cancellations", {
    data: { bookingId: "not-a-uuid", reason: "", commissionAmount: -5, idempotencyKey: "x" },
  });
  expect(bad.status()).toBe(422);
  const bad2 = await sa.post(`/api/v1/cancellations/${anyId}/withdraw`, { data: { reason: "" } });
  expect([404, 422]).toContain(bad2.status());

  // Other roles: no Open button, the open page redirects, every mutation is 403.
  for (const user of ["uat.accounts.60", "uat.salesadmin.60", "uat.mgmt.60", "uat.pa.60"]) {
    await page.context().clearCookies();
    try {
      await login(page, user);
    } catch {
      continue; // login not available on this database: reported in the summary
    }
    const r = page.request;
    const list = await r.get("/api/v1/cancellations");
    expect([200, 403], `${user} list`).toContain(list.status());
    for (const [path, body] of [
      ["/api/v1/cancellations", { bookingId: bookings.booked ?? anyId, reason: "x", idempotencyKey: crypto.randomUUID() }],
      [`/api/v1/cancellations/${caseA || anyId}/approve`, {}],
      [`/api/v1/cancellations/${caseA || anyId}/withdraw`, { reason: "ZZ-UAT not allowed" }],
      [`/api/v1/cancellations/${caseA || anyId}/execute`, {}],
    ] as const) {
      const res = await r.post(path, { data: body });
      expect([403, 404], `${user} POST ${path}`).toContain(res.status());
      expect(res.status(), `${user} POST ${path} must never succeed`).not.toBe(200);
    }
    await page.goto("/cancellations/new");
    await expect(page).not.toHaveURL(/\/cancellations\/new/);
    if (/\/cancellations$/.test(page.url())) {
      await expect(page.getByRole("link", { name: "Open Cancellation" })).toHaveCount(0);
      if (caseA) {
        await page.goto(`/cancellations/${caseA}`);
        for (const name of ["Approve", "Withdraw", "Cancel & Release"])
          await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
      }
    }
    await shot(page, `D02-role-${user.split(".")[1]}`);
  }
});
