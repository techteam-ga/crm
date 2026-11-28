import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";
import { CREDS, loginCtx, ROLE_USERS } from "../admin/helpers";

/**
 * Projects & Plots on the real stack (hosted DEV through the local app). Proves the Plots page loads (plot_list view, migration
 * 20270530100000), the list / detail / layout / status-board screens render without the error boundary at every viewport, forms reject
 * invalid input client- and server-side, the API enforces auth + permission, and pages do not fire redundant API calls.
 * Evidence screenshots: test-results/evidence/inventory/<viewport>/.
 */
test.describe.configure({ mode: "serial" });

let admin: APIRequestContext;
let storage: Awaited<ReturnType<APIRequestContext["storageState"]>>;
let projectId = "";
let plotId = "";

test.beforeAll(async () => {
  // INVENTORY_USER_ID picks the login ID on this DB (e.g. "uat.superadmin" on DEV); the password comes from test_credentials.md.
  const userId = process.env.INVENTORY_USER_ID ?? ROLE_USERS.superAdmin;
  const password = CREDS[ROLE_USERS.superAdmin];
  test.skip(!password, "no Super Admin test credentials");
  const { ctx, res } = await loginCtx(userId, password);
  expect(res.status(), "super admin login").toBe(200);
  admin = ctx;
  storage = await ctx.storageState();
  const projects = (await (await admin.get("/api/v1/projects")).json()).data;
  const list = Array.isArray(projects) ? projects : projects.projects;
  const withPlots = list.find((p: { totalPlots: number }) => p.totalPlots > 0) ?? list[0];
  projectId = withPlots.id;
});
test.afterAll(async () => admin?.dispose());

async function openAs(page: Page, path: string) {
  await page.context().addCookies(storage.cookies);
  const apiCalls: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/v1/")) apiCalls.push(`${r.method()} ${u.pathname}${u.search}`);
  });
  const res = await page.goto(path);
  expect(res?.status(), path).toBeLessThan(400);
  await expect(page.getByText("This page could not be loaded")).toHaveCount(0);
  return apiCalls;
}

async function shot(page: Page, name: string) {
  const vp = test.info().project.name;
  await page.screenshot({
    path: `test-results/evidence/inventory/${vp}/${name}.png`,
    fullPage: true,
  });
}

/** No horizontal page scroll at this viewport. */
async function noHorizontalOverflow(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, "horizontal overflow (px)").toBeLessThanOrEqual(1);
}

test("Projects list: stats, search, rows, nav styling", async ({ page }) => {
  const calls = await openAs(page, "/projects");
  await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
  await expect(page.getByText(/FR-[A-Z]{3}-\d/)).toHaveCount(0); // no requirement IDs in the UI
  await noHorizontalOverflow(page);
  await shot(page, "01-projects-list");

  const search = page
    .getByRole("searchbox", { name: "Search projects" })
    .or(page.getByLabel("Search projects"));
  await search.first().fill("zzz-no-such-project");
  await expect(page.getByText("No projects match your search")).toBeVisible();
  await shot(page, "02-projects-search-empty");
  await search.first().fill("");

  // Client-side search: typing must not call the API.
  expect(
    calls.filter((c) => c.includes("/projects")),
    "search fired API calls",
  ).toEqual([]);

  if (test.info().project.name === "desktop") {
    const navLink = page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Plots" });
    await expect(navLink.locator("svg")).toHaveCount(2); // module icon + trailing arrow
    await page.getByRole("navigation", { name: "Main" }).screenshot({
      path: "test-results/evidence/inventory/desktop/03-sidebar-nav.png",
    });
  }
});

test("Project detail: counts and navigation buttons", async ({ page }) => {
  await openAs(page, `/projects/${projectId}`);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();
  const list = page.getByRole("link", { name: "Plot list" });
  await expect(list).toBeVisible();
  await expect(page.getByRole("link", { name: "Plot layout" })).toBeVisible();
  await noHorizontalOverflow(page);
  await shot(page, "04-project-detail");
  await list.click();
  await expect(page).toHaveURL(new RegExp(`/plots\\?project=${projectId}`));
});

test("Plots list loads (no error), natural order, filters, pagination", async ({ page }) => {
  const calls = await openAs(page, `/plots?project=${projectId}`);
  await expect(page.getByRole("heading", { name: "Plots", level: 1 })).toBeVisible();
  const rows = page.locator("table tbody tr");
  await expect(rows.first()).toBeVisible();
  await noHorizontalOverflow(page);
  await shot(page, "05-plots-list");

  // Natural plot-number order on the first page ("2" before "10").
  const nos = await page.locator("table tbody tr td:first-child a").allInnerTexts();
  const sorted = [...nos].sort(
    new Intl.Collator("en", { numeric: true, sensitivity: "base" }).compare,
  );
  expect(nos).toEqual(sorted);
  plotId = (await page.locator("table tbody tr td:first-child a").first().getAttribute("href"))!
    .split("/")
    .pop()!;

  // Filter by status (GET form): every shown badge is Available.
  await page.getByLabel("Status").selectOption("available");
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page).toHaveURL(/status=available/);
  const statuses = await page
    .locator("table tbody tr td[data-label='Status'], table tbody tr td:nth-last-child(2)")
    .allInnerTexts();
  for (const s of statuses) expect(s.trim()).toMatch(/Available/);
  await shot(page, "06-plots-filter-available");

  // Search with no match shows the filtered empty state.
  await page.goto(`/plots?project=${projectId}&q=zz-none`);
  await expect(page.getByText("No plots match these filters")).toBeVisible();
  await shot(page, "07-plots-search-empty");

  // Server-rendered list: no client-side /api/v1 calls on load.
  expect(
    calls.filter((c) => /\/api\/v1\/(plots|projects)/.test(c)),
    "redundant API calls",
  ).toEqual([]);
});

