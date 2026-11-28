import { expect, test } from "@playwright/test";

/**
 * PENDING — real Supabase journeys. SKIPPED unless REAL_SUPABASE_E2E=1 (Docker machine, after `npm run db:reset` and
 * `npm run db:bootstrap-admin`). They are NOT verified: they have never been executed (no Docker so far), so treat them as
 * a starting point to run and correct during the real-stack gate (docs/REAL_SUPABASE_VALIDATION.md), not as passing tests.
 * Required env: E2E_ADMIN_USER_ID, E2E_ADMIN_PASSWORD (the bootstrapped Super Admin's CURRENT password).
 */
const REAL = process.env.REAL_SUPABASE_E2E === "1";
const ADMIN = process.env.E2E_ADMIN_USER_ID ?? "";
const PASS = process.env.E2E_ADMIN_PASSWORD ?? "";

test.describe("real Supabase stack (pending)", () => {
  test.skip(
    !REAL,
    "needs a real Supabase stack (REAL_SUPABASE_E2E=1); see docs/REAL_SUPABASE_VALIDATION.md",
  );

  async function signIn(page: import("@playwright/test").Page, id = ADMIN, pw = PASS) {
    await page.goto("/login");
    await page.getByLabel("User ID").fill(id);
    await page.getByLabel("Password", { exact: true }).fill(pw);
    await page.getByRole("button", { name: "Login" }).click();
  }

  test("login lands on the dashboard and shows every Week-1 menu to the Super Admin", async ({
    page,
  }) => {
    await signIn(page);
    await expect(page).toHaveURL(/\/dashboard/);
    for (const l of ["Users", "Roles & Permissions", "Masters", "Security Settings", "Audit Log"])
      await expect(page.getByRole("link", { name: l }).first()).toBeVisible();
  });

  test("wrong password shows the generic error and never says which part was wrong", async ({
    page,
  }) => {
    await signIn(page, ADMIN, "definitely-wrong-1");
    await expect(page.getByRole("alert")).toContainText("Invalid User ID or password");
  });

  test("forced password change: a freshly created user must change the temporary password before using the app", async ({
    page,
  }) => {
    test.fixme(
      true,
      "needs a created user + temporary password from the Users screen; implement during the real-stack gate",
    );
    void page;
  });

  test("logout ends the session and protected pages redirect to /login", async ({ page }) => {
    await signIn(page);
    await page
      .getByRole("button", { name: /Super Admin|root/i })
      .first()
      .click();
    await page.getByRole("button", { name: "Logout" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/settings/users");
    await expect(page).toHaveURL(/\/login/);
  });

  for (const [name, path, heading] of [
    ["Users", "/settings/users", "Users"],
    ["Roles & Permissions", "/settings/roles", "Roles & Permissions"],
    ["Masters", "/masters", "Masters"],
    ["Security Settings", "/settings/security", "Security Settings"],
    ["Audit Log", "/settings/audit-log", "Audit Log"],
  ] as const) {
    test(`Super Admin can open ${name}`, async ({ page }) => {
      await signIn(page);
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    });
  }

  test("a non-privileged role is redirected away from admin pages (needs a seeded Management user)", async () => {
    test.fixme(
      true,
      "create a Management user via the Users screen, sign in as it, expect /settings/* to redirect to /dashboard",
    );
  });

  test("inactivity timeout returns the user to /login?reason=timeout (set the timeout to the 5-minute minimum or fake the clock)", async () => {
    test.fixme(true, "implement with page.clock during the real-stack gate");
  });
});
