import { expect, test } from "@playwright/test";

/** Settings > Payment Gateway (PGW-006 foundation) against dev-preview fixtures. API calls are intercepted: nothing real is written, no gateway is contacted. */
type Seen = { url: string; body: Record<string, unknown> | undefined };
const SECRET_WORDS = /rzp_|key_secret|webhook_secret|RAZORPAY_KEY|sk_live|sk_test/i;

test.describe("display", () => {
  test("shows Gateway status, Mode, test / live configuration as read-only indicators, and Test Connection", async ({
    page,
  }) => {
    await page.goto("/dev-preview/settings-gateway");
    await expect(page.getByRole("heading", { name: "Payment Gateway", level: 1 })).toBeVisible();
    await expect(page.getByTestId("gw-status")).toContainText("Enabled");
    await expect(page.getByTestId("gw-mode")).toContainText("test");
    await expect(page.getByTestId("gw-cfg-test")).toContainText("Configured");
    await expect(page.getByTestId("gw-cfg-live")).toContainText("Not configured");
    await expect(page.getByTestId("gw-warn-live-config")).toBeVisible();
    await expect(page.getByTestId("gw-warn-test-config")).toHaveCount(0);
  });
  test("disabled gateway shows the disabled warning", async ({ page }) => {
    await page.goto("/dev-preview/settings-gateway-disabled");
    await expect(page.getByTestId("gw-status")).toContainText("Disabled");
    await expect(page.getByTestId("gw-warn-disabled")).toContainText(
      "No online payment can be started",
    );
  });
  test("missing test AND live configuration are both called out, as read-only 'Not configured'", async ({
    page,
  }) => {
    await page.goto("/dev-preview/settings-gateway-test-missing");
    await expect(page.getByTestId("gw-warn-test-config")).toContainText(
      "Test configuration is missing",
    );
    await expect(page.getByTestId("gw-warn-live-config")).toContainText(
      "Live configuration is missing",
    );
    await expect(page.getByTestId("gw-cfg-test")).toContainText("Not configured");
    await expect(page.getByTestId("gw-cfg-live")).toContainText("Not configured");
  });
  test("Test Connection runs the audited self-check route and shows its result (no external call)", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await page.route("**/api/v1/settings/gateway/test", (route) => {
      seen.push({ url: route.request().url(), body: undefined });
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            ok: true,
            adapter: "fake",
            message: "The fake adapter answered every check.",
            checks: [{ name: "Adapter available", ok: true }],
          },
        }),
      });
    });
    await page.goto("/dev-preview/settings-gateway");
    const b = page.getByTestId("gw-test-connection");
    await expect(b).toBeEnabled();
    await expect(page.getByTestId("gw-test-connection-note")).toContainText(
      "No request is sent to Razorpay",
    );
    await b.click();
    await expect(page.getByTestId("gw-test-result")).toContainText("Self-check passed");
    expect(seen).toHaveLength(1);
  });
  test("there is NO input for a credential and no secret-looking text anywhere", async ({
    page,
  }) => {
    for (const s of [
      "settings-gateway",
      "settings-gateway-live-enabled",
      "settings-gateway-test-missing",
      "settings-gateway-readonly",
    ]) {
      await page.goto(`/dev-preview/${s}`);
      await expect(
        page.locator(
          "main input[type=text], main input[type=password], main textarea, main input:not([type])",
        ),
      ).toHaveCount(0);
      expect(await page.locator("main").innerText()).not.toMatch(SECRET_WORDS);
      expect(await page.content()).not.toMatch(SECRET_WORDS);
    }
  });
});

test.describe("who can change it (the server and database enforce the same rule)", () => {
  test("a view-only user sees the status but NO controls", async ({ page }) => {
    await page.goto("/dev-preview/settings-gateway-readonly");
    await expect(page.getByTestId("gw-status")).toBeVisible();
    await expect(page.getByTestId("gw-view-only")).toContainText(
      "view the payment gateway settings but not change them",
    );
    await expect(page.getByRole("radio")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  });
  test("an editor sees the controls; Save is disabled until something changes", async ({
    page,
  }) => {
    await page.goto("/dev-preview/settings-gateway");
    await expect(page.getByRole("radio")).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });
});

test.describe("saving", () => {
  test("turning it OFF posts exactly {enabled:false, mode:test} to PUT /settings/gateway", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await page.route("**/api/v1/settings/gateway", (route) => {
      seen.push({
        url: `${route.request().method()} ${new URL(route.request().url()).pathname}`,
        body: JSON.parse(route.request().postData()!),
      });
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: {} }),
      });
    });
    await page.goto("/dev-preview/settings-gateway");
    await page.getByRole("radio", { name: "Disabled" }).check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0]).toEqual({
      url: "PUT /api/v1/settings/gateway",
      body: { enabled: false, mode: "test" },
    });
    await expect(page.getByText("Payment gateway settings saved.")).toBeVisible();
  });
  test("choosing LIVE while enabled and the live configuration is missing BLOCKS saving and explains why", async ({
    page,
  }) => {
    await page.goto("/dev-preview/settings-gateway");
    await page.getByRole("radio", { name: "live" }).check();
    await expect(page.getByTestId("gw-live-blocked")).toContainText(
      "Live mode cannot be enabled until the live configuration is present",
    );
    await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });
  test("selecting live while DISABLED is allowed (it enables nothing) and asks for no live confirmation", async ({
    page,
  }) => {
    const seen: Seen[] = [];
    await page.route("**/api/v1/settings/gateway", (route) => {
      seen.push({ url: "PUT", body: JSON.parse(route.request().postData()!) });
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: {} }),
      });
    });
    await page.goto("/dev-preview/settings-gateway-disabled");
    await page.getByRole("radio", { name: "live" }).check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(seen[0].body).toEqual({ enabled: false, mode: "live" });
  });
  test("a server refusal (403 / 409) is shown and nothing is claimed saved", async ({ page }) => {
    for (const [status, message] of [
      [403, "You do not have permission to do that."],
      [
        409,
        "The gateway cannot be enabled in live mode: the live configuration is not present on the server.",
      ],
    ] as const) {
      await page.route("**/api/v1/settings/gateway", (route) =>
        route.fulfill({
          status,
          contentType: "application/json",
          body: JSON.stringify({ error: { code: "x", message } }),
        }),
      );
      await page.goto("/dev-preview/settings-gateway");
      await page.getByRole("radio", { name: "Disabled" }).check();
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
      await expect(page.getByText("Payment gateway settings saved.")).toHaveCount(0);
      await page.unroute("**/api/v1/settings/gateway");
    }
  });
});

test.describe("responsive", () => {
  test("no horizontal page scroll at 375 / 768 / 1280 in every state", async ({ page }) => {
    for (const w of [375, 768, 1280])
      for (const s of [
        "settings-gateway",
        "settings-gateway-test-missing",
        "settings-gateway-live-enabled",
        "settings-gateway-readonly",
      ]) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.goto(`/dev-preview/${s}`);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          `${s} @${w}`,
        ).toBe(true);
      }
  });
  test("the Administration nav lists Payment Gateway", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/dev-preview/settings-gateway");
    await expect(page.getByRole("link", { name: "Payment Gateway" }).first()).toBeVisible();
  });
});
