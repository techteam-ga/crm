import { expect, test, type Page } from "@playwright/test";
import { SHELL_CALLS, applyFilters, loginAs, shots, watch } from "./helpers";

/**
 * Payouts (P31) list + detail. Real accounts; every stage move is INTERCEPTED in the browser (asserting the exact request) so the shared data is never
 * changed. Generate payouts is opened and cancelled (it would create payouts for every associate).
 */
type P = { id: string; payoutNo: number; status: string; associateId: string; verifiedBy: string | null };
async function payouts(page: Page, status?: string): Promise<P[]> {
  const r = await page.request.get(`/api/v1/payouts${status ? `?status=${status}` : ""}`);
  expect(r.status()).toBe(200);
  return (await r.json()).data.payouts;
}
/** Intercept one stage route; returns the captured request bodies. */
async function intercept(page: Page, step: string, reply: { status: number; body: unknown }) {
  const calls: unknown[] = [];
  await page.route(new RegExp(`/api/v1/payouts/[^/]+/${step}$`), async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    calls.push(route.request().postDataJSON());
    await route.fulfill({ status: reply.status, contentType: "application/json", body: JSON.stringify(reply.body) });
  });
  return calls;
}

test("Accounts: list, filters, search, Generate asks first, cancel does nothing", async ({ page }, info) => {
  const shot = shots("payouts", "accounts", info);
  await loginAs(page, "accounts");
  const w = watch(page);
  await page.goto("/payouts");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Payouts");
  await expect(page.getByTestId("payout-row").first()).toBeVisible();
  await shot(page, "01-list");
  expect(w.api.filter((u) => !SHELL_CALLS.test(u))).toEqual([]);

  // Generate → confirmation → Cancel: no request is sent
  await page.getByTestId("generate-payouts").click();
  await expect(page.getByRole("dialog")).toContainText("Generate payouts?");
  await shot(page, "02-generate-confirm");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(w.api.filter((u) => u === "POST /api/v1/payouts")).toEqual([]);

  // Generate confirmed (intercepted): one POST, the result is shown
  await page.route(/\/api\/v1\/payouts$/, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ data: { payoutsCreated: 0 } }) });
  });
  await page.getByTestId("generate-payouts").click();
  await page.getByRole("dialog").getByRole("button", { name: "Generate" }).click();
  await expect(page.getByTestId("payout-note")).toHaveText("There is no unpaid commission to pay out.");
  await shot(page, "03-generate-result");
  await page.unroute(/\/api\/v1\/payouts$/);

  // stage filter
  await page.locator("#po-status").selectOption("paid");
  await applyFilters(page);
  const stages = page.getByTestId("payout-row").locator("td[data-label='Stage']");
  for (const t of await stages.allInnerTexts()) expect(t).toContain("Paid");
  await shot(page, "04-filter-paid");

  // associate search
  const all = await payouts(page);
  const any = all.find((p) => p);
  if (any) {
    const r = await page.request.get(`/api/v1/payouts/${any.id}`);
    const name = (await r.json()).data.associateName as string;
    await page.goto("/payouts");
    await page.locator("#po-q").fill(name.split(" ").slice(-1)[0]);
    await applyFilters(page);
    expect(await page.getByTestId("payout-row").count()).toBeGreaterThan(0);
    await shot(page, "05-search");
  }

  // reversed date range is refused in the browser
  await page.goto("/payouts");
  await page.locator("#po-from").fill("2026-11-20");
  await page.locator("#po-to").fill("2026-11-01");
  await page.locator("#po-to").dispatchEvent("change");
  await expect(page.getByTestId("po-to-range-error")).toBeVisible();
  await shot(page, "06-date-range-invalid");
  expect(w.errors).toEqual([]);
});

