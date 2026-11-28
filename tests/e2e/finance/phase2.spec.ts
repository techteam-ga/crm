import { expect, test } from "@playwright/test";
import { applyFilter, expectNoExportButtons, rows } from "./helpers";

/**
 * Finance Phase 2 / 3 against FIXTURES (dev-preview): G5 expense edit / void, G6 outstanding + ledger balance, G7 late penalty settings,
 * G8 payment reversal, G10 booking completion, G11 notifications + bell. Fixture-driven: nothing real is read or written (not actual-account UAT).
 */

test.describe("G5 expenses: edit and void (P32)", () => {
  test("Edit opens the form, a bad amount blocks Save, a good edit is accepted", async ({ page }) => {
    await page.goto("/dev-preview/fin-expense-detail");
    await expect(page.getByText("Boundary survey")).toBeVisible();
    await page.getByTestId("expense-edit").click();
    await expect(page.getByTestId("expense-edit-form")).toBeVisible();
    await page.getByLabel("Amount (₹)").fill("12.345");
    await expect(page.getByTestId("expense-edit-save")).toBeDisabled();
    await expect(page.getByText(/at most 2 decimal places/).first()).toBeVisible();
    await page.getByLabel("Amount (₹)").fill("130000.75");
    await page.getByLabel("Description").fill("Boundary survey (revised)");
    await page.getByTestId("expense-edit-save").click();
    await expect(page.getByTestId("expense-edit-done")).toContainText("edit would be saved");
  });
  test("Void needs a reason (3+ characters), then confirms; nothing is deleted", async ({ page }) => {
    await page.goto("/dev-preview/fin-expense-detail");
    await page.getByTestId("expense-void").click();
    const confirm = page.getByTestId("expense-void-confirm");
    await expect(confirm).toBeDisabled();
    await page.getByLabel("Reason").fill("ab");
    await expect(confirm).toBeDisabled();
    await page.getByLabel("Reason").fill("Duplicate entry");
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(page.getByTestId("expense-void-done")).toBeVisible();
  });
  test("a voided expense shows the void banner and offers neither Edit nor Void", async ({ page }) => {
    await page.goto("/dev-preview/fin-expense-detail-voided");
    await expect(page.getByText("This expense was voided")).toBeVisible();
    await expect(page.getByText(/Duplicate entry/)).toBeVisible();
    await expect(page.getByTestId("expense-edit")).toHaveCount(0);
    await expect(page.getByTestId("expense-void")).toHaveCount(0);
  });
  test("buttons follow the permissions: read-only sees none; edit-only (Accounts default) sees no Void", async ({ page }) => {
    await page.goto("/dev-preview/fin-expense-detail-readonly");
    await expect(page.getByTestId("expense-edit")).toHaveCount(0);
    await expect(page.getByTestId("expense-void")).toHaveCount(0);
    await page.goto("/dev-preview/fin-expense-detail-accounts");
    await expect(page.getByTestId("expense-edit")).toBeVisible();
    await expect(page.getByTestId("expense-void")).toHaveCount(0);
  });
  test("the list has a status filter; voided rows are marked and the filter narrows to them", async ({ page }) => {
    await page.goto("/dev-preview/fin-expenses");
    await expect(rows(page)).toHaveCount(25);
    await page.getByLabel("Status").selectOption("voided");
    await applyFilter(page);
    await expect(page).toHaveURL(/status=voided/);
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(25);
    await expect(page.getByText("Voided").first()).toBeVisible();
    await page.getByLabel("Status").selectOption("active");
    await applyFilter(page);
    await expect(page.getByText("Voided", { exact: true })).toHaveCount(0);
  });
});

test.describe("G8 payment reversal", () => {
  test("Reverse payment needs a reason, then confirms", async ({ page }) => {
    await page.goto("/dev-preview/fin-payment-detail");
    await expect(page.getByText("Recorded", { exact: true })).toBeVisible();
    await page.getByTestId("payment-reverse").click();
    const confirm = page.getByTestId("payment-reverse-confirm");
    await expect(confirm).toBeDisabled();
    await page.getByLabel("Reason").fill("Cheque bounced");
    await confirm.click();
    await expect(page.getByTestId("payment-reverse-done")).toBeVisible();
  });
  test("a reversed payment shows the banner and no button; no permission / gateway payment have no button", async ({ page }) => {
    await page.goto("/dev-preview/fin-payment-detail-reversed");
    await expect(page.getByText("This payment was reversed")).toBeVisible();
    await expect(page.getByText("Reversed", { exact: true })).toBeVisible();
    await expect(page.getByTestId("payment-reverse")).toHaveCount(0);
    await page.goto("/dev-preview/fin-payment-detail-noreverse");
    await expect(page.getByTestId("payment-reverse")).toHaveCount(0);
    await page.goto("/dev-preview/fin-payment-detail-gateway");
    await expect(page.getByTestId("payment-reverse")).toHaveCount(0);
  });
});

