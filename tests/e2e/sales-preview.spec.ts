import { expect, test } from "@playwright/test";

/**
 * Sales & Sales Team UI (4B–4H) against the dev-preview FIXTURES (no Supabase): layout at 1280 / 768 / 375 (no horizontal scroll), the real components'
 * client-side validation, empty / read-only states, dialogs and buttons. The database behaviour is proven by tests/db/*, the real-stack suite is
 * tests/e2e/sales (hosted DEV). Screenshots are kept by playwright.evidence.config.ts.
 */
const SCREENS: [string, RegExp][] = [
  ["join", /Join the team/],
  ["team-tree", /Team Tree/],
  ["team-tree-empty", /Team Tree/],
  ["sponsor-code", /Sponsor Code & Join/],
  ["sponsor-code-none", /Sponsor Code & Join/],
  ["sponsor-code-unlinked", /Sponsor Code & Join/],
  ["sales", /Sales/],
  ["sales-team", /Sales/],
  ["sales-rank", /Sales/],
  ["sales-project", /Sales/],
  ["commissions", /Commission Statement/],
  ["commissions-empty", /Commission Statement/],
  ["payouts", /Payouts/],
  ["payouts-empty", /Payouts/],
  ["payouts-readonly", /Payouts/],
  ["payout-generated", /Payout #12/],
  ["payout-verified", /Payout #12/],
  ["payout-approved", /Payout #12/],
  ["payout-payable", /Payout #12/],
  ["payout-paid", /Payout #12/],
  ["payout-rejected", /Payout #12/],
  ["payout-readonly", /Payout #12/],
  ["career", /Rank & Promotion/],
  ["career-needs-rule", /Rank & Promotion/],
  ["career-not-eligible", /Rank & Promotion/],
  ["career-approval", /Rank & Promotion/],
  ["investors", /Investors/],
  ["investors-empty", /Investors/],
  ["investors-readonly", /Investors/],
  ["investor-mine", /My Investment/],
  ["investor-referrals", /My Investor Referrals/],
  ["commission-rules", /Commission Rules/],
];

for (const [screen, h1] of SCREENS) {
  test(`${screen}: renders without horizontal scroll`, async ({ page }) => {
    const res = await page.goto(`/dev-preview/${screen}`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }).first()).toContainText(h1);
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(over).toBeLessThanOrEqual(1);
  });
}

test.describe("behaviour", () => {
  // The Join Form is a 3-step wizard since the self-registration change; its full behaviour is covered by tests/e2e/onboarding.spec.ts.
  test("Join form: sponsor code is upper-cased, an invalid code blocks Continue", async ({
    page,
  }) => {
    await page.route("**/api/v1/sponsor/**", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: { valid: false } }),
      }),
    );
    await page.goto("/dev-preview/join");
    const next = page.getByRole("button", { name: "Continue" });
    await expect(next).toBeDisabled();
    await page.getByLabel("Sponsor Code").fill("sp-0a1b2c3d");
    await expect(page.getByLabel("Sponsor Code")).toHaveValue("SP-0A1B2C3D");
    await page.getByLabel("Sponsor Code").blur();
    await expect(page.getByText("This Sponsor Code is not valid.")).toBeVisible();
    await expect(next).toBeDisabled();
  });

  test("Join form: a valid code opens the details step", async ({ page }) => {
    await page.route("**/api/v1/sponsor/**", (r) =>
      r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: { valid: true } }),
      }),
    );
    await page.goto("/dev-preview/join");
    await page.getByLabel("Sponsor Code").fill("SP-0A1B2C3D");
    await page.getByLabel("Sponsor Code").blur();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByTestId("join-step-details")).toBeVisible();
  });

  test("Team Tree: expand all / collapse all / search", async ({ page }) => {
    await page.goto("/dev-preview/team-tree");
    await expect(page.getByTestId("tree-total")).toContainText("10 associates");
    await page.getByRole("button", { name: "Collapse all" }).click();
    const collapsed = await page.getByTestId("tree-node").count();
    await page.getByRole("button", { name: "Expand all" }).click();
    const expanded = await page.getByTestId("tree-node").count();
    expect(expanded).toBeGreaterThan(collapsed);
    expect(expanded).toBe(10);
    await page.getByLabel("Search the tree").fill("wasim");
    await expect(
      page.getByTestId("tree-node").filter({ hasText: "ZZ Wasim PA" }).first(),
    ).toBeVisible();
    await page.getByLabel("Search the tree").fill("nobody-here");
    await expect(page.getByText("No one matches this search")).toBeVisible();
  });

  test("Sponsor card: Copy / Share give feedback; ranks below the minimum see the explanation", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
    await page.goto("/dev-preview/sponsor-code");
    await expect(page.getByTestId("my-sponsor-code")).toHaveText("SP-0A1B2C3D");
    await page.getByRole("button", { name: "Copy Code" }).click();
    await expect(page.getByText(/Sponsor Code copied|Copy is not available/)).toBeVisible();
    await page.getByRole("button", { name: "Share Link" }).click();
    await expect(page.getByTestId("share-whatsapp")).toHaveAttribute(
      "href",
      /^https:\/\/wa\.me\/\?text=.*SP-0A1B2C3D/,
    );
    await expect(page.getByTestId("share-email")).toHaveAttribute("href", /^mailto:\?subject=/);
    await page.getByTestId("share-copy").click();
    await expect(page.getByText(/Link copied|Copy is blocked/)).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
    await page.goto("/dev-preview/sponsor-code-none");
    await expect(page.getByTestId("no-sponsor-code")).toBeVisible();
    await page.goto("/dev-preview/sponsor-code-unlinked");
    await expect(page.getByTestId("no-profile")).toBeVisible();
  });

  test("Commission lines: four types shown separately; a cancelled-booking line is flagged", async ({
    page,
  }) => {
    await page.goto("/dev-preview/commissions");
    await expect(page.getByTestId("commission-row")).toHaveCount(5);
    for (const t of ["Direct", "Leadership", "Incentive", "Investor sponsor"])
      await expect(page.getByTestId("commission-row").filter({ hasText: t }).first()).toBeVisible();
    await expect(page.getByTestId("review-flag")).toHaveCount(1);
    await expect(page.getByTestId("tot-total")).toContainText("5,48,000");
    await page.goto("/dev-preview/commissions-empty");
    await expect(page.getByText("No commission yet")).toBeVisible();
  });

  test("Payout detail: the next action matches the stage and the viewer's permission", async ({
    page,
  }) => {
    const next: Record<string, string | null> = {
      generated: "Verify",
      verified: "Approve",
      approved: "Mark Payable",
      payable: "Mark Paid",
      paid: null,
      rejected: null,
    };
    for (const [stage, label] of Object.entries(next)) {
      await page.goto(`/dev-preview/payout-${stage}`);
      if (label) await expect(page.getByTestId("payout-next")).toHaveText(label);
      else await expect(page.getByTestId("payout-next")).toHaveCount(0);
    }
    await page.goto("/dev-preview/payout-readonly");
    await expect(page.getByTestId("payout-next")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reject" })).toHaveCount(0);
    await page.goto("/dev-preview/payout-paid");
    await expect(page.getByTestId("payout-history").locator("li")).toHaveCount(5);
  });

  test("Payout dialogs: Mark Paid needs a reference; Reject needs a reason; both can be cancelled", async ({
    page,
  }) => {
    await page.goto("/dev-preview/payout-payable");
    await page.getByTestId("payout-next").click();
    const dlg = page.getByRole("dialog");
    const paid = dlg.getByRole("button", { name: "Mark Paid" });
    await expect(paid).toBeDisabled();
    await dlg.getByLabel("Payment reference").fill("UTR-1");
    await expect(paid).toBeEnabled();
    await dlg.getByRole("button", { name: "Cancel" }).click();
    await expect(dlg).toBeHidden();
    await page.goto("/dev-preview/payout-generated");
    await page.getByRole("button", { name: "Reject" }).click();
    const rj = page.getByRole("dialog").getByRole("button", { name: "Reject" });
    await expect(rj).toBeDisabled();
    await page
      .getByRole("dialog")
      .getByLabel(/Reason/)
      .fill("wrong");
    await expect(rj).toBeEnabled();
  });

  test("Career: criteria, Needs a rule, approval hint, Process only when eligible; approvals list", async ({
    page,
  }) => {
    await page.goto("/dev-preview/career");
    await expect(page.getByTestId("tp-percent")).toHaveText("100%");
    await expect(page.getByTestId("eligible")).toContainText("Eligible");
    await expect(page.getByRole("button", { name: /Process promotion to SPA/ })).toBeVisible();
    await expect(page.getByTestId("promotion-row")).toHaveCount(2);
    await page.goto("/dev-preview/career-needs-rule");
    await expect(page.getByTestId("needs-rule")).toBeVisible();
    await expect(page.getByRole("button", { name: /Process promotion/ })).toHaveCount(0);
    await page.goto("/dev-preview/career-not-eligible");
    await expect(page.getByTestId("tp-pending")).toHaveText("6");
    await expect(page.getByRole("button", { name: /Process promotion/ })).toHaveCount(0);
    await page.goto("/dev-preview/career-approval");
    await expect(page.getByText(/needs Management approval/)).toBeVisible();
    await page.getByRole("button", { name: "Reject" }).first().click();
    await expect(page.getByRole("dialog").getByText("Reason (required)")).toBeVisible();
  });

  test("Investors: Add Investor validates; Verify needs a reference; investor view hides actions; referrals show no amounts", async ({
    page,
  }) => {
    await page.goto("/dev-preview/investors");
    await expect(page.getByTestId("investment-row")).toHaveCount(2);
    await page.getByRole("button", { name: "Add Investor" }).click();
    const dlg = page.getByRole("dialog");
    await expect(dlg.getByRole("button", { name: "Save" })).toBeDisabled();
    await dlg.getByLabel("Investor name").fill("ZZ");
    await dlg.getByLabel("Investment amount").fill("0");
    await expect(dlg.getByRole("button", { name: "Save" })).toBeDisabled();
    await dlg.getByLabel("Investment amount").fill("1000.50");
    await expect(dlg.getByRole("button", { name: "Save" })).toBeEnabled();
    await dlg.getByRole("button", { name: "Cancel" }).click();
    await page
      .getByRole("button", { name: /Verify payment/ })
      .first()
      .click();
    const v = page.getByRole("dialog").getByRole("button", { name: "Verify payment" });
    await expect(v).toBeDisabled();
    await page.getByRole("dialog").getByLabel("Payment reference").fill("UTR");
    await expect(v).toBeEnabled();
    await page.goto("/dev-preview/investor-mine");
    await expect(page.getByTestId("returns-pending")).toHaveText("Format pending");
    await expect(
      page.getByRole("button", { name: /Verify payment|Add Investor|Link login/ }),
    ).toHaveCount(0);
    await page.goto("/dev-preview/investor-referrals");
    await expect(page.getByTestId("referral-row")).toHaveCount(2);
    await expect(page.getByTestId("referrals")).not.toContainText("₹");
  });

  test("Commission rules editor: sheet values, empty = Needs a rule, bad number refused, placeholders labelled", async ({
    page,
  }) => {
    await page.goto("/dev-preview/commission-rules");
    await expect(page.getByTestId("rule-row")).toHaveCount(9);
    await expect(page.getByLabel("SPA Direct %", { exact: true })).toHaveValue("6");
    await expect(page.getByLabel("TM Leadership %")).toHaveValue("1");
    await expect(page.getByLabel("EBP Direct %")).toHaveValue("");
    await expect(page.getByText("PLACEHOLDER – client to confirm")).toBeVisible();
    await page.getByLabel("PA Direct %", { exact: true }).fill("abc");
    await page.getByTestId("rule-row").first().getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("rules-note")).toContainText("must be a number");
  });
});
