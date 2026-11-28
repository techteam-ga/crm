import { expect, test } from "@playwright/test";
import { readState } from "./state";
import { login, shots } from "./uat";

test.describe("Fix 8 — Add Associate page navigation", () => {
  test("Back closes the form; detail → Back keeps filters and layout; Add another opens the form", async ({
    page,
  }, info) => {
    const shot = shots("03-associate-navigation", info);
    await login(page);
    await page.goto("/associates?q=ZZ-UAT&view=cards");
    await expect(page.getByTestId("associate-cards")).toBeVisible();
    await shot(page, "filtered-card-list");

    // Browser Back closes the Add dialog and stays on the list.
    await page.getByTestId("add-associate").click();
    await expect(page.getByRole("dialog", { name: "Add associate" })).toBeVisible();
    await shot(page, "add-form-open");
    await page.goBack();
    await expect(page.getByRole("dialog", { name: "Add associate" })).toBeHidden();
    await expect(page).toHaveURL(/\/associates\?q=ZZ-UAT&view=cards$/);
    await shot(page, "browser-back-closed-form");

    // Cancel also closes it.
    await page.getByTestId("add-associate").click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog", { name: "Add associate" })).toBeHidden();
    await expect(page).not.toHaveURL(/new=1/);

    // Card → detail → "Back to associates" returns to the SAME filtered card list.
    const { associateName } = readState();
    const card = associateName
      ? page.getByTestId("associate-card").filter({ hasText: associateName })
      : page.getByTestId("associate-card");
    await card.first().getByRole("link", { name: "View" }).click();
    await page.waitForURL(/\/associates\/[0-9a-f-]{36}\?from=/);
    await shot(page, "detail-page");
    await page.getByTestId("back-to-associates").click();
    await page.waitForURL(/\/associates\?/);
    expect(new URL(page.url()).searchParams.get("q")).toBe("ZZ-UAT");
    expect(new URL(page.url()).searchParams.get("view")).toBe("cards");
    await expect(page.getByTestId("associate-cards")).toBeVisible();
    await shot(page, "back-kept-filters-and-cards");

    // Breadcrumb does the same; "Add another associate" opens the form on the list.
    await card.first().getByRole("link", { name: "View" }).click();
    await page.waitForURL(/\/associates\/[0-9a-f-]{36}/);
    await page.getByTestId("add-another-associate").click();
    await expect(page.getByRole("dialog", { name: "Add associate" })).toBeVisible();
    expect(new URL(page.url()).searchParams.get("q")).toBe("ZZ-UAT");
    await shot(page, "add-another-opens-form");

    // Browser history: detail → back → forward works.
    await page.getByRole("button", { name: "Cancel" }).click();
    await card.first().getByRole("link", { name: "View" }).click();
    await page.waitForURL(/\/associates\/[0-9a-f-]{36}/);
    await page.goBack();
    await expect(page.getByTestId("associate-cards")).toBeVisible();
    await page.goForward();
    await expect(page.getByTestId("back-to-associates")).toBeVisible();
    await shot(page, "history-forward-to-detail");
  });
});
