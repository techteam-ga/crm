import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import { as, requirePassword, type RoleKey } from "../admin/helpers";

/**
 * Role-by-role UI journeys for the Sales & Sales Team pages at 1280 / 768 / 375. For every role the sidebar, the reachable pages, the forbidden pages (redirect
 * away, never an error page) and the layout (no horizontal scroll) are checked, and a screenshot is saved as evidence under test-evidence/screens/.
 */
const SHOTS = "test-evidence/screens";
test.beforeAll(() => {
  requirePassword();
  fs.mkdirSync(SHOTS, { recursive: true });
});

async function login(page: Page, role: RoleKey) {
  const ctx = await as(role);
  const st = await ctx.storageState();
  await page.context().addCookies(st.cookies);
}
const noHScroll = async (page: Page) => {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, "horizontal overflow").toBeLessThanOrEqual(1);
};
const menu = async (page: Page) => {
  // the sidebar is a drawer on small screens: read the links from the DOM whether or not it is visible
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("nav a")).map((a) => (a.textContent ?? "").trim()),
  );
};

type Spec = {
  role: RoleKey;
  sees: string[];
  hides: string[];
  pages: { path: string; h1: RegExp }[];
  blocked: string[];
};
const SPECS: Spec[] = [
  {
    role: "superAdmin",
    sees: [
      "Associates",
      "Team Tree",
      "Sponsor Code & Join",
      "Sales",
      "Rank & Promotion",
      "Commission Statement",
      "Incentives",
      "Payouts",
      "Investors",
      "Commission Rules",
    ],
    hides: [],
    pages: [
      { path: "/associates", h1: /Associate Directory/ },
      { path: "/team", h1: /Team Tree/ },
      { path: "/team/sponsor", h1: /Sponsor Code & Join/ },
      { path: "/sales", h1: /^Sales$/ },
      { path: "/career", h1: /Rank & Promotion/ },
      { path: "/commissions", h1: /Commission Statement/ },
      { path: "/incentives", h1: /Incentives/ },
      { path: "/payouts", h1: /^Payouts$/ },
      { path: "/investors", h1: /^Investors$/ },
      { path: "/settings/commission-rules", h1: /Commission Rules/ },
    ],
    blocked: [],
  },
  {
    role: "management",
    sees: ["Associates", "Team Tree", "Sales", "Commission Statement", "Payouts"],
    hides: ["Commission Rules"],
    pages: [
      { path: "/team", h1: /Team Tree/ },
      { path: "/sales", h1: /^Sales$/ },
      { path: "/commissions", h1: /Commission Statement/ },
      { path: "/payouts", h1: /^Payouts$/ },
    ],
    blocked: ["/settings/commission-rules"],
  },
  {
    role: "accounts",
    sees: ["Commission Statement", "Payouts"],
    hides: ["Associates", "Team Tree", "Commission Rules"],
    pages: [
      { path: "/commissions", h1: /Commission Statement/ },
      { path: "/payouts", h1: /^Payouts$/ },
    ],
    blocked: ["/team", "/associates", "/settings/commission-rules"],
  },
  {
    role: "salesAdmin",
    sees: ["Associates", "Team Tree", "Sales"],
    hides: ["Commission Statement", "Payouts", "Commission Rules"],
    pages: [
      { path: "/associates", h1: /Associate Directory/ },
      { path: "/team", h1: /Team Tree/ },
      { path: "/sales", h1: /^Sales$/ },
    ],
    blocked: ["/commissions", "/payouts", "/settings/commission-rules"],
  },
  {
    role: "spa",
    sees: [
      "My Team",
      "Sponsor Code & Join",
      "My Sales",
      "My Target & Rank",
      "Commissions",
      "My Payouts",
    ],
    hides: ["Commission Rules", "Users"],
    pages: [
      { path: "/team", h1: /My Team/ },
      { path: "/team/sponsor", h1: /Sponsor Code & Join/ },
      { path: "/sales", h1: /My Sales/ },
      { path: "/career", h1: /My Target & Rank/ },
      { path: "/commissions", h1: /My Commissions/ },
    ],
    blocked: ["/settings/commission-rules", "/settings/users"],
  },
  {
    role: "advisor",
    sees: ["My Team", "My Sales", "My Target & Rank", "Commissions"],
    hides: ["Commission Rules", "Users", "Payments"],
    pages: [
      { path: "/team", h1: /My Team/ },
      { path: "/sales", h1: /My Sales/ },
      { path: "/career", h1: /My Target & Rank/ },
      { path: "/commissions", h1: /My Commissions/ },
      { path: "/bookings", h1: /My Bookings/ },
      { path: "/customers", h1: /My Customers/ },
    ],
    blocked: ["/settings/commission-rules", "/payments"],
  },
  {
    role: "investor",
    sees: ["My Investment"],
    hides: ["Associates", "Team Tree", "Commissions", "Commission Statement", "Payouts"],
    pages: [{ path: "/investors", h1: /My Investment/ }],
    blocked: ["/team", "/commissions", "/payouts", "/sales", "/associates"],
  },
  {
    role: "customer",
    sees: [],
    hides: ["Associates", "Team Tree", "Commissions", "Payouts", "Investors", "Sales"],
    pages: [],
    blocked: [
      "/team",
      "/commissions",
      "/payouts",
      "/sales",
      "/associates",
      "/investors",
      "/career",
    ],
  },
];

