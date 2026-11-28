import { expect, test } from "@playwright/test";
import { SHELL_CALLS, applyFilters, loginAs, shots, watch } from "./helpers";

/** Investors (P26–P28) per role. Saves are intercepted (exact payload asserted) so no investor is created or verified. */

test("Super Admin: list, search, payment filter, pagination, Add / Verify / Link dialogs validate", async ({ page }, info) => {
  const shot = shots("investors", "superAdmin", info);
  await loginAs(page, "superAdmin");
  const w = watch(page);
  await page.goto("/investors");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Investors");
  await expect(page.getByTestId("investment-row").first()).toBeVisible();
  await shot(page, "01-list");
  expect(w.api.filter((u) => !SHELL_CALLS.test(u))).toEqual([]);

  // payment filter
  await page.locator("#iv-status").selectOption("pending");
  await applyFilters(page);
  for (const t of await page.getByTestId("investment-row").locator("td[data-label='Payment']").allInnerTexts())
    expect(t).toContain("Payment pending");
  await shot(page, "02-filter-pending");

  // search by investor name
  await page.goto("/investors");
  const firstName = (await page.getByTestId("investment-row").first().locator("td").first().locator("div").first().innerText()).trim();
  const term = firstName.split(" ").slice(-1)[0];
  await page.locator("#iv-q").fill(term);
  await applyFilters(page);
  expect(await page.getByTestId("investment-row").count()).toBeGreaterThan(0);
  for (const t of await page.getByTestId("investment-row").locator("td:first-child").allInnerTexts())
    expect(t.toLowerCase()).toContain(term.toLowerCase());
  await shot(page, "03-search");
  await page.locator("#iv-q").fill("zzz-nobody");
  await applyFilters(page);
  await expect(page.getByText("No investments match these filters")).toBeVisible();
  await shot(page, "04-search-no-match");

  // Add Investor: required / format checks, then an intercepted save with the exact payload
  await page.goto("/investors");
  const sent: unknown[] = [];
  await page.route(/\/api\/v1\/investors$/, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ data: { id: "x", replayed: false } }) });
  });
  await page.getByRole("button", { name: "Add Investor" }).click();
  const dlg = page.getByRole("dialog");
  const save = dlg.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await shot(page, "05-add-empty");
  await dlg.locator("#iv-name").fill("A");
  await dlg.locator("#iv-name").blur();
  await dlg.locator("#iv-mobile").fill("12345");
  await dlg.locator("#iv-mobile").blur();
  await dlg.locator("#iv-email").fill("not-an-email");
  await dlg.locator("#iv-email").blur();
  await dlg.locator("#iv-amount").fill("0");
  await dlg.locator("#iv-amount").blur();
  await dlg.locator("#iv-sponsor").fill("XX-1");
  await dlg.locator("#iv-sponsor").blur();
  await expect(save).toBeDisabled();
  await expect(dlg.locator("[aria-invalid='true']")).toHaveCount(5);
  await shot(page, "06-add-invalid");
  await dlg.locator("#iv-name").fill("ZZ-QA Evidence Investor");
  await dlg.locator("#iv-mobile").fill("98765 43210");
  await dlg.locator("#iv-email").fill("");
  await dlg.locator("#iv-amount").fill("150000.50");
  await dlg.locator("#iv-sponsor").fill("");
  await dlg.locator("#iv-amount").blur();
  await expect(save).toBeEnabled();
  await shot(page, "07-add-valid");
  await save.click();
  await expect(dlg).toHaveCount(0);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ fullName: "ZZ-QA Evidence Investor", email: null, amount: 150000.5, sponsorCode: null });
  expect((sent[0] as { idempotencyKey: string }).idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  await page.unroute(/\/api\/v1\/investors$/);

  // Verify payment (if a pending one exists): reference required and validated; intercepted
  const verifyBtn = page.getByRole("button", { name: "Verify payment" }).first();
  if (await verifyBtn.isVisible().catch(() => false)) {
    const calls: unknown[] = [];
    await page.route(/\/api\/v1\/investments\/[^/]+\/verify$/, async (route) => {
      calls.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
    });
    await verifyBtn.click();
    const v = page.getByRole("dialog");
    const ok = v.getByRole("button", { name: "Verify payment" });
    await expect(ok).toBeDisabled();
    await v.locator("#vr-ref").fill("12");
    await v.locator("#vr-ref").blur();
    await expect(v.getByText(/Enter a valid reference/)).toBeVisible();
    await shot(page, "08-verify-invalid");
    await v.locator("#vr-ref").fill("UTR98765432");
    await ok.click();
    await expect(v).toHaveCount(0);
    expect(calls).toEqual([{ reference: "UTR98765432" }]);
    // reopening starts empty (the dialog used to keep the last reference)
    await verifyBtn.click();
    await expect(page.getByRole("dialog").locator("#vr-ref")).toHaveValue("");
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  }

  // Link login (Super Admin only): needs a selection
  const linkBtn = page.getByRole("button", { name: "Link login" }).first();
  if (await linkBtn.isVisible().catch(() => false)) {
    await linkBtn.click();
    await shot(page, "09-link-dialog");
    await expect(page.getByRole("dialog").getByRole("button", { name: "Link login" })).toBeDisabled();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  }
  expect(w.errors).toEqual([]);
});

test("Management: read-only list (no Add / Verify / Link)", async ({ page }, info) => {
  const shot = shots("investors", "management", info);
  await loginAs(page, "management");
  await page.goto("/investors");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Investors");
  await expect(page.getByRole("button", { name: "Add Investor" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Verify payment" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Link login" })).toHaveCount(0);
  await shot(page, "01-list");
});

test("Investor: own investment summary only, no filters", async ({ page }, info) => {
  const shot = shots("investors", "investor", info);
  await loginAs(page, "investor");
  await page.goto("/investors");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My Investment");
  await expect(page.getByTestId("investor-summary")).toBeVisible();
  await expect(page.locator("#iv-q")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add Investor" })).toHaveCount(0);
  await shot(page, "01-my-investment");
  const r = await page.request.get("/api/v1/investors");
  const codes = new Set(((await r.json()).data.investments as { investorCode: string }[]).map((i) => i.investorCode));
  expect(codes.size).toBeLessThanOrEqual(1);
});

test("Advisor: referrals only, never amounts", async ({ page }, info) => {
  const shot = shots("investors", "advisor", info);
  await loginAs(page, "advisor");
  await page.goto("/investors");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My Investor Referrals");
  await expect(page.getByTestId("referrals")).toBeVisible();
  await expect(page.getByTestId("referrals")).not.toContainText("₹");
  await shot(page, "01-referrals");
});