test("Add plot form: live sanitising + inline validation (not saved)", async ({ page }) => {
  await openAs(page, `/plots?project=${projectId}`);
  await page
    .getByRole("button", { name: /Add New Plot/ })
    .first()
    .click();
  const dlg = page.getByRole("dialog", { name: "Add plot" });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Save" })).toBeDisabled();

  const no = dlg.getByLabel("Plot No.");
  await no.pressSequentially("#A<-12>");
  await expect(no).toHaveValue("A-12");
  const area = dlg.getByLabel("Area");
  await area.pressSequentially("12ab.345");
  await expect(area).toHaveValue("12.34");
  const rate = dlg.getByLabel("Rate");
  await rate.pressSequentially("-5000");
  await expect(rate).toHaveValue("5000");
  const size = dlg.getByLabel("Size");
  await size.pressSequentially("30x40 ft<script>");
  await expect(size).toHaveValue("30x40 ftscript");
  await no.fill("");
  await no.blur();
  await expect(dlg.getByText("Required")).toBeVisible();
  await expect(dlg.getByText(/to be confirmed/i)).toHaveCount(0); // no internal notes in the form
  await shot(page, "08-add-plot-validation");
  await dlg.getByRole("button", { name: "Cancel" }).click();
  await expect(dlg).toBeHidden();
});

test("Add project form: inline validation (not saved)", async ({ page }) => {
  await openAs(page, "/projects");
  await page
    .getByRole("button", { name: /Add Project/ })
    .first()
    .click();
  const dlg = page.getByRole("dialog", { name: "Add project" });
  const name = dlg.getByLabel("Project name");
  await name.pressSequentially("<Royal>@ Palms #2");
  await expect(name).toHaveValue("Royal Palms 2");
  await name.fill("");
  await name.pressSequentially("7");
  await name.blur();
  await expect(dlg.getByText("Enter at least 2 characters.")).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Save" })).toBeDisabled();
  await shot(page, "09-add-project-validation");
  await dlg.getByRole("button", { name: "Cancel" }).click();
});

test("Plot detail, layout and status board render", async ({ page }) => {
  test.skip(!plotId, "no plot found");
  await openAs(page, `/plots/${plotId}`);
  await expect(
    page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Plots" }),
  ).toBeVisible();
  await expect(page.getByText("Plot details")).toBeVisible();
  await noHorizontalOverflow(page);
  await shot(page, "10-plot-detail");

  await openAs(page, `/plots/layout?project=${projectId}`);
  await expect(page.getByRole("heading", { name: "Plot Layout" })).toBeVisible();
  await noHorizontalOverflow(page);
  await shot(page, "11-plot-layout");

  await openAs(page, "/plots/status-board");
  await expect(page.getByRole("heading", { name: "Plot Status Board" })).toBeVisible();
  await noHorizontalOverflow(page);
  await shot(page, "12-status-board");
});

test("API security: auth, validation (422), bad ids", async () => {
  test.skip(test.info().project.name !== "desktop", "API checks once");
  const anon = await request.newContext({ baseURL: process.env.STAGING_URL });
  expect((await anon.get("/api/v1/projects")).status()).toBe(401);
  expect((await anon.get(`/api/v1/projects/${projectId}/plots`)).status()).toBe(401);
  expect((await anon.post("/api/v1/projects", { data: { name: "X project" } })).status()).toBe(401);
  await anon.dispose();

  // Invalid input is rejected before any write.
  for (const plotNo of ["<b>1</b>", "-12", "A#1"]) {
    const r = await admin.post(`/api/v1/projects/${projectId}/plots`, { data: { plotNo } });
    expect(r.status(), plotNo).toBe(422);
  }
  expect(
    (
      await admin.post(`/api/v1/projects/${projectId}/plots`, { data: { plotNo: "Z1", area: -1 } })
    ).status(),
  ).toBe(422);
  expect(
    (
      await admin.post(`/api/v1/projects/${projectId}/plots`, {
        data: { plotNo: "Z1", rate: "abc" },
      })
    ).status(),
  ).toBe(422);
  for (const name of ["<script>", "12345", "A"]) {
    expect((await admin.post("/api/v1/projects", { data: { name } })).status(), name).toBe(422);
  }
  // Status can only be set to available / blocked by hand.
  if (plotId)
    expect(
      (await admin.patch(`/api/v1/plots/${plotId}`, { data: { status: "sold" } })).status(),
    ).toBe(422);
  // Non-uuid and unknown ids.
  expect([400, 404, 422]).toContain((await admin.get("/api/v1/plots/not-a-uuid")).status());
  expect((await admin.get("/api/v1/plots/00000000-0000-4000-8000-000000000000")).status()).toBe(
    404,
  );

  // A role without the Plots module is refused by the server.
  if (CREDS[ROLE_USERS.customer]) {
    const { ctx, res } = await loginCtx(ROLE_USERS.customer);
    if (res.status() === 200) {
      expect([403, 404]).toContain(
        (await ctx.post("/api/v1/projects", { data: { name: "Nope Project" } })).status(),
      );
    }
    await ctx.dispose();
  }
});
