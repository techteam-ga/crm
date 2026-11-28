import { expect, test, type Page } from "@playwright/test";
import { collapseSelect, expandSelect, mockApi, MSG, shots, typeAndBlur } from "./ui";

/**
 * Cancellations (open case, approve / withdraw) and Refunds (record refund payment): every input is sanitised as typed, shows the server's message
 * once left, keeps the submit disabled while wrong, and the browser sends exactly the payload the server schema expects (asserted via mockApi).
 * Fixtures: dev-preview cancellation-new / cancellation-new-pick / cancellation-awaiting / cancellation-refund-partial (remaining ₹50,000).
 */
const msg = (scope: Page, id: string) =>
  scope.locator(`#${id}`).evaluate((el) => {
    const d = el.getAttribute("aria-describedby");
    return d ? (document.getElementById(d)?.textContent ?? "") : "";
  });

for (const vp of [
  { name: "desktop", sfx: "", size: { width: 1280, height: 900 } },
  { name: "mobile", sfx: "-mobile", size: { width: 375, height: 812 } },
]) {
  test.describe(`Cancellations & refunds (${vp.name})`, () => {
    test.use({ viewport: vp.size });

    test(`Open cancellation case${vp.sfx}`, async ({ page }, info) => {
      const shot = shots("14-cancellations-open-case", info);
      // Booking picker: searchable (82 fixture bookings). Typing narrows the list on the client — no API call is made.
      const apiCalls: string[] = [];
      page.on("request", (r) => {
        if (new URL(r.url()).pathname.startsWith("/api/v1/")) apiCalls.push(r.url());
      });
      await page.goto("/dev-preview/cancellation-new-pick");
      const pick = page.getByRole("combobox", { name: "Booking" });
      await expect(pick).toHaveValue("");
      await expect(page.getByText("82 bookings. Search by project, plot, customer name or phone.")).toBeVisible();
      await shot(page, `booking-picker-closed${vp.sfx}`);
      await pick.click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await expect(page.getByRole("option")).toHaveCount(60); // render cap
      await expect(page.getByText("Showing 60 of 82. Type to narrow the list.")).toBeVisible();
      await shot(page, `booking-picker-open${vp.sfx}`);
      // by customer name (any word order, case-insensitive)
      await pick.fill("meera");
      await expect(page.getByRole("option")).toHaveCount(1);
      await expect(page.getByRole("option").first()).toContainText("Eco Vista · Plot A-3");
      await expect(page.getByRole("option").first()).toContainText("Meera Singh · Booked");
      // by project + status words
      await pick.fill("lake reserved");
      const n = await page.getByRole("option").count();
      expect(n).toBeGreaterThan(0);
      for (const t of await page.getByRole("option").allInnerTexts()) expect(t).toMatch(/Lake View[\s\S]*Reserved/);
      // by phone (hidden keyword)
      await pick.fill("9876500009");
      await expect(page.getByRole("option")).toHaveCount(1);
      await expect(page.getByRole("option").first()).toContainText("Case already open");
      await shot(page, `booking-picker-search${vp.sfx}`);
      // nothing matches
      await pick.fill("zzzz");
      await expect(page.getByText("No booking matches this search")).toBeVisible();
      await shot(page, `booking-picker-no-match${vp.sfx}`);
      // Escape closes and clears; keyboard choose navigates to the booking
      await page.keyboard.press("Escape");
      await expect(page.getByRole("listbox")).toBeHidden();
      await pick.fill("plot b-12 ");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowUp");
      expect(apiCalls, "searching never calls the API").toEqual([]);
      const nav = page.waitForRequest((r) => r.url().includes("/cancellations/new?booking=bl11"));
      await page.keyboard.press("Enter");
      await nav;

      await page.goto("/dev-preview/cancellation-new");
      const submit = page.getByRole("button", { name: "Calculate and open case" });
      await expect(page.locator("#oc-comm")).toHaveValue("0");
      await expect(page.locator("#oc-red")).toHaveValue("");
      await expect(submit).toBeDisabled();
      await shot(page, `empty${vp.sfx}`);

      // ---- invalid ----
      await page.locator("#oc-reason").focus();
      await page.locator("#oc-reason").blur();
      await typeAndBlur(page.locator("#oc-comm"), "₹1,500.999x");
      await expect(page.locator("#oc-comm")).toHaveValue("1500.99");
      await page.locator("#oc-comm-reason").focus();
      await page.locator("#oc-comm-reason").blur();
      await page.locator("#oc-gst-on").check();
      await typeAndBlur(page.locator("#oc-gst-rate"), "180.123456");
      await expect(page.locator("#oc-gst-rate")).toHaveValue("180.1234");
      await typeAndBlur(page.locator("#oc-gst-amount"), "abc");
      await expect(page.locator("#oc-gst-amount")).toHaveValue("");
      await page.getByRole("button", { name: /Add fee/ }).click();
      await typeAndBlur(page.locator("#oc-fee-a-0"), "0");
      await page.locator("#oc-fee-d-0").focus();
      await page.locator("#oc-fee-d-0").blur();
      await typeAndBlur(page.locator("#oc-fee-r-0"), "ab");
      await page.getByRole("button", { name: /Add deduction/ }).click();
      await typeAndBlur(page.locator("#oc-oth-a-0"), "-5e");
      await expect(page.locator("#oc-oth-a-0")).toHaveValue("5");
      await page.locator("#oc-oth-r-0").focus();
      await page.locator("#oc-oth-r-0").blur();

      expect(await msg(page, "oc-reason")).toBe("Give the reason for the cancellation.");
      expect(await msg(page, "oc-comm-reason")).toBe("Give the reason for the commission deduction.");
      expect(await msg(page, "oc-gst-rate")).toBe("A rate between 0 and 100 with at most 4 decimals.");
      expect(await msg(page, "oc-fee-a-0")).toBe("Enter an amount above 0 with at most 2 decimal places.");
      expect(await msg(page, "oc-fee-d-0")).toBe("Describe the government fee.");
      expect(await msg(page, "oc-fee-r-0")).toMatch(MSG.bankRef);
      expect(await msg(page, "oc-oth-r-0")).toBe("Give the reason for the deduction.");
      await expect(page.locator("#oc-reason")).toHaveAttribute("aria-invalid", "true");
      await expect(submit).toBeDisabled();
      await shot(page, `invalid-with-errors${vp.sfx}`);

      // ---- Red EMI approval dropdown ----
      const red = page.locator("#oc-red");
      await expect(red.locator("option")).toHaveText([
        "Not from a Red EMI case",
        /^Approved .+ · Three instalments missed$/,
      ]);
      await red.selectOption("r1");
      await expandSelect(red);
      await shot(page, `red-approval-expanded${vp.sfx}`);
      await collapseSelect(red);
      await expect(red).toHaveValue("r1");

      // ---- valid ----
      await page.locator("#oc-reason").fill("Customer asked to withdraw from the purchase");
      await page.locator("#oc-comm-reason").fill("Commission already earned");
      await typeAndBlur(page.locator("#oc-gst-rate"), "18");
      await typeAndBlur(page.locator("#oc-gst-base"), "1500.99");
      await typeAndBlur(page.locator("#oc-gst-amount"), "270.18");
      await typeAndBlur(page.locator("#oc-fee-a-0"), "2500.25");
      await page.locator("#oc-fee-d-0").fill("Registration office fee");
      await typeAndBlur(page.locator("#oc-fee-r-0"), "GOVT/2026/77");
      await page.locator("#oc-oth-r-0").fill("Administrative handling");
      for (const id of ["oc-reason", "oc-comm", "oc-gst-rate", "oc-gst-amount", "oc-fee-a-0", "oc-oth-a-0"])
        await expect(page.locator(`#${id}`)).not.toHaveAttribute("aria-invalid", "true");
      await expect(page.locator("#oc-reason + p, #oc-reason ~ p").first()).toHaveText("44/1000");
      await expect(submit).toBeEnabled();
      await shot(page, `valid${vp.sfx}`);

      const calls = await mockApi(page, "**/api/v1/cancellations", () => ({ status: 201, data: { id: "case-new" } }));
      await submit.click();
      await expect.poll(() => calls.length).toBe(1);
      const body = calls[0].body as Record<string, unknown>;
      expect(calls[0].method).toBe("POST");
      expect(body).toMatchObject({
        bookingId: "b3",
        reason: "Customer asked to withdraw from the purchase",
        commissionAmount: 1500.99,
        commissionReason: "Commission already earned",
        gstApplicable: true,
        gstRate: 18,
        gstBaseAmount: 1500.99,
        gstAmount: 270.18,
        governmentFees: [{ amount: 2500.25, description: "Registration office fee", reference: "GOVT/2026/77" }],
        otherDeductions: [{ amount: 5, reason: "Administrative handling" }],
        redApprovalId: "r1",
      });
      expect(String(body.idempotencyKey)).toMatch(/^[0-9a-f-]{36}$/);
    });

    test(`Approve and withdraw dialogs${vp.sfx}`, async ({ page }, info) => {
      const shot = shots("15-cancellations-approve-withdraw", info);
      await page.goto("/dev-preview/cancellation-awaiting");

      // ---- Approve: optional remark (Textarea with counter) ----
      await page.getByRole("button", { name: "Approve", exact: true }).click();
      const ap = page.getByRole("dialog", { name: "Approve this cancellation?" });
      const confirm = ap.getByRole("button", { name: "Confirm approval" });
      await expect(ap.locator("#cd-approve-remark")).toHaveValue("");
      await expect(ap.getByText("0/500")).toBeVisible();
      await expect(confirm).toBeEnabled();
      await shot(page, `approve-empty${vp.sfx}`);
      // The browser stops at 500 characters.
      await ap.locator("#cd-approve-remark").fill("x".repeat(520));
      await expect(ap.locator("#cd-approve-remark")).toHaveValue("x".repeat(500));
      await expect(ap.getByText("500/500")).toBeVisible();
      await shot(page, `approve-remark-at-limit${vp.sfx}`);
      await ap.locator("#cd-approve-remark").fill("  Checked with the customer  ");
      await shot(page, `approve-valid${vp.sfx}`);
      const approve = await mockApi(page, "**/api/v1/cancellations/case-1/approve", () => ({ data: {} }));
      await confirm.click();
      await expect.poll(() => approve.length).toBe(1);
      expect(approve[0].body).toEqual({ remark: "Checked with the customer" });
      await expect(ap).toBeHidden();

      // ---- Withdraw: reason required ----
      await page.getByRole("button", { name: "Withdraw", exact: true }).click();
      const wd = page.getByRole("dialog", { name: "Withdraw this case?" });
      const go = wd.getByRole("button", { name: "Withdraw case" });
      await expect(go).toBeDisabled();
      await shot(page, `withdraw-empty${vp.sfx}`);
      await wd.locator("#cd-withdraw-reason").fill("   ");
      await wd.locator("#cd-withdraw-reason").blur();
      expect(await msg(page, "cd-withdraw-reason")).toBe("Give the reason for withdrawing the case.");
      await expect(wd.locator("#cd-withdraw-reason")).toHaveAttribute("aria-invalid", "true");
      await expect(go).toBeDisabled();
      await shot(page, `withdraw-invalid${vp.sfx}`);
      await wd.locator("#cd-withdraw-reason").fill("Customer changed their mind");
      await expect(go).toBeEnabled();
      await expect(wd.getByText("27/500")).toBeVisible();
      await shot(page, `withdraw-valid${vp.sfx}`);
      const withdraw = await mockApi(page, "**/api/v1/cancellations/case-1/withdraw", () => ({
        status: 422,
        error: { code: "VALIDATION", message: "Please correct the highlighted fields.", fields: { reason: ["Server says no."] } },
      }));
      await go.click();
      await expect.poll(() => withdraw.length).toBe(1);
      expect(withdraw[0].body).toEqual({ reason: "Customer changed their mind" });
      // A server field error is shown on the field.
      expect(await msg(page, "cd-withdraw-reason")).toBe("Server says no.");
      await shot(page, `withdraw-server-error${vp.sfx}`);
    });

    test(`Record refund payment${vp.sfx}`, async ({ page }, info) => {
      const shot = shots("16-refunds-record-payment", info);
      await page.goto("/dev-preview/cancellation-refund-partial");
      await expect(page.getByTestId("refund-remaining")).toHaveText("₹50,000.00");
      await page.getByRole("button", { name: "Record refund payment" }).click();
      const dlg = page.getByRole("dialog", { name: "Record refund payment" });
      const save = dlg.getByRole("button", { name: "Record payment" });
      const today = await page.evaluate(() =>
        new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()),
      );
      await expect(dlg.locator("#rf-date")).toHaveValue(today);
      await expect(dlg.locator("#rf-date")).toHaveAttribute("max", today);
      await expect(save).toBeDisabled();
      await shot(page, `empty${vp.sfx}`);

      // ---- invalid: above the remaining refund, junk characters, future date, bad reference ----
      await typeAndBlur(dlg.locator("#rf-amount"), "₹60,000.555");
      await expect(dlg.locator("#rf-amount")).toHaveValue("60000.55");
      expect(await msg(page, "rf-amount")).toBe("The amount cannot be more than the remaining refund.");
      await dlg.locator("#rf-date").fill("2999-01-01");
      await dlg.locator("#rf-date").blur();
      expect(await msg(page, "rf-date")).toBe("The date cannot be in the future.");
      await typeAndBlur(dlg.locator("#rf-ref"), "a b");
      expect(await msg(page, "rf-ref")).toMatch(MSG.bankRef);
      await expect(save).toBeDisabled();
      await shot(page, `invalid-with-errors${vp.sfx}`);
      await typeAndBlur(dlg.locator("#rf-amount"), "0");
      expect(await msg(page, "rf-amount")).toBe("Enter an amount above 0 with at most 2 decimal places.");
      await shot(page, `invalid-zero-amount${vp.sfx}`);

      // ---- valid: exactly the remaining amount is allowed ----
      await typeAndBlur(dlg.locator("#rf-amount"), "50000");
      await dlg.locator("#rf-date").fill("2026-10-08");
      await dlg.locator("#rf-date").blur();
      await typeAndBlur(dlg.locator("#rf-ref"), "NEFT/0001");
      for (const id of ["rf-amount", "rf-date", "rf-ref"])
        await expect(dlg.locator(`#${id}`)).not.toHaveAttribute("aria-invalid", "true");
      await expect(save).toBeEnabled();
      await shot(page, `valid${vp.sfx}`);
      const calls = await mockApi(page, "**/api/v1/cancellations/case-1/refunds", () => ({ status: 201, data: {} }));
      await save.click();
      await expect.poll(() => calls.length).toBe(1);
      expect(calls[0].body).toMatchObject({ amount: 50000, paidOn: "2026-10-08", reference: "NEFT/0001" });
      expect(String((calls[0].body as { idempotencyKey: string }).idempotencyKey)).toMatch(/^[0-9a-f-]{36}$/);
      await expect(dlg).toBeHidden();
    });

    test(`Refunds list filters${vp.sfx}`, async ({ page }, info) => {
      const shot = shots("16-refunds-record-payment", info);
      await page.goto("/dev-preview/fin-refunds?status=partially_paid");
      const st = page.locator("#rfd-status");
      await expect(st).toHaveValue("partially_paid");
      await expect(st.locator("option")).toHaveText(["All statuses", "Not started", "Partially paid", "Paid"]);
      const proj = page.getByRole("combobox", { name: "Project" });
      await expect(proj).toHaveValue("All projects");
      await expandSelect(st);
      await shot(page, `refunds-filter-status-expanded${vp.sfx}`);
      await collapseSelect(st);
      await proj.click();
      await expect(page.getByRole("option", { name: "All projects" })).toBeVisible();
      await shot(page, `refunds-filter-project-open${vp.sfx}`);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("listbox")).toBeHidden();
    });

    test(`Cancellations list: searchable Project filter${vp.sfx}`, async ({ page }, info) => {
      const shot = shots("14-cancellations-list", info);
      await page.goto("/dev-preview/cancellations");
      const proj = page.getByRole("combobox", { name: "Project" });
      await expect(proj).toHaveValue("All projects");
      await shot(page, `list${vp.sfx}`);
      await proj.click();
      await expect(page.getByRole("listbox").getByRole("option")).toHaveText(["All projects", "Eco Vista", "Green Meadows", "Royal Enclave", "Lake View"]);
      await proj.fill("roy");
      await expect(page.getByRole("listbox").getByRole("option")).toHaveText(["Royal Enclave"]);
      await shot(page, `project-filter-search${vp.sfx}`);
      await page.getByRole("option", { name: "Royal Enclave" }).click();
      await expect(proj).toHaveValue("Royal Enclave");
      await expect(page.locator('input[type="hidden"][name="project"]')).toHaveValue("p3");
      // Filter submits the same GET parameter as before
      await page.locator("#cf-state").selectOption("approved");
      await page.getByRole("button", { name: "Filter" }).click();
      await page.waitForURL(/project=p3/);
      await expect(page).toHaveURL(/state=approved/);
      await expect(page.getByRole("combobox", { name: "Project" })).toHaveValue("Royal Enclave");
      await shot(page, `filtered${vp.sfx}`);
      // Reset (same route) clears the picker too
      await page.getByRole("link", { name: "Reset" }).click();
      await page.waitForURL((u) => !u.search);
      await expect(page.getByRole("combobox", { name: "Project" })).toHaveValue("All projects");
      // clear button
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over).toBeLessThanOrEqual(1);
    });
  });
}
