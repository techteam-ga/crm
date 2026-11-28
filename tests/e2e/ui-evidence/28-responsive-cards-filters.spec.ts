import { expect, test, type Page } from "@playwright/test";
import { shots } from "./ui";

/**
 * Streams C+D — responsive list pages. The priority list views (dev-preview fixture screens, real components) at 375 / 768 / 1280:
 *  - never a sideways page scroll;
 *  - below md every <Table cards> row is a stacked card that shows EVERY labelled value (incl. columns hidden at lg/xl/2xl);
 *  - from md the normal table (header row visible) is used.
 * Filters + a dialog are captured separately at each width.
 * Screenshots: test-evidence/ui/28-responsive-mobile-cards/ and test-evidence/ui/29-responsive-filters-dialogs/.
 */
const PAGES: [name: string, path: string][] = [
  ["customers", "/dev-preview/customers"],
  ["projects", "/dev-preview/projects"],
  ["plots", "/dev-preview/plots"],
  ["cancellations", "/dev-preview/fin-cancellations"],
  ["payments", "/dev-preview/fin-payments"],
  ["online-payments", "/dev-preview/fin-online"],
  ["payment-collect", "/dev-preview/payment-collect"],
  ["emi", "/dev-preview/fin-emi"],
  ["receipts", "/dev-preview/fin-receipts"],
  ["ledger", "/dev-preview/fin-ledger"],
  ["refunds", "/dev-preview/fin-refunds"],
];
const SIZES = [
  { w: 375, h: 812 },
  { w: 768, h: 1024 },
  { w: 1280, h: 900 },
];

const noSideScroll = (page: Page) =>
  page.evaluate(() => {
    const el = document.scrollingElement ?? document.documentElement;
    return el.scrollWidth <= window.innerWidth + 1;
  });

test.describe.configure({ mode: "serial" });

test("Responsive list pages — mobile cards / tables, no sideways scroll", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "viewports are set inside the test");
  const shot = shots("28-responsive-mobile-cards", info);
  for (const { w, h } of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    for (const [name, path] of PAGES) {
      await page.goto(path);
      const table = page.locator("table.table-cards").first();
      await expect(table, `${name} renders a card-capable table`).toBeAttached();
      expect(await noSideScroll(page), `${name} @${w}: no horizontal page scroll`).toBe(true);
      const row = table.locator("tbody > tr").first();
      if (w < 768) {
        // Header row is visually hidden; the first row is a card showing every labelled value.
        await expect(table.locator("thead")).toHaveCSS("position", "absolute");
        await expect(row).toHaveCSS("display", "grid");
        const cells = row.locator("td[data-label]");
        const n = await cells.count();
        expect(n, `${name}: card has labelled values`).toBeGreaterThan(0);
        for (let i = 0; i < n; i++) {
          const cell = cells.nth(i);
          await expect(cell, `${name}: "${await cell.getAttribute("data-label")}" shown`).toBeVisible();
          expect((await cell.innerText()).trim().length).toBeGreaterThan(0);
        }
        // The label is rendered by CSS above the value.
        const label = await cells
          .first()
          .evaluate((el) => getComputedStyle(el, "::before").content);
        expect(label).not.toBe("none");
      } else {
        await expect(table.locator("thead")).toBeVisible();
        await expect(row).toHaveCSS("display", "table-row");
      }
      await shot(page, `${name}-${w}`);
    }
  }
});

test("Responsive filters + dialog footers", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "viewports are set inside the test");
  const shot = shots("29-responsive-filters-dialogs", info);
  for (const { w, h } of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/dev-preview/customers");
    const bar = page.locator("form[action='/customers'], form[action$='customers']").first();
    await expect(bar).toBeVisible();
    expect(await noSideScroll(page)).toBe(true);
    const search = page.locator("#cl-q");
    const filter = page.getByRole("button", { name: "Filter" });
    const reset = page.getByRole("link", { name: "Reset" });
    if (w < 640) {
      // Filters stack full width; Filter + Reset share one row.
      const barBox = (await bar.boundingBox())!;
      const sBox = (await search.boundingBox())!;
      expect(sBox.width).toBeGreaterThan(barBox.width - 60);
      const fBox = (await filter.boundingBox())!;
      const rBox = (await reset.boundingBox())!;
      expect(Math.abs(fBox.y - rBox.y)).toBeLessThan(2);
    }
    await bar.screenshot({ path: `test-evidence/ui/29-responsive-filters-dialogs/filterbar-${w}.png` });
    await shot(page, `customers-filters-${w}`);

    await page.goto("/dev-preview/projects");
    await page.getByRole("button", { name: /Add Project/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Add project" });
    await expect(dlg).toBeVisible();
    const cancel = dlg.getByRole("button", { name: "Cancel" });
    const save = dlg.getByRole("button", { name: "Save" });
    const dBox = (await dlg.boundingBox())!;
    expect(dBox.height).toBeLessThanOrEqual(h);
    if (w < 640) {
      // Footer buttons stack full width, primary on top.
      const c = (await cancel.boundingBox())!;
      const s = (await save.boundingBox())!;
      expect(s.y).toBeLessThan(c.y);
      expect(c.width).toBeGreaterThan(dBox.width - 60);
    }
    await shot(page, `project-dialog-${w}`);
    await cancel.click();
  }
});
