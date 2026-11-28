import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page, type Route, type TestInfo } from "@playwright/test";

/**
 * Associate self-registration through a Sponsor link — UI evidence (playwright.onboarding.config.ts).
 *  - REAL public pages /join and /login; the browser's API calls are answered by page.route (no database is touched).
 *  - Session-protected screens through the dev-preview fixtures (src/app/dev-preview/[screen]/onboarding-screens.tsx).
 * Each step saves a named full-page screenshot under test-evidence/onboarding/screens/<viewport>/ and attaches it to the HTML report.
 * Database rules (who may approve, activation, RLS) are proven separately by tests/db/associate-onboarding.test.ts.
 */
const CODE = "SP-0A1B2C3D";
const SCREENS_DIR = path.join("test-evidence", "onboarding", "screens");

async function snap(page: Page, info: TestInfo, name: string) {
  const dir = path.join(SCREENS_DIR, info.project.name);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  await info.attach(name, { path: file, contentType: "image/png" });
}
async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, "no horizontal scroll").toBeLessThanOrEqual(1);
}
const ok =
  (data: unknown, status = 200) =>
  (r: Route) =>
    r.fulfill({ status, contentType: "application/json", body: JSON.stringify({ data }) });
const fail =
  (status: number, code: string, message: string, fields?: Record<string, string[]>) =>
  (r: Route) =>
    r.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify({ error: { code, message, fields } }),
    });
/** Sponsor Code check: valid only for CODE. */
async function mockSponsor(page: Page) {
  await page.route("**/api/v1/sponsor/**", (r) =>
    ok({ valid: decodeURIComponent(r.request().url()).endsWith(CODE) })(r),
  );
}
const continueBtn = (page: Page) => page.getByRole("button", { name: "Continue" });

async function fillDetails(page: Page) {
  await page.getByLabel("Full name").fill("ZZ Joiner Priya");
  await page.getByLabel("Mobile number").fill("9812345678");
  await page.getByLabel("Email (optional)").fill("priya@example.com");
  await page.getByLabel("Date of birth (optional)").fill("1992-04-10");
  await page.getByLabel("City (optional)").fill("Pune");
  await page.getByLabel("State (optional)").fill("Maharashtra");
}
async function fillLogin(page: Page, loginId = "Priya.Joiner") {
  await page.getByLabel("Choose a User ID").fill(loginId);
  await page.getByLabel("Password", { exact: true }).fill("Secret123");
  await page.getByLabel("Confirm password").fill("Secret123");
}