for (const spec of SPECS) {
  test.describe(`${spec.role}`, () => {
    test(`sidebar shows ${spec.sees.length} sales items and hides ${spec.hides.length}`, async ({
      page,
    }, info) => {
      await login(page, spec.role);
      await page.goto("/dashboard");
      const labels = await menu(page);
      for (const s of spec.sees) expect(labels, `${spec.role} sees ${s}`).toContain(s);
      for (const h of spec.hides) expect(labels, `${spec.role} must not see ${h}`).not.toContain(h);
      await page.screenshot({
        path: `${SHOTS}/${spec.role}-dashboard-${info.project.name}.png`,
        fullPage: true,
      });
    });
    for (const pg of spec.pages) {
      test(`page ${pg.path} renders, no overflow`, async ({ page }, info) => {
        await login(page, spec.role);
        const res = await page.goto(pg.path);
        expect(res?.status()).toBeLessThan(400);
        await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(pg.h1);
        await noHScroll(page);
        await page.screenshot({
          path: `${SHOTS}/${spec.role}${pg.path.replace(/\//g, "_")}-${info.project.name}.png`,
          fullPage: true,
        });
      });
    }
    for (const path of spec.blocked) {
      test(`page ${path} is not reachable (redirect, no error page)`, async ({ page }) => {
        await login(page, spec.role);
        await page.goto(path);
        await page.waitForLoadState("domcontentloaded");
        expect(new URL(page.url()).pathname, `${spec.role} must not stay on ${path}`).not.toBe(
          path,
        );
        await expect(page.getByText(/Something went wrong|Application error/i)).toHaveCount(0);
      });
    }
  });
}