test.describe("G6 Outstanding & Overdue (FR-ACC-008)", () => {
  const URL = "/dev-preview/fin-outstanding";
  test("totals, rows, pagination and the placeholder price-basis notice", async ({ page }) => {
    await page.goto(URL);
    await expect(page.getByRole("heading", { name: "Outstanding & Overdue", level: 1 })).toBeVisible();
    await expect(page.getByTestId("outstanding-total")).toContainText("₹");
    await expect(page.getByText(/price basis is a placeholder/i)).toBeVisible();
    await expect(rows(page).first()).toBeVisible();
    const total = Number(await page.getByTestId("outstanding-count").innerText());
    expect(total).toBeGreaterThan(25); // still-owing bookings span two pages
    await expect(page.getByText(new RegExp(`${total} bookings? · page 1 of 2`))).toBeVisible();
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(page).toHaveURL(/page=2/);
    await page.getByRole("link", { name: /Previous/ }).click();
    await expect(rows(page)).toHaveCount(25);
  });
  test("filters: project, customer, due range, overdue-only; Reset clears them", async ({ page }) => {
    await page.goto(URL);
    await page.getByLabel("Project").selectOption({ label: "Eco Vista" });
    await page.getByLabel("Customer").fill("asha");
    await applyFilter(page);
    await expect(page).toHaveURL(/q=asha/);
    const n = await rows(page).count();
    expect(n).toBeGreaterThan(0);
    for (const t of await rows(page).allInnerTexts()) expect(t).toContain("Asha Verma");
    await page.getByLabel("Show").selectOption("overdue");
    await applyFilter(page);
    await expect(page).toHaveURL(/state=overdue/);
    for (const r of await rows(page).all()) await expect(r).toHaveAttribute("data-overdue", "true");
    await page.getByLabel("Next due from").fill("2999-01-01");
    await applyFilter(page);
    await expect(page.getByText("No bookings match these filters")).toBeVisible();
    await page.getByRole("link", { name: "Reset" }).click();
    await expect(rows(page)).toHaveCount(25);
  });
  test("'All booked bookings' includes the ones with no derivable price, shown as Price not set", async ({ page }) => {
    await page.goto(`${URL}?state=all`);
    await expect(page.getByText("Price not set").first()).toBeVisible();
  });
  test("Excel / PDF buttons are hidden above the table", async ({ page }) => {
    await page.goto(`${URL}?state=overdue&q=asha`);
    await expectNoExportButtons(page);
  });
  test("empty state", async ({ page }) => {
    await page.goto("/dev-preview/fin-outstanding-empty");
    await expect(page.getByText("Nothing outstanding")).toBeVisible();
  });
  test("the ledger shows a running Balance column, entry labels and the placeholder convention (CD-19)", async ({ page }) => {
    await page.goto("/dev-preview/fin-ledger?customer=c1");
    await expect(page.getByRole("columnheader", { name: "Balance" })).toBeVisible();
    await expect(page.getByText(/Balance convention is a placeholder/)).toBeVisible();
    await expect(page.getByTestId("ledger-balance").first()).toContainText("₹");
    await expect(page.getByText("Payment reversal").first()).toBeVisible();
    await expect(page.getByText("Late penalty").first()).toBeVisible();
  });
});

test.describe("G10 Mark Registration Complete (P13)", () => {
  test("blocked while money is outstanding: disabled with the reason, and the Money card shows the figures", async ({ page }) => {
    await page.goto("/dev-preview/fin-booking-money");
    await expect(page.getByTestId("booking-money")).toBeVisible();
    await expect(page.getByTestId("booking-outstanding")).toContainText("₹600.00");
    await expect(page.getByTestId("booking-complete")).toBeDisabled();
    await expect(page.getByTestId("booking-complete-blocked")).toContainText("outstanding amount must be 0");
  });
  test("price unknown: blocked with its own reason", async ({ page }) => {
    await page.goto("/dev-preview/fin-booking-money-noprice");
    await expect(page.getByText("Price not set")).toBeVisible();
    await expect(page.getByTestId("booking-complete")).toBeDisabled();
    await expect(page.getByTestId("booking-complete-blocked")).toContainText("price is not set");
  });
  test("outstanding 0: the button is enabled and confirms through a dialog", async ({ page }) => {
    await page.goto("/dev-preview/fin-booking-money-zero");
    const btn = page.getByTestId("booking-complete");
    await expect(btn).toBeEnabled();
    await btn.click();
    await page.getByRole("button", { name: "Mark complete" }).click();
    await expect(page.getByTestId("booking-complete-done")).toBeVisible();
  });
  test("without the permission there is no button", async ({ page }) => {
    await page.goto("/dev-preview/fin-booking-money-readonly");
    await expect(page.getByTestId("booking-complete")).toHaveCount(0);
  });
});

