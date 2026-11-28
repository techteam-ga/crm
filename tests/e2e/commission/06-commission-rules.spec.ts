import { expect, test } from "@playwright/test";
import { loginAs, shots, watch } from "./helpers";

/** Settings › Commission Rules (P37 / P38), Super Admin. Saves are intercepted (payload asserted); the real rules are never changed. */

test("Super Admin: rules editor validates, tracks unsaved rows, saves the exact values; settings have readable names and limits", async ({ page }, info) => {
  const shot = shots("rules", "superAdmin", info);
  // the table needs >= 1536 px; below that one card per rank. Desktop also captures the wide table.
  if (info.project.name === "desktop") await page.setViewportSize({ width: 1600, height: 1000 });
  const wide = info.project.name !== "desktop"; // true = card layout
  await loginAs(page, "superAdmin");
  const w = watch(page);
  await page.goto("/settings/commission-rules");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Commission Rules");
  await shot(page, "01-editor");

  // layout: table at 1280, one card per rank below
  if (wide) {
    await expect(page.getByTestId("rules-cards")).toBeVisible();
    await expect(page.getByTestId("rules-table")).toBeHidden();
  } else {
    await expect(page.getByTestId("rules-table")).toBeVisible();
    await expect(page.getByTestId("rules-cards")).toBeHidden();
  }
  const scope = wide ? page.getByTestId("rule-card").first() : page.getByTestId("rule-row").first();
  const save = scope.getByTestId("rule-save");
  await expect(save).toBeDisabled(); // nothing changed yet

  // invalid → message, Save disabled; the sanitiser strips letters
  const direct = scope.getByRole("textbox").first();
  const original = await direct.inputValue();
  await direct.fill("");
  await direct.pressSequentially("1a50");
  await expect(direct).toHaveValue("150");
  await expect(scope.getByRole("alert")).toContainText("between 0-100");
  await expect(save).toBeDisabled();
  await expect(scope.getByTestId("rule-dirty")).toBeVisible();
  await shot(page, "02-rule-invalid");

  // back to the saved value → not dirty, Save disabled again
  await direct.fill(original);
  await expect(scope.getByTestId("rule-dirty")).toHaveCount(0);
  await expect(save).toBeDisabled();

  // a valid change → Save sends every field of the rank (numbers / null)
  const calls: unknown[] = [];
  await page.route(/\/api\/v1\/settings\/commission\/ranks\/[^/]+$/, async (route) => {
    calls.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
  });
  await direct.fill("4.25");
  await expect(save).toBeEnabled();
  await shot(page, "03-rule-dirty");
  await save.click();
  await expect(page.getByTestId("rules-note")).toContainText("saved");
  expect(calls).toHaveLength(1);
  const body = calls[0] as Record<string, number | null>;
  expect(body.directPct).toBe(4.25);
  expect(Object.keys(body).sort()).toEqual(
    ["achievePercent", "activeRequired", "directPct", "eligibleRequired", "leadershipPct", "reviewMonths", "salesTarget", "teamRequired"].sort(),
  );
  await shot(page, "04-rule-saved");

  // settings: human labels (not raw keys), per-key limits
  const rowsSet = page.getByTestId("setting-row");
  expect(await rowsSet.count()).toBeGreaterThanOrEqual(4);
  await expect(page.getByText("commission.sponsor_investor_pct", { exact: true })).toHaveCount(0);
  const sponsor = rowsSet.filter({ hasText: "Investor sponsor commission" });
  const input = sponsor.getByRole("textbox");
  const before = await input.inputValue();
  await input.fill("150");
  await expect(sponsor.getByRole("alert")).toContainText("between 0-100");
  await expect(sponsor.getByTestId("setting-save")).toBeDisabled();
  await shot(page, "05-setting-invalid");
  await input.fill(before);
  await expect(sponsor.getByTestId("setting-save")).toBeDisabled(); // unchanged
  const sCalls: unknown[] = [];
  await page.route(/\/api\/v1\/settings\/commission\/setting$/, async (route) => {
    sCalls.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: {} }) });
  });
  await input.fill("5.5");
  await sponsor.getByTestId("setting-save").click();
  await expect(page.getByTestId("rules-note")).toContainText("Investor sponsor commission saved");
  expect(sCalls).toEqual([{ key: "commission.sponsor_investor_pct", value: 5.5 }]);
  // whole days: a typed decimal stays visible and is refused; it is never rewritten into another number (was "90.5" → "905")
  const daysRow = rowsSet.filter({ hasText: "Active associate window" });
  const days = daysRow.getByRole("textbox");
  const daysBefore = await days.inputValue();
  await days.fill("");
  await days.pressSequentially("90.5");
  await expect(days).toHaveValue("90.5");
  await expect(daysRow.getByRole("alert")).toContainText("whole number");
  await expect(daysRow.getByTestId("setting-save")).toBeDisabled();
  await shot(page, "06-whole-days-decimal-refused");
  await days.fill(daysBefore);
  await expect(daysRow.getByTestId("setting-save")).toBeDisabled(); // back to the stored value: nothing to save
  await shot(page, "07-settings");
  expect(w.errors).toEqual([]);
});
