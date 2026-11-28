import { expect, test } from "@playwright/test";
import { readState } from "./state";
import { login, shots } from "./uat";

test.describe("Fix 7 — share link (WhatsApp / Email / Copy) from cards, table and detail", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test("share dialog works in card view, table view and the detail page", async ({ page }, info) => {
    const shot = shots("04-associate-share-link", info);
    await login(page);
    const { associateName } = readState();

    // Card view
    await page.goto("/associates?q=ZZ-UAT&view=cards");
    await expect(page.getByTestId("view-cards")).toHaveAttribute("aria-current", "true");
    const card = page
      .getByTestId("associate-card")
      .filter(associateName ? { hasText: associateName } : {})
      .first();
    await shot(page, "card-view");
    await card.getByTestId("share-associate").click();
    const dlg = page.getByTestId("share-dialog");
    await expect(dlg).toBeVisible();
    const url = await page.getByTestId("share-url").inputValue();
    expect(url).toMatch(/\/(join\?code=SP-[0-9A-F]{8}|associates\/[0-9a-f-]{36})$/);
    await expect(page.getByTestId("share-whatsapp")).toHaveAttribute(
      "href",
      new RegExp(`^https://wa\\.me/\\?text=.*${encodeURIComponent(url).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
    );
    await expect(page.getByTestId("share-email")).toHaveAttribute("href", /^mailto:\?subject=.+&body=.+/);
    await shot(page, "card-share-dialog");
    await page.getByTestId("share-copy").click();
    await expect(page.getByText("Link copied to the clipboard.")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
    await shot(page, "card-link-copied");
    await page.getByRole("button", { name: "Close" }).click();

    // Table view
    await page.getByTestId("view-table").click();
    await page.waitForURL((u) => !u.searchParams.has("view"));
    const row = page
      .getByTestId("associate-row")
      .filter(associateName ? { hasText: associateName } : {})
      .first();
    await row.getByTestId("share-associate").click();
    await expect(page.getByTestId("share-dialog")).toBeVisible();
    await expect(page.getByTestId("share-whatsapp")).toHaveAttribute("href", /^https:\/\/wa\.me\//);
    await shot(page, "table-share-dialog");
    await page.getByRole("button", { name: "Close" }).click();

    // Detail page
    await row.getByRole("link").first().click();
    await page.waitForURL(/\/associates\/[0-9a-f-]{36}/);
    await page.getByTestId("share-associate-detail").click();
    await expect(page.getByTestId("share-dialog")).toBeVisible();
    await shot(page, "detail-share-dialog");
  });
});
