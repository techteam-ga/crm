import { expect, test, type Page } from "@playwright/test";

/**
 * Projects & Plots screen evidence on the dev-preview fixture screens (no login, no database): every screen renders without the error
 * boundary, has no horizontal page scroll, shows no requirement IDs or internal notes, the sidebar items carry an arrow, and the forms
 * sanitise / validate input. Screenshots: test-results/evidence/inventory/<viewport>/screen-*.png.
 */
const SCREENS = [
  "projects",
  "projects-empty",
  "plots",
  "plots-empty",
  "plots-layout",
  "plots-board",
  "plot-detail",
  "plot-detail-emi-red",
  "plot-detail-facing-other",
] as const;

async function shot(page: Page, name: string) {
  const vp = test.info().project.name;
  await page.screenshot({
    path: `test-results/evidence/inventory/${vp}/screen-${name}.png`,
    fullPage: true,
  });
}

async function cleanScreen(page: Page) {
  await expect(page.getByText("This page could not be loaded")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(
    /FR-[A-Z]{3}-\d|to be confirmed|PLACEHOLDER/i,
  );
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, "horizontal overflow (px)").toBeLessThanOrEqual(1);
}

for (const s of SCREENS) {
  test(`screen ${s}`, async ({ page }) => {
    const res = await page.goto(`/dev-preview/${s}`);
    expect(res?.status()).toBeLessThan(400);
    await expect(page.locator("main h1").first()).toBeVisible();
    await cleanScreen(page);
    await shot(page, s);
  });
}

test("sidebar: every item has its icon plus a trailing arrow", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "full sidebar is desktop only");
  await page.goto("/dev-preview/plots");
  const nav = page.getByRole("navigation", { name: "Main" });
  const links = nav.getByRole("link");
  const n = await links.count();
  expect(n).toBeGreaterThan(1);
  for (let i = 0; i < n; i++) await expect(links.nth(i).locator("svg")).toHaveCount(2);
  await nav.screenshot({ path: "test-results/evidence/inventory/desktop/screen-sidebar.png" });
});

test("add plot form: sanitises while typing, inline errors, no internal notes", async ({
  page,
}) => {
  await page.goto("/dev-preview/plots");
  await page
    .getByRole("button", { name: /Add New Plot/ })
    .first()
    .click();
  const dlg = page.getByRole("dialog", { name: "Add plot" });
  await expect(dlg.getByRole("button", { name: "Save" })).toBeDisabled();
  const no = dlg.getByLabel("Plot No.");
  await no.pressSequentially("#A<-12>");
  await expect(no).toHaveValue("A-12");
  const size = dlg.getByLabel("Size");
  await size.pressSequentially("30x40 ft;<");
  await expect(size).toHaveValue("30x40 ft");
  const area = dlg.getByLabel("Area");
  await area.pressSequentially("12ab.345");
  await expect(area).toHaveValue("12.34");
  const rate = dlg.getByLabel("Rate");
  await rate.pressSequentially("-5,000");
  await expect(rate).toHaveValue("5000");
  await expect(dlg.getByRole("button", { name: "Save" })).toBeEnabled();
  await no.fill("");
  await no.blur();
  await expect(dlg.getByText("Required")).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Save" })).toBeDisabled();
  await expect(dlg).not.toContainText(/to be confirmed/i);
  await shot(page, "add-plot-validation");
});

test("add project form: sanitises while typing, min length, valid location", async ({ page }) => {
  await page.goto("/dev-preview/projects");
  await page
    .getByRole("button", { name: /Add Project/ })
    .first()
    .click();
  const dlg = page.getByRole("dialog", { name: "Add project" });
  const name = dlg.getByLabel("Project name");
  await name.pressSequentially("<Royal>@ Palms #2");
  await expect(name).toHaveValue("Royal Palms 2");
  await name.fill("7");
  await name.blur();
  await expect(dlg.getByText("Enter at least 2 characters.")).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Save" })).toBeDisabled();
  await name.fill("Horizon Vista (Upcoming)");
  const loc = dlg.getByLabel("Location");
  await loc.pressSequentially("Mysuru Road, Bengaluru!");
  await expect(loc).toHaveValue("Mysuru Road, Bengaluru");
  await expect(dlg.getByRole("button", { name: "Save" })).toBeEnabled();
  await name.fill("7");
  await name.blur();
  await shot(page, "add-project-validation");
});
