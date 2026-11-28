import { expect, test, type Page } from "@playwright/test";
import { checkField, collapseSelect, expandSelect, mockApi, MSG, shots, typeAndBlur, VALID } from "./ui";

/**
 * Customers (incl. KYC + nominee), Projects and Plots forms: client validation mirrors the server schema, dropdowns show a placeholder, their
 * options and the stored value on edit, empty Masters lists point to /masters, Plot Facing is a picker with "Other", money inputs use the shared
 * sanitiser, and the exact request body is asserted. Fixture screens only (no DB).
 */
const NAME_MSG = /Use letters only/;

type Shot = (page: Page, step: string) => Promise<void>;

async function customerFlow(page: Page, shot: Shot, sfx: string) {
  await page.goto("/dev-preview/customers");
  await page.getByRole("button", { name: /Add Customer/ }).first().click();
  const dlg = page.getByRole("dialog", { name: "Add customer" });
  await expect(dlg).toBeVisible();
  const save = page.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await shot(page, `add-customer-empty${sfx}`);

  // Name: digits / symbols cannot be typed; a 1-letter name shows the server's message.
  await checkField(dlg, "cf-name", [
    { type: "Asha123 @Verma", expectValue: "Asha Verma", error: null },
    { type: "A", error: NAME_MSG },
  ]);
  await checkField(dlg, "cf-phone", [{ type: "5123456789", error: MSG.mobile }]);
  await checkField(dlg, "cf-email", [{ type: "asha@", error: MSG.email }]);
  await checkField(dlg, "cf-aadhaar", [{ type: "234123412345", error: MSG.aadhaar }]);
  await checkField(dlg, "cf-pan", [{ type: "ABCD1234F", error: MSG.pan }]);
  await expect(save).toBeDisabled();
  await shot(page, `add-customer-invalid-inline-errors${sfx}`);

  const src = dlg.locator("#cf-source");
  await expect(src.locator("option").first()).toHaveText("Select a source…");
  await expandSelect(src);
  await shot(page, `customer-source-dropdown-expanded${sfx}`);
  await collapseSelect(src);
  await src.selectOption({ label: "Website" });

  await checkField(dlg, "cf-name", [{ type: "  Asha   D'Souza-Verma ", error: null }]);
  await checkField(dlg, "cf-phone", [{ type: VALID.mobile, error: null }]);
  await checkField(dlg, "cf-email", [{ type: VALID.email, error: null }]);
  await checkField(dlg, "cf-aadhaar", [{ type: VALID.aadhaar, error: null }]);
  await checkField(dlg, "cf-pan", [{ type: "abcde1234f", expectValue: VALID.pan, error: null }]);
  const addr = dlg.locator("#cf-address");
  await expect(addr).toHaveJSProperty("tagName", "TEXTAREA");
  await addr.fill("12, MG Road\nDhanbad, Jharkhand 826001");
  await expect(dlg.getByText("37/500")).toBeVisible();
  await expect(save).toBeEnabled();
  await shot(page, `add-customer-valid${sfx}`);

  const calls = await mockApi(page, "**/api/v1/customers", () => ({ status: 201, data: { id: "c9" } }));
  await save.click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]!.method).toBe("POST");
  expect(calls[0]!.body).toEqual({
    name: "Asha D'Souza-Verma",
    phone: VALID.mobile,
    email: VALID.email,
    address: "12, MG Road\nDhanbad, Jharkhand 826001",
    gst: null,
    aadhaar: "2341 2341 2346",
    pan: VALID.pan,
    sourceId: "s1",
  });
  await expect(dlg).toBeHidden();
}