test.describe("anonymous", () => {
  test("the Join page is public and validates; protected pages redirect to login", async ({
    page,
  }, info) => {
    await page.goto("/join");
    await expect(page.getByRole("heading", { name: /Join the team/ })).toBeVisible();
    await noHScroll(page);
    await page.screenshot({
      path: `${SHOTS}/anonymous-join-${info.project.name}.png`,
      fullPage: true,
    });
    const submit = page.getByRole("button", { name: /Submit request/ });
    await expect(submit).toBeDisabled();
    await page.getByLabel("Sponsor Code").fill("SP-00000000");
    await page.getByLabel("Full name").fill("ZZ-QA Anonymous");
    await page.getByLabel("Mobile number").fill("123");
    await page.getByRole("button", { name: /Submit request/ }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    for (const p of [
      "/team",
      "/sales",
      "/commissions",
      "/payouts",
      "/career",
      "/investors",
      "/associates",
    ]) {
      await page.goto(p);
      expect(new URL(page.url()).pathname, p).toBe("/login");
    }
  });
});

test.describe("interactive flows (Super Admin / SPA)", () => {
  test("Team Tree: expand / collapse / search", async ({ page }, info) => {
    await login(page, "superAdmin");
    await page.goto("/team");
    await expect(page.getByTestId("tree-total")).toBeVisible();
    await page.getByRole("button", { name: "Expand all" }).click();
    const before = await page.getByTestId("tree-node").count();
    await page.getByRole("button", { name: "Collapse all" }).click();
    const after = await page.getByTestId("tree-node").count();
    expect(after).toBeLessThanOrEqual(before);
    await page.getByLabel("Search the tree").fill("ZZ-QA Sales PA");
    await expect(
      page.getByTestId("tree-node").filter({ hasText: "ZZ-QA Sales PA" }).first(),
    ).toBeVisible();
    await page.screenshot({
      path: `${SHOTS}/team-tree-search-${info.project.name}.png`,
      fullPage: true,
    });
  });

  test("Add Associate dialog: sponsor list, validation, cancel", async ({ page }, info) => {
    await login(page, "superAdmin");
    await page.goto("/associates");
    await page.getByRole("button", { name: "Add Associate" }).first().click();
    const dlg = page.getByRole("dialog");
    await expect(dlg).toBeVisible();
    await expect(dlg.getByLabel(/Sponsor/)).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Save" })).toBeDisabled();
    await dlg.getByLabel("Full name").fill("ZZ-QA UI Associate");
    await dlg.getByLabel("Mobile (optional)").fill("12ab");
    await dlg.getByLabel("Rank").selectOption({ index: 1 });
    await dlg.getByRole("button", { name: "Save" }).click();
    await expect(dlg.getByRole("alert").first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/add-associate-validation-${info.project.name}.png` });
    await dlg.getByRole("button", { name: "Cancel" }).click();
    await expect(dlg).toBeHidden();
  });

  test("SPA: Sponsor Code card shows the code with Copy and Share buttons", async ({
    page,
    context,
  }, info) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
    await login(page, "spa");
    await page.goto("/team/sponsor");
    await expect(page.getByTestId("my-sponsor-code")).toHaveText(/^SP-[0-9A-F]{8}$/);
    await page.getByRole("button", { name: "Copy Code" }).click();
    await expect(page.getByText(/copied|not available/i)).toBeVisible();
    await page.getByRole("button", { name: "Share Link" }).click();
    await page.screenshot({ path: `${SHOTS}/sponsor-code-${info.project.name}.png` });
  });

  test("Commission Rules editor: shows the sheet values, rejects bad input, placeholders are labelled", async ({
    page,
  }, info) => {
    await login(page, "superAdmin");
    await page.goto("/settings/commission-rules");
    await expect(page.getByTestId("rule-row")).toHaveCount(9);
    await expect(page.getByLabel("SPA Direct %")).toHaveValue("6");
    await expect(page.getByLabel("TM Leadership %")).toHaveValue("1");
    await expect(page.getByLabel("EBP Direct %")).toHaveValue("");
    await page.getByLabel("PA Direct %").fill("abc");
    await page.getByTestId("rule-row").first().getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("rules-note")).toContainText(/number/);
    await expect(page.getByText("PLACEHOLDER – client to confirm").first()).toBeVisible();
    await page.screenshot({
      path: `${SHOTS}/commission-rules-${info.project.name}.png`,
      fullPage: true,
    });
  });

  test("Payouts page: filter + Generate payouts (Accounts) and detail actions render", async ({
    page,
  }, info) => {
    await login(page, "accounts");
    await page.goto("/payouts");
    await expect(page.getByRole("button", { name: "Generate payouts" })).toBeVisible();
    await page.getByLabel("Stage").selectOption("generated");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page).toHaveURL(/status=generated/);
    const first = page.getByTestId("payout-row").first();
    if (await first.count()) {
      await first.getByRole("link").first().click();
      await expect(page.getByTestId("payout-history")).toBeVisible();
      await expect(page.getByTestId("payout-next")).toBeVisible();
    }
    await page.screenshot({
      path: `${SHOTS}/payouts-accounts-${info.project.name}.png`,
      fullPage: true,
    });
    await login(page, "management");
    await page.goto("/payouts");
    await expect(page.getByRole("button", { name: "Generate payouts" })).toHaveCount(0);
  });

  test("Investor Form dialog (Super Admin): validation and sponsor field", async ({
    page,
  }, info) => {
    await login(page, "superAdmin");
    await page.goto("/investors");
    await page.getByRole("button", { name: "Add Investor" }).click();
    const dlg = page.getByRole("dialog");
    await expect(dlg.getByRole("button", { name: "Save" })).toBeDisabled();
    await dlg.getByLabel("Investor name").fill("ZZ-QA UI Investor");
    await dlg.getByLabel("Investment amount").fill("1.234");
    await dlg.getByLabel("Sponsor Code (optional)").fill("SP-1");
    await dlg.getByRole("button", { name: "Save" }).click();
    await expect(dlg.getByRole("alert").first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/investor-form-validation-${info.project.name}.png` });
  });
});
