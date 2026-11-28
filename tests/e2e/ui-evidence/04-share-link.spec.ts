import { expect, test } from "@playwright/test";
import { shots } from "./ui";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test("Fix 7 — share link from the associate card view, table view and the Sponsor Code page", async ({
  page,
}, info) => {
  const shot = shots("04-share-link", info);

  // Card view
  await page.goto("/dev-preview/associates?view=cards");
  await expect(page.getByTestId("associate-cards")).toBeVisible();
  await shot(page, "card-view");
  const card = page.getByTestId("associate-card").first();
  await card.getByTestId("share-associate").click();
  const dlg = page.getByTestId("share-dialog");
  await expect(dlg).toBeVisible();
  const url = await page.getByTestId("share-url").inputValue();
  expect(url).toMatch(/\/join\?code=SP-0A1B2C3D$/);
  const wa = await page.getByTestId("share-whatsapp").getAttribute("href");
  expect(wa).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(decodeURIComponent(wa!)).toContain(url);
  expect(decodeURIComponent(wa!)).toContain("Sponsor Code: SP-0A1B2C3D");
  const mail = await page.getByTestId("share-email").getAttribute("href");
  expect(mail).toMatch(/^mailto:\?subject=Join%20SIGNATURE/);
  expect(decodeURIComponent(mail!)).toContain(url);
  await expect(page.getByTestId("share-whatsapp")).toHaveAttribute("target", "_blank");
  await shot(page, "card-share-dialog-whatsapp-email-copy");
  await page.getByTestId("share-copy").click();
  await expect(page.getByText("Link copied to the clipboard.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  await shot(page, "link-copied");
  await page.getByRole("button", { name: "Close" }).click();

  // An associate without a Sponsor Code shares the profile link instead.
  await page.getByTestId("associate-card").nth(1).getByTestId("share-associate").click();
  expect(await page.getByTestId("share-url").inputValue()).toMatch(/\/associates\/[\w-]+$/);
  await page.getByRole("button", { name: "Close" }).click();

  // Table view
  await page.getByTestId("view-table").click();
  await expect(page.getByTestId("associate-row").first()).toBeVisible();
  await page.getByTestId("associate-row").first().getByTestId("share-associate").click();
  await expect(page.getByTestId("share-dialog")).toBeVisible();
  await shot(page, "table-share-dialog");
  await page.getByRole("button", { name: "Close" }).click();

  // Sponsor Code page
  await page.goto("/dev-preview/sponsor-code");
  await page.getByRole("button", { name: "Share Link" }).click();
  await expect(page.getByTestId("share-whatsapp")).toHaveAttribute("href", /SP-0A1B2C3D/);
  await shot(page, "sponsor-code-share-dialog");
});