test.describe("G7 Settings > Late Penalty (P39)", () => {
  test("OFF by default and labelled as a placeholder; enabling needs a value above 0", async ({ page }) => {
    await page.goto("/dev-preview/fin-penalty");
    await expect(page.getByText(/Placeholder rule/)).toBeVisible();
    await expect(page.getByTestId("penalty-off")).toBeVisible();
    await expect(page.getByTestId("penalty-save")).toBeDisabled();
    await page.getByTestId("penalty-enabled").check();
    await expect(page.getByTestId("penalty-off")).toHaveCount(0);
    await page.getByLabel(/Amount per late instalment/).fill("75.50");
    await expect(page.getByTestId("penalty-save")).toBeEnabled();
    await page.getByLabel("Grace days").fill("abc");
    await expect(page.getByTestId("penalty-save")).toBeDisabled();
    await page.getByLabel("Grace days").fill("5");
    await page.getByTestId("penalty-save").click();
    await expect(page.getByTestId("penalty-saved")).toBeVisible();
  });
  test("the rule changes the value label; a stored rule is shown", async ({ page }) => {
    await page.goto("/dev-preview/fin-penalty-on");
    await expect(page.getByTestId("penalty-enabled")).toBeChecked();
    await expect(page.getByLabel("Percent of the instalment (%)")).toHaveValue("2.5");
    await page.getByLabel("Rule").selectOption("flat");
    await expect(page.getByLabel(/Amount per late instalment/)).toBeVisible();
  });
  test("read-only viewers cannot change anything", async ({ page }) => {
    await page.goto("/dev-preview/fin-penalty-readonly");
    await expect(page.getByTestId("penalty-save")).toHaveCount(0);
    await expect(page.getByTestId("penalty-enabled")).toBeDisabled();
    await expect(page.getByText(/view these settings but not change/)).toBeVisible();
  });
});

test.describe("G11 Notifications (P35) + bell", () => {
  const URL = "/dev-preview/fin-notifications";
  test("the bell shows the unread count and links to the page", async ({ page }) => {
    await page.goto(URL);
    const bell = page.getByTestId("notification-bell");
    await expect(bell).toBeVisible();
    await expect(bell).toHaveAttribute("href", "/dev-preview/fin-notifications");
    const badge = Number(await page.getByTestId("notification-badge").innerText());
    expect(badge).toBeGreaterThan(0);
    await expect(page.getByTestId("unread-count")).toContainText(String(badge));
  });
  test("lists 20 per page; unread filter; unread items are marked", async ({ page }) => {
    await page.goto(URL);
    await expect(page.getByTestId("notification")).toHaveCount(20);
    await expect(page.getByText(/25 notifications · page 1 of 2/)).toBeVisible();
    await page.getByRole("link", { name: /Next/ }).click();
    await expect(page.getByTestId("notification")).toHaveCount(5);
    await page.getByRole("link", { name: "Unread", exact: true }).click();
    await expect(page).toHaveURL(/unread=true/);
    for (const li of await page.getByTestId("notification").all()) await expect(li).toHaveAttribute("data-read", "false");
  });
  test("Mark read lowers the unread count; clicking a notification reads it", async ({ page }) => {
    await page.goto(`${URL}?unread=true`);
    const before = Number(await page.getByTestId("unread-count").locator("strong").innerText());
    await page.getByTestId("mark-read").first().click();
    await expect(page.getByTestId("unread-count").locator("strong")).toHaveText(String(before - 1));
    await page.getByTestId("notification-open").first().click();
    await expect(page.getByTestId("unread-count").locator("strong")).toHaveText(String(before - 2));
  });
  test("Mark all read clears every unread item and disables the button", async ({ page }) => {
    await page.goto(URL);
    await page.getByTestId("mark-all-read").click();
    await expect(page.getByTestId("unread-count").locator("strong")).toHaveText("0");
    await expect(page.getByTestId("mark-all-read")).toBeDisabled();
    for (const li of await page.getByTestId("notification").all()) await expect(li).toHaveAttribute("data-read", "true");
  });
  test("empty state", async ({ page }) => {
    await page.goto("/dev-preview/fin-notifications-empty");
    await expect(page.getByText("No notifications yet")).toBeVisible();
    await expect(page.getByTestId("notification-badge")).toHaveCount(0);
  });
});