test("Accounts: payout detail per stage, dialogs validate, requests are exact", async ({ page }, info) => {
  const shot = shots("payoutDetail", "accounts", info);
  await loginAs(page, "accounts");
  const w = watch(page);
  let rejectCalls = 0; // mocked 422 replies sent to the browser (checked against the console at the end)

  // Generated → Verify
  const gen = (await payouts(page, "generated"))[0];
  if (gen) {
    await page.goto(`/payouts/${gen.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Payout #${gen.payoutNo}`);
    await expect(page.getByTestId("payout-history")).toBeVisible();
    await shot(page, "01-generated");
    const calls = await intercept(page, "verify", { status: 200, body: { data: { id: gen.id, status: "verified" } } });
    await page.getByTestId("payout-next").click();
    await expect(page.getByRole("dialog")).toContainText("Verify this payout?");
    await shot(page, "02-verify-confirm");
    await page.getByRole("dialog").getByRole("button", { name: "Verify" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(calls).toEqual([{}]);

    // Reject: reason required, trimmed, counter shown; a server error is shown in the dialog
    await page.goto(`/payouts/${gen.id}`);
    const rej = await intercept(page, "reject", {
      status: 422,
      body: { error: { code: "VALIDATION", message: "Enter the reason.", fields: { reason: ["Enter the reason."] } } },
    });
    await page.getByRole("button", { name: "Reject" }).click();
    const dlg = page.getByRole("dialog");
    const confirm = dlg.getByRole("button", { name: "Reject" });
    await expect(confirm).toBeDisabled();
    await dlg.locator("#rj-reason").fill("   ");
    await expect(confirm).toBeDisabled();
    await dlg.locator("#rj-reason").fill("  Wrong plot on line 2  ");
    // one counter only (the shared Textarea's, which counts what maxLength enforces); the trimmed value is what gets sent (asserted below)
    await expect(dlg.getByText(/^\d+\/500$/)).toHaveCount(1);
    await expect(dlg.getByText(/^\d+\/500$/)).toHaveText("24/500");
    await expect(confirm).toBeEnabled();
    await shot(page, "03-reject-dialog");
    await confirm.click();
    await expect(dlg.getByText("Enter the reason.").first()).toBeVisible();
    expect(rej).toEqual([{ reason: "Wrong plot on line 2" }]);
    rejectCalls = rej.length;
    await shot(page, "04-reject-server-error");
    await dlg.getByRole("button", { name: "Cancel" }).click();
    // reopening starts clean
    await page.getByRole("button", { name: "Reject" }).click();
    await expect(page.getByRole("dialog").getByText("Enter the reason.")).toHaveCount(0);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  }

  // Verified: the person who verified cannot approve (button replaced by an explanation)
  const ver = (await payouts(page, "verified"))[0];
  if (ver) {
    await page.goto(`/payouts/${ver.id}`);
    await shot(page, "05-verified");
    // Accounts holds payout.approve: either Approve is offered, or (it verified this one itself) the reason it is not
    if ((await page.getByTestId("payout-next").count()) > 0) await expect(page.getByTestId("payout-next")).toHaveText("Approve");
    else await expect(page.getByTestId("payout-waiting")).toContainText("another person must approve");
  }

  // Payable → Mark Paid: date and reference are validated
  const pay = (await payouts(page, "payable"))[0];
  if (pay) {
    await page.goto(`/payouts/${pay.id}`);
    await shot(page, "06-payable");
    const paid = await intercept(page, "paid", { status: 200, body: { data: { id: pay.id, status: "paid" } } });
    await page.getByTestId("payout-next").click();
    const dlg = page.getByRole("dialog");
    const ok = dlg.getByRole("button", { name: "Mark Paid" });
    await expect(ok).toBeDisabled();
    await dlg.locator("#pd-ref").fill("12");
    await dlg.locator("#pd-ref").blur();
    await expect(dlg.getByText(/Enter a valid reference/)).toBeVisible();
    await expect(ok).toBeDisabled();
    await shot(page, "07-paid-invalid-ref");
    await dlg.locator("#pd-date").fill("2099-01-01");
    await expect(dlg.getByText(/cannot be in the future/i)).toBeVisible();
    await shot(page, "08-paid-future-date");
    await dlg.locator("#pd-date").fill("2026-11-20");
    await dlg.locator("#pd-ref").fill("UTR2026112001");
    await expect(ok).toBeEnabled();
    await ok.click();
    await expect(dlg).toHaveCount(0);
    expect(paid).toEqual([{ paidOn: "2026-11-20", reference: "UTR2026112001" }]);
  }

  // Paid / rejected: read-only, no actions
  for (const st of ["paid", "rejected"]) {
    const p = (await payouts(page, st))[0];
    if (!p) continue;
    await page.goto(`/payouts/${p.id}`);
    await expect(page.getByTestId("payout-next")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reject" })).toHaveCount(0);
    if (st === "rejected") await expect(page.getByText(/releases its lines back/)).toBeVisible();
    await shot(page, `09-${st}`);
  }

  // malformed / unknown id → not found page, no crash
  await page.goto("/payouts/not-a-uuid");
  await expect(page.getByText(/not found|could not be found|404/i).first()).toBeVisible();
  await shot(page, "10-not-found");
  // The browser logs every 4xx as a console error. Allowed: the not-found page's 404, and exactly the 422s this test mocked itself
  // (the reject step's server field error). Any other console error, or an extra 422, still fails.
  const mocked422 = w.errors.filter((e) => /status of 422/.test(e));
  expect(mocked422.length, "422s beyond the mocked reject").toBeLessThanOrEqual(rejectCalls);
  expect(w.errors.filter((e) => !/404|Not Found/i.test(e) && !/status of 422/.test(e))).toEqual([]);
});

test("Management: approve only; Advisor: own payouts, read-only", async ({ page }, info) => {
  const shot = shots("payouts", "management", info);
  await loginAs(page, "management");
  await page.goto("/payouts");
  await expect(page.getByTestId("generate-payouts")).toHaveCount(0);
  await shot(page, "list");
  const gen = (await payouts(page, "generated"))[0];
  if (gen) {
    await page.goto(`/payouts/${gen.id}`);
    // Management holds payout.approve only: a Generated payout waits for Verify, and Reject is available (verify OR approve)
    await expect(page.getByTestId("payout-next")).toHaveCount(0);
    await expect(page.getByTestId("payout-waiting")).toHaveText("Next step: Verify");
    await shot(page, "detail-generated-waits-for-verify");
  }

  await loginAs(page, "advisor");
  await page.goto("/payouts");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My Payouts");
  await expect(page.getByTestId("generate-payouts")).toHaveCount(0);
  await expect(page.locator("#po-q")).toHaveCount(0);
  await shot(page, "my-payouts", { as: "advisor" });
  const mine = await payouts(page);
  expect(new Set(mine.map((p) => p.associateId)).size).toBeLessThanOrEqual(1);
  if (mine[0]) {
    await page.goto(`/payouts/${mine[0].id}`);
    await expect(page.getByTestId("payout-next")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reject" })).toHaveCount(0);
    await shot(page, "my-payout-detail-read-only", { as: "advisor" });
  }
});