async function plotAddFlow(page: Page, shot: Shot, sfx: string) {
  await page.goto("/dev-preview/plots");
  await page.getByRole("button", { name: /Add New Plot/ }).first().click();
  const dlg = page.getByRole("dialog", { name: "Add plot" });
  await expect(dlg).toBeVisible();
  const save = page.getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await shot(page, `add-plot-empty${sfx}`);

  await dlg.locator("#pl-no").fill("B-7");
  // Shared money sanitiser: letters / sign / extra dots / 3rd decimal never reach the box.
  await typeAndBlur(dlg.locator("#pl-area"), "0");
  await expect(dlg.getByText("Enter an area above 0 with at most 2 decimal places.")).toBeVisible();
  await typeAndBlur(dlg.locator("#pl-rate"), "-2,5a00.456");
  await expect(dlg.locator("#pl-rate")).toHaveValue("2500.45");
  await typeAndBlur(dlg.locator("#pl-prem"), "1.2.3");
  await expect(dlg.locator("#pl-prem")).toHaveValue("1.23");

  const facing = dlg.locator("#pl-facing");
  await expect(facing.locator("option")).toHaveText([
    "Select facing…", "North", "South", "East", "West", "North-East", "North-West", "South-East", "South-West", "Other",
  ]);
  await expandSelect(facing);
  await shot(page, `facing-dropdown-expanded${sfx}`);
  await collapseSelect(facing);
  await facing.selectOption({ label: "Other" });
  const other = dlg.locator("#pl-facing-other");
  await expect(other).toBeVisible();
  await other.focus();
  await other.blur();
  await expect(dlg.getByText("Enter the facing, or pick a direction.")).toBeVisible();
  await expect(save).toBeDisabled();
  await shot(page, `add-plot-invalid-area-and-other-facing${sfx}`);

  await typeAndBlur(dlg.locator("#pl-area"), "1200.5");
  await other.fill("Park facing");
  await dlg.getByLabel("Corner plot").check();
  await expect(save).toBeEnabled();
  await shot(page, `add-plot-valid${sfx}`);

  const calls = await mockApi(page, "**/api/v1/projects/pr1/plots", () => ({ status: 201, data: { id: "p99" } }));
  await save.click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]!.body).toEqual({
    plotNo: "B-7",
    size: null,
    area: 1200.5,
    rate: 2500.45,
    facing: "Park facing",
    isCorner: true,
    premium: 1.23,
  });
  await expect(dlg).toBeHidden();
}

test.describe("11 — Customers, KYC and nominee forms", () => {
  test("Add customer: name / mobile / email / Aadhaar / PAN validated, source dropdown, address textarea, payload", async ({ page }, info) => {
    await customerFlow(page, shots("11-customers-validation", info), "");
  });

  test("Edit customer: values and source round-trip; detail shows email, PAN, masked Aadhaar", async ({ page }, info) => {
    const shot = shots("11-customers-validation", info);
    await page.goto("/dev-preview/customer-detail");
    await expect(page.getByText("asha.verma@example.test").first()).toBeVisible();
    await shot(page, "customer-detail-values");
    await page.getByRole("button", { name: /^Edit/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Edit customer" });
    await expect(dlg.locator("#cf-name")).toHaveValue("Asha Verma");
    await expect(dlg.locator("#cf-email")).toHaveValue("asha.verma@example.test");
    await expect(dlg.locator("#cf-address")).toHaveValue("12, Sample Street, Dhanbad, Jharkhand");
    await expect(dlg.locator("#cf-source")).toHaveValue("s1");
    await expect(dlg.locator("#cf-source option:checked")).toHaveText("Website");
    await shot(page, "edit-customer-prefilled-source-selected");
    await checkField(dlg, "cf-pan", [{ type: VALID.pan, error: null }]);
    await checkField(dlg, "cf-aadhaar", [{ type: VALID.aadhaar2, error: null }]);
    const calls = await mockApi(page, "**/api/v1/customers/c1", () => ({ data: { id: "c1" } }));
    await page.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]!.method).toBe("PATCH");
    expect(calls[0]!.body).toMatchObject({ name: "Asha Verma", pan: VALID.pan, aadhaar: "4987 6543 2102", sourceId: "s1" });
  });

  test("Empty Customer Sources / Document Types masters point to /masters", async ({ page }, info) => {
    const shot = shots("11-customers-validation", info);
    await page.goto("/dev-preview/customers-no-sources");
    await page.getByRole("button", { name: /Add Customer/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Add customer" });
    await expect(dlg.getByTestId("cf-source-empty")).toContainText("None configured");
    await expect(dlg.getByRole("link", { name: "add in Masters" })).toHaveAttribute("href", "/masters");
    await shot(page, "no-customer-sources-masters-hint");

    await page.goto("/dev-preview/customer-detail-no-doc-types");
    await expect(page.getByRole("link", { name: "add in Masters" })).toHaveAttribute("href", "/masters");
    await shot(page, "kyc-no-document-types-masters-hint");
  });

  test("KYC document type dropdown and nominee name", async ({ page }, info) => {
    const shot = shots("11-customers-validation", info);
    await page.goto("/dev-preview/customer-detail");
    const kyc = page.locator("#kyc-type");
    await expect(kyc.locator("option").first()).toHaveText("Select a type…");
    await expandSelect(kyc);
    await shot(page, "kyc-document-type-expanded");
    await collapseSelect(kyc);

    await page.getByRole("button", { name: /Add nominee/ }).click();
    const nd = page.getByRole("dialog", { name: "Add nominee" });
    await checkField(nd, "nm-name", [{ type: "R2", expectValue: "R", error: NAME_MSG }]);
    await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
    await shot(page, "nominee-invalid-name");
    await checkField(nd, "nm-name", [{ type: "Ravi Verma", error: null }]);
    await nd.locator("#nm-rel").fill("Brother");
    const calls = await mockApi(page, "**/api/v1/customers/c1/nominees", () => ({ status: 201, data: { id: "n9" } }));
    await page.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]!.body).toEqual({ name: "Ravi Verma", relationship: "Brother", phone: null });
  });
});