/* ------------------------------------------------------------------------------------------------------------------------------------------- */
test.describe("Join wizard (public /join)", () => {
  test("J1 Share Link: Sponsor Code is pre-filled, verified and locked", async ({ page }, info) => {
    await mockSponsor(page);
    await page.goto(`/join?code=${CODE.toLowerCase()}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Join the team");
    await expect(page.getByTestId("join-code-ok")).toContainText("Sponsor Code verified");
    await expect(page.getByLabel("Sponsor Code")).toHaveValue(CODE);
    await expect(page.getByLabel("Sponsor Code")).toHaveAttribute("readonly", "");
    await expect(continueBtn(page)).toBeEnabled();
    await noHorizontalScroll(page);
    await snap(page, info, "J1-join-step1-code-from-link");
  });

  test("J2 Share Link with an invalid code: error, cannot continue", async ({ page }, info) => {
    await mockSponsor(page);
    await page.goto("/join?code=SP-FFFFFFFF");
    await expect(page.getByText("This Sponsor Code is not valid.")).toBeVisible();
    await expect(continueBtn(page)).toBeDisabled();
    await expect(page.getByLabel("Sponsor Code")).not.toHaveAttribute("readonly", "");
    await snap(page, info, "J2-join-invalid-code");
  });

  test("J3 Without a link: code typed by hand is upper-cased and checked on blur", async ({
    page,
  }, info) => {
    await mockSponsor(page);
    await page.goto("/join");
    await expect(continueBtn(page)).toBeDisabled();
    await page.getByLabel("Sponsor Code").fill("sp-0a1b2c3d");
    await expect(page.getByLabel("Sponsor Code")).toHaveValue(CODE);
    await page.getByLabel("Sponsor Code").blur();
    await expect(page.getByTestId("join-code-ok")).toBeVisible();
    await expect(continueBtn(page)).toBeEnabled();
    await snap(page, info, "J3-join-manual-code");
  });

  test("J4 Step 2 validation: name + valid mobile required, email checked, Back keeps values", async ({
    page,
  }, info) => {
    await mockSponsor(page);
    await page.goto(`/join?code=${CODE}`);
    await continueBtn(page).click();
    await expect(page.getByTestId("join-step-details")).toBeVisible();
    await expect(continueBtn(page)).toBeDisabled();
    await page.getByLabel("Full name").fill("ZZ Joiner Priya");
    await page.getByLabel("Mobile number").fill("12345");
    await page.getByLabel("Mobile number").blur();
    await expect(page.getByText(/valid 10-digit mobile/)).toBeVisible();
    await expect(continueBtn(page)).toBeDisabled();
    await page.getByLabel("Email (optional)").fill("not-an-email");
    await page.getByLabel("Email (optional)").blur();
    await expect(page.getByText("Enter a valid email address.")).toBeVisible();
    await snap(page, info, "J4-join-step2-errors");
    await page.getByLabel("Mobile number").fill("9812345678");
    await page.getByLabel("Email (optional)").fill("priya@example.com");
    await expect(continueBtn(page)).toBeEnabled();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByTestId("join-step-sponsor")).toBeVisible();
    await continueBtn(page).click();
    await expect(page.getByLabel("Full name")).toHaveValue("ZZ Joiner Priya");
    await snap(page, info, "J4-join-step2-valid");
  });

  test("J5 Step 3 validation: User ID format, password length and confirmation", async ({
    page,
  }, info) => {
    await mockSponsor(page);
    await page.goto(`/join?code=${CODE}`);
    await continueBtn(page).click();
    await fillDetails(page);
    await continueBtn(page).click();
    await expect(page.getByTestId("join-step-login")).toBeVisible();
    const submit = page.getByRole("button", { name: "Submit application" });
    await expect(submit).toBeDisabled();
    await page.getByLabel("Choose a User ID").fill("ab");
    await expect(page.getByText(/^4-32 characters/).first()).toBeVisible();
    await page.getByLabel("Choose a User ID").fill("priya joiner");
    await expect(page.getByLabel("Choose a User ID")).toHaveValue("priyajoiner");
    await page.getByLabel("Password", { exact: true }).fill("short1");
    await page.getByLabel("Confirm password").fill("short1");
    await expect(submit).toBeDisabled();
    await page.getByLabel("Password", { exact: true }).fill("Secret123");
    await page.getByLabel("Confirm password").fill("Secret124");
    await expect(page.getByText("The passwords do not match.")).toBeVisible();
    await expect(submit).toBeDisabled();
    await snap(page, info, "J5-join-step3-errors");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
    await page.getByLabel("Confirm password").fill("Secret123");
    await expect(submit).toBeEnabled();
    await snap(page, info, "J5-join-step3-valid");
  });

  test("J6 Happy path: submits every field, shows the User ID and leads to Sign in", async ({
    page,
  }, info) => {
    await mockSponsor(page);
    let body: Record<string, unknown> | null = null;
    await page.route("**/api/v1/associates/join", (r) => {
      body = r.request().postDataJSON();
      return ok({ status: "pending", loginId: "priya.joiner" })(r);
    });
    await page.goto(`/join?code=${CODE}`);
    await continueBtn(page).click();
    await fillDetails(page);
    await continueBtn(page).click();
    await fillLogin(page);
    await snap(page, info, "J6-join-before-submit");
    await page.getByRole("button", { name: "Submit application" }).click();
    await expect(page.getByTestId("join-done")).toContainText(
      "Your application has been submitted",
    );
    await expect(page.getByTestId("join-login-id")).toHaveText("priya.joiner");
    expect(body).toMatchObject({
      sponsorCode: CODE,
      fullName: "ZZ Joiner Priya",
      mobile: "9812345678",
      email: "priya@example.com",
      dateOfBirth: "1992-04-10",
      city: "Pune",
      state: "Maharashtra",
      loginId: "priya.joiner",
      password: "Secret123",
      confirmPassword: "Secret123",
    });
    await noHorizontalScroll(page);
    await snap(page, info, "J6-join-success");
    await page.getByTestId("join-signin").click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText(/New associate\? Open the join link/)).toBeVisible();
    await snap(page, info, "J6-login-after-join");
  });

  test("J7 Taken User ID: the server error takes the applicant back to step 3", async ({
    page,
  }, info) => {
    await mockSponsor(page);
    const msg = "this User ID is already taken, choose another";
    await page.route("**/api/v1/associates/join", fail(409, "CONFLICT", msg, { loginId: [msg] }));
    await page.goto(`/join?code=${CODE}`);
    await continueBtn(page).click();
    await fillDetails(page);
    await continueBtn(page).click();
    await fillLogin(page, "taken.user");
    await page.getByRole("button", { name: "Submit application" }).click();
    await expect(page.getByTestId("join-step-login")).toBeVisible();
    await expect(page.getByRole("alert").first()).toContainText("already taken");
    await expect(page.getByText(msg).nth(1)).toBeVisible();
    await snap(page, info, "J7-join-userid-taken");
  });

  test("J8 Duplicate mobile: the server error takes the applicant back to step 2", async ({
    page,
  }, info) => {
    await mockSponsor(page);
    const msg = "a request or associate with this mobile number already exists";
    await page.route("**/api/v1/associates/join", fail(409, "CONFLICT", msg, { mobile: [msg] }));
    await page.goto(`/join?code=${CODE}`);
    await continueBtn(page).click();
    await fillDetails(page);
    await continueBtn(page).click();
    await fillLogin(page);
    await page.getByRole("button", { name: "Submit application" }).click();
    await expect(page.getByTestId("join-step-details")).toBeVisible();
    await expect(page.getByText(msg).nth(1)).toBeVisible();
    await snap(page, info, "J8-join-duplicate-mobile");
  });

  test("J9 Weak password refused by the server policy is shown on step 3", async ({
    page,
  }, info) => {
    await mockSponsor(page);
    const msg = "Password must be at least 10 characters.";
    await page.route(
      "**/api/v1/associates/join",
      fail(422, "WEAK_PASSWORD", msg, { password: [msg] }),
    );
    await page.goto(`/join?code=${CODE}`);
    await continueBtn(page).click();
    await fillDetails(page);
    await continueBtn(page).click();
    await fillLogin(page);
    await page.getByRole("button", { name: "Submit application" }).click();
    await expect(page.getByTestId("join-step-login")).toBeVisible();
    await expect(page.getByText(msg).nth(1)).toBeVisible();
    await snap(page, info, "J9-join-weak-password");
  });

  test("J10 'Already applied?' link opens Sign in", async ({ page }, info) => {
    await mockSponsor(page);
    await page.goto(`/join?code=${CODE}`);
    await page.getByRole("link", { name: "Sign in to check your status" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
    await noHorizontalScroll(page);
    await snap(page, info, "J10-login-page-hint");
  });
});

/* ------------------------------------------------------------------------------------------------------------------------------------------- */
test.describe("Application page (signed-in applicant)", () => {
  test("A1 Waiting for approval: timeline, info message, no form; Sign out", async ({
    page,
  }, info) => {
    await page.route("**/api/v1/auth/logout", ok({}));
    await page.goto("/dev-preview/application-waiting");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome, ZZ Joiner Priya");
    const steps = page.getByTestId("application-steps").locator("li");
    await expect(steps).toHaveCount(4);
    await expect(steps.nth(0)).toHaveAttribute("data-state", "done");
    await expect(steps.nth(1)).toHaveAttribute("data-state", "current");
    await expect(steps.nth(2)).toHaveAttribute("data-state", "todo");
    await expect(page.getByTestId("application-waiting")).toBeVisible();
    await expect(page.getByTestId("complete-profile")).toHaveCount(0);
    await expect(page.getByText("Sponsor: ZZ Sponsor Ravi")).toBeVisible();
    await noHorizontalScroll(page);
    await snap(page, info, "A1-application-waiting");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("A2 Rejected: shows the reason, no form", async ({ page }, info) => {
    await page.goto("/dev-preview/application-rejected");
    await expect(page.getByTestId("application-rejected")).toContainText(
      "Mobile number could not be verified.",
    );
    await expect(page.getByTestId("application-steps").locator("li").nth(1)).toHaveAttribute(
      "data-state",
      "failed",
    );
    await expect(page.getByTestId("complete-profile")).toHaveCount(0);
    await noHorizontalScroll(page);
    await snap(page, info, "A2-application-rejected");
  });

  test("A3 Complete Profile: validation, document uploads, submit → activation", async ({
    page,
  }, info) => {
    let uploads = 0;
    await page.route("**/api/v1/me/application/documents", (r) => {
      uploads += 1;
      return ok({ document: { id: `doc-${uploads}`, filename: `scan-${uploads}.pdf` } }, 201)(r);
    });
    let body: Record<string, unknown> | null = null;
    await page.route("**/api/v1/me/application/complete", (r) => {
      body = r.request().postDataJSON();
      return ok({ id: "ap1", status: "active" })(r);
    });
    await page.goto("/dev-preview/application-profile");
    const form = page.getByTestId("complete-profile");
    await expect(form).toBeVisible();
    await expect(page.getByText(/Associate Code DEV-ASC-000077/)).toBeVisible();
    await expect(page.getByTestId("application-steps").locator("li").nth(2)).toHaveAttribute(
      "data-state",
      "current",
    );
    await expect(page.getByText("Joining fee")).toHaveCount(0); // fee setting is 0
    const submit = page.getByRole("button", { name: "Submit and activate my account" });
    await expect(submit).toBeDisabled();
    await expect(page.getByText("Upload every document marked * to submit.")).toBeVisible();
    await snap(page, info, "A3-profile-empty");

    // pre-filled from the Join Form
    await expect(page.getByLabel("City", { exact: true })).toHaveValue("Pune");
    await expect(page.getByLabel("Account holder name")).toHaveValue("ZZ Joiner Priya");
    // invalid values are flagged
    await page.getByLabel("PAN", { exact: true }).fill("ABC12");
    await page.getByLabel("PAN", { exact: true }).blur();
    await expect(page.getByText(/Enter a valid PAN/)).toBeVisible();
    await page.getByLabel("Aadhaar number").fill("234123412345");
    await page.getByLabel("Aadhaar number").blur();
    await expect(page.getByText(/valid 12-digit Aadhaar/)).toBeVisible();
    await page.getByLabel("PIN code").fill("011001");
    await page.getByLabel("PIN code").blur();
    await expect(page.getByText(/valid 6-digit PIN/)).toBeVisible();
    await snap(page, info, "A3-profile-validation-errors");

    // valid values
    await page.getByLabel("Address", { exact: true }).fill("12 MG Road");
    await page.getByLabel("PIN code").fill("411001");
    await page.getByLabel("PAN", { exact: true }).fill("abcde1234f");
    await page.getByLabel("Aadhaar number").fill("234123412346");
    await page.getByLabel("Profession (optional)").selectOption("Salaried");
    await page.getByLabel("Account number").fill("123456789012");
    await page.getByLabel("IFSC").fill("hdfc0001234");
    await expect(page.getByLabel("IFSC")).toHaveValue("HDFC0001234");
    await page.getByLabel("Bank name (optional)").fill("HDFC Bank");
    await page.getByLabel("Nominee name").fill("ZZ Nominee Arjun");
    await page.getByLabel("Relationship (optional)").fill("Spouse");
    await page.getByLabel("Nominee mobile (optional)").fill("9876543210");
    await expect(submit).toBeDisabled(); // documents still missing

    const pdf = {
      name: "scan.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 test"),
    };
    for (const label of [
      "PAN card",
      "Address proof",
      "Photograph",
      "Bank proof (cancelled cheque / passbook)",
    ]) {
      await page.getByLabel(`Upload ${label}`).setInputFiles(pdf);
      await expect(
        page
          .getByTestId("doc-slot")
          .filter({ hasText: label })
          .getByText(/Uploaded: scan-\d\.pdf/),
      ).toBeVisible();
    }
    expect(uploads).toBe(4);
    await expect(submit).toBeEnabled();
    await snap(page, info, "A3-profile-complete-ready");

    await submit.click();
    await page.waitForURL(/\/(dashboard|login)/);
    expect(body).toMatchObject({
      addressLine: "12 MG Road",
      city: "Pune",
      state: "Maharashtra",
      pincode: "411001",
      pan: "ABCDE1234F",
      aadhaar: "234123412346",
      profession: "Salaried",
      bankAccountHolder: "ZZ Joiner Priya",
      bankAccountNumber: "123456789012",
      bankIfsc: "HDFC0001234",
      bankName: "HDFC Bank",
      nomineeName: "ZZ Nominee Arjun",
      nomineeRelationship: "Spouse",
      nomineePhone: "9876543210",
      feeMode: null,
    });
  });

  test("A4 Upload refused by the server shows the reason", async ({ page }, info) => {
    await page.route(
      "**/api/v1/me/application/documents",
      fail(422, "UNSUPPORTED_TYPE", "Only PDF, JPEG or PNG files are accepted.", {
        file: ["Only PDF, JPEG or PNG files are accepted."],
      }),
    );
    await page.goto("/dev-preview/application-profile");
    await page
      .getByLabel("Upload PAN card")
      .setInputFiles({ name: "x.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(page.getByText("Only PDF, JPEG or PNG files are accepted.")).toBeVisible();
    await expect(
      page.getByTestId("doc-slot").filter({ hasText: "PAN card" }).getByText("Not uploaded yet"),
    ).toBeVisible();
    await snap(page, info, "A4-profile-upload-refused");
  });

  test("A5 Joining fee (setting > 0): fee section required before submit", async ({
    page,
  }, info) => {
    let body: Record<string, unknown> | null = null;
    await page.route("**/api/v1/me/application/complete", (r) => {
      body = r.request().postDataJSON();
      return ok({ id: "ap1", status: "active" })(r);
    });
    await page.goto("/dev-preview/application-profile-fee");
    await expect(page.getByText(/Joining fee: ₹2,500/)).toBeVisible();
    await expect(page.getByTestId("doc-slot").getByText(/Uploaded:/)).toHaveCount(4);
    await page.getByLabel("Address", { exact: true }).fill("12 MG Road");
    await page.getByLabel("PIN code").fill("411001");
    await page.getByLabel("PAN", { exact: true }).fill("ABCDE1234F");
    await page.getByLabel("Aadhaar number").fill("234123412346");
    await page.getByLabel("Account number").fill("123456789012");
    await page.getByLabel("IFSC").fill("HDFC0001234");
    await page.getByLabel("Nominee name").fill("ZZ Nominee Arjun");
    const submit = page.getByRole("button", { name: "Submit and activate my account" });
    await expect(submit).toBeDisabled(); // fee reference + date missing
    await snap(page, info, "A5-profile-fee-missing");
    await page.getByLabel("Payment mode").selectOption("Bank transfer");
    await page.getByLabel("Payment reference / UTR").fill("UTR123456789012");
    await page.getByLabel("Paid on").fill("2026-11-21");
    await expect(submit).toBeEnabled();
    await snap(page, info, "A5-profile-fee-ready");
    await submit.click();
    await page.waitForURL(/\/(dashboard|login)/);
    expect(body).toMatchObject({
      feeMode: "Bank transfer",
      feeReference: "UTR123456789012",
      feePaidOn: "2026-11-21",
    });
  });

  test("A6 Server refusal on submit (e.g. missing document) is shown, no navigation", async ({
    page,
  }, info) => {
    await page.route(
      "**/api/v1/me/application/complete",
      fail(422, "INVALID", "upload the required documents: Photograph"),
    );
    await page.goto("/dev-preview/application-profile-fee");
    await page.getByLabel("Address", { exact: true }).fill("12 MG Road");
    await page.getByLabel("PIN code").fill("411001");
    await page.getByLabel("PAN", { exact: true }).fill("ABCDE1234F");
    await page.getByLabel("Aadhaar number").fill("234123412346");
    await page.getByLabel("Account number").fill("123456789012");
    await page.getByLabel("IFSC").fill("HDFC0001234");
    await page.getByLabel("Nominee name").fill("ZZ Nominee Arjun");
    await page.getByLabel("Payment reference / UTR").fill("UTR123456789012");
    await page.getByLabel("Paid on").fill("2026-11-21");
    await page.getByRole("button", { name: "Submit and activate my account" }).click();
    await expect(page.getByRole("alert").first()).toContainText("upload the required documents");
    await expect(page).toHaveURL(/application-profile-fee/);
    await snap(page, info, "A6-profile-server-refusal");
  });
});

/* ------------------------------------------------------------------------------------------------------------------------------------------- */
test.describe("Approval by the sponsor / upline / staff", () => {
  test("T1 Pending requests: approve with confirmation", async ({ page }, info) => {
    let decided: { url: string; body: unknown } | null = null;
    await page.route("**/api/v1/associates/*/decide", (r) => {
      decided = { url: r.request().url(), body: r.request().postDataJSON() };
      return ok({ id: "x", status: "approved" })(r);
    });
    await page.goto("/dev-preview/team-pending");
    const card = page.getByTestId("pending-join-requests");
    await expect(card).toContainText("Pending join requests (2)");
    await expect(page.getByTestId("pending-join-row")).toHaveCount(2);
    await noHorizontalScroll(page);
    await snap(page, info, "T1-team-pending-requests");
    const row = page.getByTestId("pending-join-row").filter({ hasText: "ZZ Joiner Priya" });
    await row.getByRole("button", { name: "Approve" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Approve this join request?");
    await expect(dialog).toContainText("complete their profile");
    await snap(page, info, "T1-approve-dialog");
    await dialog.getByRole("button", { name: "Approve" }).click();
    await expect(card).toContainText("ZZ Joiner Priya was approved");
    expect(decided!.url).toContain("/associates/aaaaaaaa-0000-4000-8000-000000000001/decide");
    expect(decided!.body).toEqual({ approve: true });
    await snap(page, info, "T1-approved");
  });

  test("T2 Pending requests: reject sends the reason", async ({ page }, info) => {
    let body: unknown = null;
    await page.route("**/api/v1/associates/*/decide", (r) => {
      body = r.request().postDataJSON();
      return ok({ id: "x", status: "rejected" })(r);
    });
    await page.goto("/dev-preview/team-pending");
    const row = page.getByTestId("pending-join-row").filter({ hasText: "ZZ Joiner Karan" });
    await row.getByRole("button", { name: "Reject" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Reason (shown to the applicant)").fill("Duplicate registration");
    await snap(page, info, "T2-reject-dialog");
    await dialog.getByRole("button", { name: "Reject" }).click();
    await expect(page.getByTestId("pending-join-requests")).toContainText(
      "ZZ Joiner Karan's request was rejected",
    );
    expect(body).toEqual({ approve: false, reason: "Duplicate registration" });
    await snap(page, info, "T2-rejected");
  });

  test("T3 Refusal from the server (not allowed / already decided) is shown", async ({
    page,
  }, info) => {
    await page.route(
      "**/api/v1/associates/*/decide",
      fail(409, "CONFLICT", "this request was already decided"),
    );
    await page.goto("/dev-preview/team-pending");
    await page
      .getByTestId("pending-join-row")
      .first()
      .getByRole("button", { name: "Approve" })
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
    await expect(page.getByTestId("pending-join-requests")).toContainText(
      "this request was already decided",
    );
    await snap(page, info, "T3-decide-refused");
  });

  test("T4 A viewer who may not decide sees the requests without buttons", async ({
    page,
  }, info) => {
    await page.goto("/dev-preview/team-pending-readonly");
    await expect(page.getByTestId("pending-join-row")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reject" })).toHaveCount(0);
    await snap(page, info, "T4-team-pending-readonly");
  });

  test("T5 Associate profile: the sponsor (no edit permission) gets Approve / Reject", async ({
    page,
  }, info) => {
    await page.goto("/dev-preview/associate-pending-sponsor");
    await expect(page.getByTestId("join-pending")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reject" })).toBeVisible();
    await noHorizontalScroll(page);
    await snap(page, info, "T5-associate-pending-sponsor");
  });

  test("T6 Associate profile: registration details card (Aadhaar and bank masked)", async ({
    page,
  }, info) => {
    await page.goto("/dev-preview/associate-onboarding-card");
    const card = page.getByTestId("onboarding-card");
    await expect(card).toContainText("Registration profile");
    await expect(card).toContainText("XXXX XXXX 2346");
    await expect(card).toContainText("XXXX9012");
    await expect(card).toContainText("ABCDE1234F");
    await expect(card).toContainText("ZZ Nominee Arjun");
    await expect(card).toContainText("₹2,500");
    await expect(card).toContainText("PAN card: pan.pdf");
    await expect(card).not.toContainText("234123412346");
    await noHorizontalScroll(page);
    await snap(page, info, "T6-associate-onboarding-card");
  });
});

/* ------------------------------------------------------------------------------------------------------------------------------------------- */
test.describe("Console health", () => {
  const PAGES = [
    `/join?code=${CODE}`,
    "/join",
    "/login",
    "/dev-preview/application-waiting",
    "/dev-preview/application-rejected",
    "/dev-preview/application-profile",
    "/dev-preview/application-profile-fee",
    "/dev-preview/team-pending",
    "/dev-preview/team-pending-readonly",
    "/dev-preview/associate-pending-sponsor",
    "/dev-preview/associate-onboarding-card",
    "/dev-preview/team-pending-staff",
    "/dev-preview/associate-pending-staff",
  ];
  test("C1 No browser errors on any onboarding screen", async ({ page }) => {
    await mockSponsor(page);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`${page.url()} :: ${m.text()}`);
    });
    for (const p of PAGES) {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
    }
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

/* ------------------------------------------------------------------------------------------------------------------------------------------- */
test.describe("Assign a booking after approval (pop-up)", () => {
  const P1 = "bbbbbbbb-0000-4000-8000-000000000001";
  const P2 = "bbbbbbbb-0000-4000-8000-000000000002";
  const PLOTS = [
    {
      id: "p-101",
      plotNo: "A-101",
      size: "30x40",
      area: 1200,
      rate: 1500000,
      facing: "East",
      isCorner: false,
      premium: null,
    },
    {
      id: "p-102",
      plotNo: "A-102",
      size: "30x50",
      area: 1500,
      rate: 1800000,
      facing: "North",
      isCorner: true,
      premium: 50000,
    },
    {
      id: "p-205",
      plotNo: "B-205",
      size: "40x60",
      area: 2400,
      rate: 2600000,
      facing: "West",
      isCorner: false,
      premium: null,
    },
  ];
  type Calls = {
    customers: unknown[];
    reserve: unknown[];
    confirm: { url: string; body: unknown }[];
    list: number;
  };
  /** Mocks every API the pop-up uses; returns a log of what the browser sent. */
  async function mockBooking(page: Page, opts: { failConfirmOnce?: boolean } = {}) {
    const calls: Calls = { customers: [], reserve: [], confirm: [], list: 0 };
    let confirmFailed = false;
    await page.route("**/api/v1/associates/*/decide", ok({ id: "x", status: "approved" }));
    await page.route("**/api/v1/bookings/available-plots*", (r) => {
      const project = new URL(r.request().url()).searchParams.get("project");
      return ok({ plots: project === P2 ? [] : PLOTS })(r);
    });
    await page.route("**/api/v1/customers*", (r) => {
      if (r.request().method() === "POST") {
        calls.customers.push(r.request().postDataJSON());
        return ok({ id: "cust-new" }, 201)(r);
      }
      calls.list += 1;
      return ok({
        customers: [
          {
            id: "cust-ex1",
            name: "ZZ Existing Customer Rakesh",
            phone: "9811000001",
            email: null,
            sourceId: null,
            sourceLabel: "",
            documentCount: 2,
            lastUploadedAt: null,
          },
          {
            id: "cust-ex2",
            name: "ZZ Existing Customer Sana",
            phone: null,
            email: "sana@example.com",
            sourceId: null,
            sourceLabel: "",
            documentCount: 0,
            lastUploadedAt: null,
          },
        ],
      })(r);
    });
    await page.route("**/api/v1/bookings/reserve", (r) => {
      calls.reserve.push(r.request().postDataJSON());
      return ok({ id: "bk-1" }, 201)(r);
    });
    await page.route("**/api/v1/bookings/*/confirm", (r) => {
      calls.confirm.push({ url: r.request().url(), body: r.request().postDataJSON() });
      if (opts.failConfirmOnce && !confirmFailed) {
        confirmFailed = true;
        return fail(409, "CONFLICT", "the reservation has expired")(r);
      }
      return ok({ id: "bk-1" })(r);
    });
    return calls;
  }
  async function approveFirst(page: Page) {
    await page
      .getByTestId("pending-join-row")
      .filter({ hasText: "ZZ Joiner Priya" })
      .getByRole("button", { name: "Approve" })
      .click();
    await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  }
  const popup = (page: Page) => page.getByTestId("assign-booking-dialog");
  const ASSOC = "aaaaaaaa-0000-4000-8000-000000000001";

  test("B1 Staff approve → pop-up → new customer → plot → price → booking saved", async ({
    page,
  }, info) => {
    const calls = await mockBooking(page);
    await page.goto("/dev-preview/team-pending-staff");
    await approveFirst(page);
    await expect(popup(page)).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: "Assign a booking to ZZ Joiner Priya" }),
    ).toBeVisible();
    await expect(
      page.getByRole("list", { name: "Available plots" }).getByRole("button"),
    ).toHaveCount(3);
    const save = page.getByTestId("assign-save");
    await expect(save).toBeDisabled();
    await snap(page, info, "B1-popup-opened-after-approve");

    await page.getByRole("button", { name: /A-102/ }).click();
    await expect(page.getByRole("button", { name: /A-102/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByLabel("Rate")).toHaveValue("1800000"); // prefilled from the plot
    await page.getByLabel("Customer name").fill("ZZ New Customer Vivek");
    await page.getByLabel("Customer mobile (optional)").fill("9822000002");
    await page.getByLabel("Customer PAN (optional)").fill("ABCDE1234F");
    await page.getByLabel("Discount").fill("25000");
    await expect(save).toBeDisabled(); // payment plan missing
    await page.getByLabel("Full Payment").check();
    await expect(save).toBeEnabled();
    await snap(page, info, "B1-popup-filled");

    await save.click();
    await expect(page.getByTestId("assign-booking-done")).toContainText(
      "ZZ Joiner Priya as the selling associate",
    );
    await expect(page.getByTestId("assign-open-booking")).toHaveAttribute("href", "/bookings/bk-1");
    expect(calls.customers).toEqual([
      {
        name: "ZZ New Customer Vivek",
        phone: "9822000002",
        email: null,
        aadhaar: null,
        pan: "ABCDE1234F",
        origin: "associate_booking",
        associateId: ASSOC,
      },
    ]);
    expect(calls.reserve).toEqual([
      { plotId: "p-102", customerId: "cust-new", associateId: ASSOC },
    ]);
    expect(calls.confirm).toHaveLength(1);
    expect(calls.confirm[0]!.url).toContain("/bookings/bk-1/confirm");
    expect(calls.confirm[0]!.body).toEqual({ rate: 1800000, discount: 25000, paymentPlan: "full" });
    await snap(page, info, "B1-booking-assigned");
    await page.getByRole("button", { name: "Done" }).click();
    await expect(popup(page)).toHaveCount(0);
  });

  test("B2 Existing customer: no new customer is created", async ({ page }, info) => {
    const calls = await mockBooking(page);
    await page.goto("/dev-preview/team-pending-staff");
    await approveFirst(page);
    await page.getByRole("button", { name: /A-101/ }).click();
    await page.getByLabel("Existing customer").check();
    await expect(page.getByRole("list", { name: "Customers" })).toContainText(
      "ZZ Existing Customer Rakesh",
    );
    await page.getByLabel(/ZZ Existing Customer Rakesh/).check();
    await page.getByLabel("EMI", { exact: true }).check();
    await snap(page, info, "B2-popup-existing-customer");
    await page.getByTestId("assign-save").click();
    await expect(page.getByTestId("assign-booking-done")).toBeVisible();
    expect(calls.customers).toEqual([]);
    expect(calls.reserve).toEqual([
      { plotId: "p-101", customerId: "cust-ex1", associateId: ASSOC },
    ]);
    expect(calls.confirm[0]!.body).toEqual({ rate: 1500000, discount: 0, paymentPlan: "emi" });
  });

  test("B3 Skip for now: closes the pop-up, nothing is booked", async ({ page }, info) => {
    const calls = await mockBooking(page);
    await page.goto("/dev-preview/team-pending-staff");
    await approveFirst(page);
    await expect(popup(page)).toBeVisible();
    await page.getByTestId("assign-skip").click();
    await expect(popup(page)).toHaveCount(0);
    await expect(page.getByTestId("pending-join-requests")).toContainText(
      "ZZ Joiner Priya was approved",
    );
    expect(calls.customers.length + calls.reserve.length + calls.confirm.length).toBe(0);
    await snap(page, info, "B3-skipped");
  });

  test("B4 A failed step can be retried without creating anything twice", async ({
    page,
  }, info) => {
    const calls = await mockBooking(page, { failConfirmOnce: true });
    await page.goto("/dev-preview/team-pending-staff");
    await approveFirst(page);
    await page.getByRole("button", { name: /B-205/ }).click();
    await page.getByLabel("Customer name").fill("ZZ Retry Customer");
    await page.getByLabel("Full Payment").check();
    await page.getByTestId("assign-save").click();
    await expect(popup(page).getByRole("alert").first()).toContainText(
      "the reservation has expired",
    );
    await expect(popup(page).getByRole("alert").first()).toContainText("nothing is created twice");
    await expect(page.getByLabel("Customer name")).toBeDisabled(); // customer already saved → locked
    await snap(page, info, "B4-step-failed");
    await page.getByTestId("assign-save").click();
    await expect(page.getByTestId("assign-booking-done")).toBeVisible();
    expect(calls.customers).toHaveLength(1);
    expect(calls.reserve).toHaveLength(1);
    expect(calls.confirm).toHaveLength(2);
    await snap(page, info, "B4-retry-succeeded");
  });

  test("B5 Project switch reloads plots; filter; project without free plots", async ({
    page,
  }, info) => {
    await mockBooking(page);
    await page.goto("/dev-preview/team-pending-staff");
    await approveFirst(page);
    const list = page.getByRole("list", { name: "Available plots" });
    await expect(list.getByRole("button")).toHaveCount(3);
    await page.getByLabel("Filter plots by number").fill("b-2");
    await expect(list.getByRole("button")).toHaveCount(1);
    await expect(list).toContainText("B-205");
    await popup(page).getByLabel("Project", { exact: true }).selectOption(P2);
    await expect(page.getByText("No available plots")).toBeVisible();
    await expect(page.getByTestId("assign-save")).toBeDisabled();
    await snap(page, info, "B5-no-available-plots");
    await popup(page).getByLabel("Project", { exact: true }).selectOption(P1);
    await page.getByLabel("Filter plots by number").fill("");
    await expect(list.getByRole("button")).toHaveCount(3);
  });

  test("B6 Associate profile: staff approve → the same pop-up opens", async ({ page }, info) => {
    await mockBooking(page);
    await page.goto("/dev-preview/associate-pending-staff");
    await page.getByRole("button", { name: "Approve" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
    await expect(
      page.getByRole("dialog", { name: "Assign a booking to ZZ Joiner Priya" }),
    ).toBeVisible();
    await expect(popup(page)).toBeVisible();
    await noHorizontalScroll(page);
    await snap(page, info, "B6-associate-profile-popup");
  });

  test("B7 Sponsor (no full booking access) approves: no booking pop-up", async ({
    page,
  }, info) => {
    await page.route("**/api/v1/associates/*/decide", ok({ id: "x", status: "approved" }));
    await page.goto("/dev-preview/team-pending");
    await approveFirst(page);
    await expect(page.getByTestId("pending-join-requests")).toContainText(
      "ZZ Joiner Priya was approved",
    );
    await expect(popup(page)).toHaveCount(0);
    await snap(page, info, "B7-sponsor-no-popup");
  });
});
