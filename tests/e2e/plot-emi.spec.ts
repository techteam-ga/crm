import { expect, test } from "@playwright/test";

/** FR-EMI-005 — plot-level EMI indicator against dev-preview fixtures (display only; nothing is written). */
const VIEWPORTS = [
  { w: 375, h: 800 },
  { w: 768, h: 1024 },
  { w: 1280, h: 800 },
];

test.describe("Plot Detail EMI section", () => {
  for (const [screen, label] of [
    ["green", "Green"],
    ["orange", "Orange"],
    ["yellow", "Yellow"],
    ["red", "Red"],
  ] as const) {
    test(`${label}: shows the existing colour, amounts and next due; the plot status stays Booked`, async ({
      page,
    }) => {
      await page.goto(`/dev-preview/plot-detail-emi-${screen}`);
      await expect(page.getByTestId("plot-emi-colour")).toContainText(label);
      await expect(page.getByTestId("plot-emi-overdue-amount")).toBeVisible();
      await expect(page.getByTestId("plot-emi-overdue-count")).toBeVisible();
      await expect(page.getByTestId("plot-emi-next-due")).toBeVisible();
      await expect(page.getByText("Booked").first()).toBeVisible();
      await expect(page.getByRole("link", { name: "View EMI schedule" })).toBeVisible();
    });
  }
  test("Orange / Yellow carry the overdue amount and count; Red has no next due date", async ({
    page,
  }) => {
    await page.goto("/dev-preview/plot-detail-emi-orange");
    await expect(page.getByTestId("plot-emi-overdue-amount")).toContainText("₹5,000.50");
    await expect(page.getByTestId("plot-emi-overdue-count")).toHaveText("1");
    await page.goto("/dev-preview/plot-detail-emi-yellow");
    await expect(page.getByTestId("plot-emi-overdue-count")).toHaveText("2");
    await page.goto("/dev-preview/plot-detail-emi-red");
    await expect(page.getByTestId("plot-emi-next-due")).toHaveText("—");
  });
  test("CD-8 needs-a-rule: shows 'Needs a rule', not a colour", async ({ page }) => {
    await page.goto("/dev-preview/plot-detail-emi-review");
    await expect(page.getByTestId("plot-emi-colour")).toContainText("Needs a rule");
    await expect(page.getByTestId("plot-emi-colour")).not.toContainText(/Green|Orange|Yellow|Red/);
  });
  test("fully paid shows the paid note", async ({ page }) => {
    await page.goto("/dev-preview/plot-detail-emi-paid");
    await expect(page.getByTestId("plot-emi-paid")).toContainText(
      "All scheduled instalments are paid.",
    );
  });
  test("never shows outstanding balance, penalty or interest, and offers no cancel / release / approve action", async ({
    page,
  }) => {
    await page.goto("/dev-preview/plot-detail-emi-red");
    const t = await page.getByTestId("plot-emi").or(page.locator("main")).first().innerText();
    expect(t).not.toMatch(/outstanding|penalt|interest/i);
    await expect(page.getByRole("button", { name: /cancel|release|approve|refund/i })).toHaveCount(
      0,
    );
  });
});

test.describe("Plots layout: secondary dot on booked EMI tiles", () => {
  test("the dot never replaces the status; accessible names carry both", async ({ page }) => {
    await page.goto("/dev-preview/plots-layout-emi");
    const dots = page.getByTestId("emi-tile-dot");
    await expect(dots).toHaveCount(5);
    await expect(page.locator('[data-emi="red"]')).toHaveCount(1);
    await expect(page.locator('[data-emi="review"]')).toHaveCount(1);
    const red = page.locator('button[aria-label$="EMI Red"]');
    await expect(red).toHaveCount(1);
    await expect(red).toHaveAttribute("aria-label", /Booked, EMI Red/);
    await expect(page.locator('button[aria-label$="EMI needs a rule"]')).toHaveCount(1);
  });
  test("opening a tile shows the compact EMI facts; no money action", async ({ page }) => {
    await page.goto("/dev-preview/plots-layout-emi");
    await page.locator('button[aria-label$="EMI Red"]').click();
    const d = page.getByRole("dialog");
    await expect(d.getByTestId("plot-emi")).toContainText("Red");
    await expect(d.getByRole("button", { name: /cancel|release|approve|refund/i })).toHaveCount(0);
  });
  for (const v of VIEWPORTS) {
    test(`no horizontal page scroll at ${v.w}px (detail and layout)`, async ({ page }) => {
      await page.setViewportSize({ width: v.w, height: v.h });
      for (const s of ["plot-detail-emi-red", "plot-detail-emi-review", "plots-layout-emi"]) {
        await page.goto(`/dev-preview/${s}`);
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(over, s).toBeLessThanOrEqual(0);
      }
    });
  }
});