test.describe("12 — Projects forms", () => {
  test("Add / edit project: required name inline, server 422 on field, payload", async ({ page }, info) => {
    const shot = shots("12-projects-forms", info);
    await page.goto("/dev-preview/projects");
    await page.getByRole("button", { name: /Add Project/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Add project" });
    const save = page.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled();
    await shot(page, "add-project-empty");
    await dlg.locator("#pf-name").fill("   ");
    await dlg.locator("#pf-name").blur();
    await expect(dlg.getByText("Required")).toBeVisible();
    await expect(save).toBeDisabled();
    await shot(page, "add-project-name-required");

    await dlg.locator("#pf-name").fill("  Eco Vista Phase 2 ");
    await dlg.locator("#pf-loc").fill("Dhanbad");
    let n = 0;
    const calls = await mockApi(page, "**/api/v1/projects", () =>
      ++n === 1
        ? { status: 422, error: { code: "VALIDATION", message: "Check the highlighted fields.", fields: { name: ["A project with this name exists."] } } }
        : { status: 201, data: { id: "pr9" } },
    );
    await save.click();
    await expect(dlg.getByText("A project with this name exists.")).toBeVisible();
    await expect(dlg.locator("#pf-name")).toHaveAttribute("aria-invalid", "true");
    await shot(page, "add-project-server-422-on-field");
    await save.click();
    await expect.poll(() => calls.length).toBe(2);
    expect(calls[1]!.body).toEqual({ name: "Eco Vista Phase 2", location: "Dhanbad" });
    await shot(page, "add-project-valid-saved");

    await page.goto("/dev-preview/projects");
    await page.getByRole("button", { name: /^Edit/ }).first().click();
    const ed = page.getByRole("dialog", { name: "Edit project" });
    await expect(ed.locator("#pf-name")).not.toHaveValue("");
    await shot(page, "edit-project-prefilled");
  });
});

test.describe("13 — Plots facing picker and money inputs", () => {
  test("Add plot: money sanitiser, facing dropdown + Other, payload", async ({ page }, info) => {
    await plotAddFlow(page, shots("13-plots-facing-and-money", info), "");
  });

  test("Edit plot: listed facing and legacy free-text facing round-trip", async ({ page }, info) => {
    const shot = shots("13-plots-facing-and-money", info);
    await page.goto("/dev-preview/plot-detail");
    await page.getByRole("button", { name: /^Edit/ }).first().click();
    let dlg = page.getByRole("dialog", { name: /Edit plot/ });
    await expect(dlg.locator("#pl-facing")).toHaveValue("East");
    await expect(dlg.locator("#pl-facing-other")).toHaveCount(0);
    await shot(page, "edit-plot-facing-east-selected");

    await page.goto("/dev-preview/plot-detail-facing-other");
    await expect(page.getByText("Park facing")).toBeVisible();
    await page.getByRole("button", { name: /^Edit/ }).first().click();
    dlg = page.getByRole("dialog", { name: /Edit plot/ });
    await expect(dlg.locator("#pl-facing option:checked")).toHaveText("Other");
    await expect(dlg.locator("#pl-facing-other")).toHaveValue("Park facing");
    await expect(dlg.locator("#pl-area")).toHaveValue("1200.5");
    await expect(dlg.locator("#pl-prem")).toHaveValue("0");
    await shot(page, "edit-plot-legacy-facing-shown-as-other");
    await dlg.locator("#pl-facing").selectOption({ label: "North-East" });
    await expect(dlg.locator("#pl-facing-other")).toHaveCount(0);
    const calls = await mockApi(page, "**/api/v1/plots/p0", () => ({ data: { id: "p0" } }));
    await page.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]!.method).toBe("PATCH");
    expect(calls[0]!.body).toMatchObject({ facing: "North-East", area: 1200.5, rate: 2500, premium: 0 });
  });
});

test.describe("Mobile 375 — customer and plot forms", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  test("Add customer (mobile)", async ({ page }, info) => {
    await customerFlow(page, shots("11-customers-validation", info), "-mobile");
  });
  test("Add plot (mobile)", async ({ page }, info) => {
    await plotAddFlow(page, shots("13-plots-facing-and-money", info), "-mobile");
  });
  test("Add project (mobile)", async ({ page }, info) => {
    const shot = shots("12-projects-forms", info);
    await page.goto("/dev-preview/projects");
    await page.getByRole("button", { name: /Add Project/ }).first().click();
    const dlg = page.getByRole("dialog", { name: "Add project" });
    await dlg.locator("#pf-name").focus();
    await dlg.locator("#pf-name").blur();
    await expect(dlg.getByText("Required")).toBeVisible();
    await shot(page, "add-project-required-mobile");
  });
});
