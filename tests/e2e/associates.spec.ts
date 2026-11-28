import { expect, test, type Page } from "@playwright/test";

/** Week 4 / 4A — Associate Directory (P22) against dev-preview fixtures. API calls are intercepted: nothing real is written. */
type Seen = { method: string; path: string; body: unknown };
async function capture(page: Page, status = 200, data: unknown = {}) {
  const seen: Seen[] = [];
  await page.route("**/api/v1/associates**", (route) => {
    const r = route.request();
    seen.push({
      method: r.method(),
      path: new URL(r.url()).pathname,
      body: r.postData() ? JSON.parse(r.postData()!) : undefined,
    });
    return route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(
        status < 400
          ? { data }
          : {
              error: {
                code: "CONFLICT",
                message: "this login is already linked to another associate",
              },
            },
      ),
    });
  });
  return seen;
}

test.describe("directory", () => {
  test("lists code, rank, status; Add Associate opens a form with name, rank, joining date, optional GST and no code / sponsor input", async ({
    page,
  }) => {
    await page.goto("/dev-preview/associates");
    await expect(
      page.getByRole("heading", { name: "Associate Directory", level: 1 }),
    ).toBeVisible();
    await expect(page.getByTestId("associate-row")).toHaveCount(4);
    await expect(page.getByText("DEV-ASC-000001").filter({ visible: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Add Associate" }).first().click();
    const d = page.getByRole("dialog");
    await expect(d.getByLabel("Full name")).toBeVisible();
    await expect(d.getByLabel("Rank")).toBeVisible();
    await expect(d.getByLabel("Joining date")).toBeVisible();
    await expect(d.getByLabel("GST (optional)")).toBeVisible();
    await expect(d.getByText("The Associate Code is generated automatically")).toBeVisible();
    await expect(d.getByLabel(/code|sponsor|upline/i)).toHaveCount(0);
    await expect(d.getByRole("button", { name: "Save" })).toBeDisabled();
  });
  test("Add Associate posts name, rank, date, GST and a request key (never a code)", async ({
    page,
  }) => {
    const seen = await capture(page, 201, {
      id: "as9",
      associateCode: "DEV-ASC-000009",
      replayed: false,
    });
    await page.goto("/dev-preview/associates");
    await page.getByRole("button", { name: "Add Associate" }).first().click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Full name").fill("New Person");
    await d.getByLabel("Rank").selectOption({ label: "TM — Team Manager" });
    await d.getByLabel("Joining date").fill("2026-10-01");
    await d.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => seen.length).toBe(1);
    const body = seen[0].body as Record<string, unknown>;
    expect(seen[0]).toMatchObject({ method: "POST", path: "/api/v1/associates" });
    expect(Object.keys(body).sort()).toEqual([
      "fullName",
      "gst",
      "idempotencyKey",
      "joiningDate",
      "rankId",
    ]);
    expect(body).toMatchObject({
      fullName: "New Person",
      rankId: "rk3",
      joiningDate: "2026-10-01",
      gst: null,
    });
  });
  test("read-only and advisor views have no Add Associate; the advisor sees one row (self)", async ({
    page,
  }) => {
    await page.goto("/dev-preview/associates-readonly");
    await expect(page.getByRole("button", { name: "Add Associate" })).toHaveCount(0);
    await page.goto("/dev-preview/associates-advisor");
    await expect(page.getByRole("button", { name: "Add Associate" })).toHaveCount(0);
    await expect(page.getByTestId("associate-row")).toHaveCount(1);
  });
  test("empty state", async ({ page }) => {
    await page.goto("/dev-preview/associates-empty");
    await expect(page.getByText("No associates yet")).toBeVisible();
  });
});

test.describe("detail", () => {
  test("shows code, rank, rank history (initial), and Edit / Deactivate for a manager", async ({
    page,
  }) => {
    await page.goto("/dev-preview/associate-detail");
    await expect(page.getByTestId("associate-code")).toHaveText("DEV-ASC-000001");
    await expect(page.getByTestId("rank-history")).toContainText("Initial rank");
    await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Deactivate" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/sponsor|commission|earning|payout/i);
  });
  test("Edit offers ONLY name, joining date and GST (no rank) and PATCHes those fields", async ({
    page,
  }) => {
    const seen = await capture(page, 200, { id: "as1" });
    await page.goto("/dev-preview/associate-detail");
    await page.getByRole("button", { name: "Edit" }).click();
    const d = page.getByRole("dialog");
    await expect(d.getByLabel("Rank")).toHaveCount(0);
    await d.getByLabel("Full name").fill("Asha M");
    await d.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toMatchObject({ method: "PATCH", path: "/api/v1/associates/as1" });
    expect(Object.keys(seen[0].body as object).sort()).toEqual(["fullName", "gst", "joiningDate"]);
  });
  test("Deactivate asks for confirmation first, then POSTs to /deactivate", async ({ page }) => {
    const seen = await capture(page, 200, { id: "as1", status: "inactive", changed: true });
    await page.goto("/dev-preview/associate-detail");
    await page.getByRole("button", { name: "Deactivate" }).click();
    const d = page.getByRole("dialog");
    await expect(d).toContainText("Nothing is deleted");
    expect(seen).toHaveLength(0);
    await d.getByRole("button", { name: "Deactivate" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toMatchObject({ method: "POST", path: "/api/v1/associates/as1/deactivate" });
  });
  test("link a login (PUT userId) and show a server refusal without losing the page", async ({
    page,
  }) => {
    const seen = await capture(page, 409);
    await page.goto("/dev-preview/associate-detail-unlinked");
    const card = page.getByTestId("associate-login");
    await expect(card).toContainText("never creates a login");
    await card.getByLabel("Login to link").selectOption({ label: "Ravi Kumar (ravi.kumar)" });
    await card.getByRole("button", { name: "Link login" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toMatchObject({
      method: "PUT",
      path: "/api/v1/associates/as1/login-user",
      body: { userId: "u-1" },
    });
    await expect(
      page.getByRole("alert").filter({ hasText: "already linked to another associate" }),
    ).toBeVisible();
  });
  test("unlink asks for confirmation and sends userId null", async ({ page }) => {
    const seen = await capture(page, 200, { changed: true });
    await page.goto("/dev-preview/associate-detail");
    await page.getByRole("button", { name: "Unlink" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Unlink" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0].body).toEqual({ userId: null });
  });
  test("no linkable login: explains how to create one; read-only caller sees no actions and no login card", async ({
    page,
  }) => {
    await page.goto("/dev-preview/associate-detail-no-linkable");
    await expect(page.getByTestId("associate-login")).toContainText(
      "No unlinked, active advisor-panel login exists",
    );
    await page.goto("/dev-preview/associate-detail-readonly");
    await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Deactivate" })).toHaveCount(0);
    await expect(page.getByTestId("associate-login")).toHaveCount(0);
  });
  test("inactive associate: frozen, history kept, no actions", async ({ page }) => {
    await page.goto("/dev-preview/associate-detail-inactive");
    await expect(page.getByText("This associate is inactive")).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Edit|Deactivate|Link login|Unlink/ }),
    ).toHaveCount(0);
    await expect(page.getByTestId("rank-history")).toContainText("Initial rank");
  });
});

test.describe("responsive", () => {
  for (const v of [
    { w: 375, h: 800 },
    { w: 768, h: 1024 },
    { w: 1280, h: 800 },
  ]) {
    test(`no horizontal page scroll at ${v.w}px`, async ({ page }) => {
      await page.setViewportSize({ width: v.w, height: v.h });
      for (const s of [
        "associates",
        "associates-advisor",
        "associate-detail",
        "associate-detail-unlinked",
        "associate-detail-inactive",
      ]) {
        await page.goto(`/dev-preview/${s}`);
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(over, s).toBeLessThanOrEqual(0);
      }
    });
  }
});
