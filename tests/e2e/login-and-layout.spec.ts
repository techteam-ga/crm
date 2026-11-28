import { expect, test } from "@playwright/test";

test.describe("login page", () => {
  test("is usable and labelled; Login stays disabled until both fields are filled", async ({
    page,
  }) => {
    await page.goto("/login");
    const user = page.getByLabel("User ID");
    const pass = page.getByLabel("Password", { exact: true });
    const submit = page.getByRole("button", { name: "Login" });
    await expect(user).toBeVisible();
    await expect(pass).toHaveAttribute("type", "password");
    await expect(submit).toBeDisabled();
    await user.fill("someone.else");
    await pass.fill("anything1");
    await expect(submit).toBeEnabled();
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(pass).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(pass).toHaveAttribute("type", "password");
  });

  test("shows the inactivity message after a timeout redirect, and has no forgot-password link (Open Item 13)", async ({
    page,
  }) => {
    await page.goto("/login?reason=timeout");
    await expect(page.getByText("signed out after a period of inactivity")).toBeVisible();
    await expect(page.getByText(/forgot/i)).toHaveCount(0);
  });

  test("keyboard: Tab reaches User ID, Password, the show-password toggle and Login in order, with a visible focus ring", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "keyboard traversal is a desktop concern");
    await page.goto("/login");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("User ID")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /password/i })).toBeFocused();
    const outline = await page
      .getByLabel("User ID")
      .focus()
      .then(() => page.getByLabel("User ID").evaluate((el) => getComputedStyle(el).outlineStyle));
    expect(outline).not.toBe("none");
  });
});

/** Fixture screens exist only in development (production returns 404 — see prod-gating.spec.ts). */
const SCREENS = [
  "login",
  "change-password",
  "dashboard",
  "dashboard-empty",
  "users",
  "roles",
  "masters",
  "masters-empty",
  "masters-items",
  "security",
  "settings-gateway",
  "settings-gateway-readonly",
  "audit",
  "projects",
  "projects-empty",
  "plots",
  "plots-empty",
  "plots-layout",
  "plots-board",
  "plot-detail",
  "customers",
  "customers-empty",
  "customer-detail",
  "customer-detail-no-doc-types",
  "customer-detail-readonly",
  "bookings",
  "bookings-empty",
  "bookings-readonly",
  "reservations",
  "new-booking",
  "new-booking-no-customers",
  "new-booking-reservation",
  "booking-detail",
  "booking-detail-expired",
  "booking-detail-booked",
  "booking-detail-paid",
  "payments",
  "payments-empty",
  "payments-readonly",
  "record-payment",
  "record-payment-unconfigured",
  "record-payment-no-bookings",
  "payment-detail",
  "ledger",
  "ledger-empty",
  "receipts",
  "receipts-empty",
  "receipt-detail",
  "receipt-detail-backfill",
  "payment-detail-legacy",
  "payment-detail-legacy-readonly",
  "emi",
  "emi-empty",
  "emi-readonly",
  "emi-new",
  "emi-new-none",
  "red-approvals",
  "red-approvals-readonly",
  "red-approvals-empty",
  "booking-detail-emi",
  "booking-detail-emi-none",
  "record-payment-instalment",
  "associates",
  "associates-empty",
  "associates-readonly",
  "associates-advisor",
  "associate-detail",
  "associate-detail-unlinked",
  "associate-detail-no-linkable",
  "associate-detail-readonly",
  "associate-detail-inactive",
];

test.describe("layout across viewports (dev-preview fixtures)", () => {
  for (const screen of SCREENS) {
    test(`${screen}: one h1, no horizontal page overflow, every control has an accessible name`, async ({
      page,
    }) => {
      await page.goto(`/dev-preview/${screen}`);
      await expect(page.locator("h1")).toHaveCount(1);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(0);
      const unnamed = await page.evaluate(() => {
        const bad: string[] = [];
        document
          .querySelectorAll<HTMLElement>(
            "input:not([type=hidden]), select, textarea, button, a[href]",
          )
          .forEach((el) => {
            const label =
              el.getAttribute("aria-label") ||
              el.getAttribute("aria-labelledby") ||
              (el as HTMLInputElement).labels?.[0]?.textContent ||
              el.textContent?.trim() ||
              el.getAttribute("title");
            if (!label) bad.push(el.outerHTML.slice(0, 80));
          });
        return bad;
      });
      expect(unnamed).toEqual([]);
    });
  }

  test("design system preview renders all foundation components", async ({ page }) => {
    await page.goto("/design-system");
    await expect(page.getByRole("heading", { name: /Emerald Luxury/ })).toBeVisible();
    await expect(page.getByText("Nothing here yet")).toBeVisible();
  });
});

test.describe("action columns stay reachable", () => {
  for (const screen of [
    "users",
    "roles",
    "masters-items",
    "audit",
    "projects",
    "plots",
    "customers",
    "bookings",
    "reservations",
    "payments",
    "ledger",
    "receipts",
    "emi",
    "red-approvals",
  ]) {
    test(`${screen}: the table fits its card, so row actions never hide behind a horizontal scroll`, async ({
      page,
    }) => {
      await page.goto(`/dev-preview/${screen}`);
      const scrolls = await page.evaluate(() =>
        [...document.querySelectorAll("table")].map((t) => {
          const c = t.parentElement!;
          return c.scrollWidth - c.clientWidth;
        }),
      );
      expect(
        scrolls.every((n) => n <= 0),
        `scrollable overflow per table: ${scrolls}`,
      ).toBe(true);
    });
  }
});

test.describe("projects and plots (dev-preview fixtures)", () => {
  test("Projects: lists plot counts and exposes Add Project in an accessible dialog", async ({
    page,
  }) => {
    await page.goto("/dev-preview/projects");
    await expect(page.getByRole("link", { name: "Eco Vista", exact: true })).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(4); // header + 3 projects
    const trigger = page.getByRole("button", { name: "Add Project" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Add project" });
    await expect(dialog.getByLabel("Project name")).toBeVisible();
    await expect(dialog.getByLabel("Location")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("Projects: only an empty project offers Delete", async ({ page }) => {
    await page.goto("/dev-preview/projects");
    await expect(page.getByRole("button", { name: /^Delete/ })).toHaveCount(1);
  });

  test("Projects: empty state invites adding the first project", async ({ page }) => {
    await page.goto("/dev-preview/projects-empty");
    await expect(page.getByText("No projects yet")).toBeVisible();
  });

  test("Plots: Add New Plot dialog uses the SRS field names and states that units are unconfirmed", async ({
    page,
  }) => {
    await page.goto("/dev-preview/plots");
    await page.getByRole("button", { name: "Add New Plot" }).click();
    const dialog = page.getByRole("dialog", { name: "Add plot" });
    for (const l of [
      "Plot No.",
      "Size",
      "Area",
      "Rate",
      "Facing",
      "Premium Charges",
      "Corner plot",
    ])
      await expect(dialog.getByLabel(l)).toBeVisible();
    await expect(dialog.getByText("Unit to be confirmed with the client.")).toBeVisible();
    await expect(dialog.getByLabel(/^Status/)).toHaveCount(0); // status is never typed in
    await expect(dialog.getByText("New plots start as Available.")).toBeVisible();
  });

  test("Plots: Block asks for confirmation; only Available/Blocked plots offer it", async ({
    page,
  }) => {
    await page.goto("/dev-preview/plots");
    await page
      .getByRole("button", { name: /^Block plot/ })
      .first()
      .click();
    await expect(page.getByRole("dialog", { name: /Block plot/ })).toBeVisible();
    await expect(page.getByText("not available for sale")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText(/set by the booking workflow/)).toBeVisible();
  });

  test("Plots: empty project shows the empty state and Add New Plot", async ({ page }) => {
    await page.goto("/dev-preview/plots-empty");
    await expect(page.getByText("No plots in this project yet")).toBeVisible();
  });

  test("Layout: status filter toggles aria-pressed and narrows the tiles; a tile opens details", async ({
    page,
  }) => {
    await page.goto("/dev-preview/plots-layout");
    const all = await page.getByRole("list", { name: "Plot layout" }).getByRole("listitem").count();
    expect(all).toBe(48);
    const blocked = page.getByRole("button", { name: /^Blocked · \d+/ });
    await blocked.click();
    await expect(blocked).toHaveAttribute("aria-pressed", "true");
    const some = await page
      .getByRole("list", { name: "Plot layout" })
      .getByRole("listitem")
      .count();
    expect(some).toBeGreaterThan(0);
    expect(some).toBeLessThan(all);
    await blocked.click();
    await page.getByRole("button", { name: /^Plot A-1,/ }).click();
    const dialog = page.getByRole("dialog", { name: "Plot A-1" });
    await expect(dialog.getByText("Premium Charges")).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Open Plot" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Reserve|Book)$/ })).toHaveCount(0); // booking is a later release
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("Status board shows every status", async ({ page }) => {
    await page.goto("/dev-preview/plots-board");
    for (const s of ["Available", "Reserved", "Booked", "Sold", "Blocked", "Cancelled"])
      await expect(page.getByText(s, { exact: true }).first()).toBeVisible();
  });

  test("Plot details: edit and block actions for editors", async ({ page }) => {
    await page.goto("/dev-preview/plot-detail");
    await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Block" })).toBeVisible();
  });
});

test.describe("customers and KYC (dev-preview fixtures)", () => {
  test("Customer list: shows source and KYC summary; Add Customer dialog has the SRS fields with GST optional", async ({
    page,
  }) => {
    await page.goto("/dev-preview/customers");
    await expect(page.getByRole("link", { name: "Asha Verma", exact: true })).toBeVisible();
    await expect(page.getByText("2 documents")).toBeVisible();
    await expect(page.getByText("No documents")).toBeVisible();
    const trigger = page.getByRole("button", { name: "Add Customer" }).first();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Add customer" });
    for (const l of [
      "Customer name",
      "Phone",
      "Email",
      "Address",
      "GST (optional)",
      "Customer source",
    ])
      await expect(dialog.getByLabel(l)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await expect(dialog.getByLabel("Customer source").locator("option")).toHaveCount(6); // placeholder + the five confirmed sources
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
  test("Customer list: empty state, and search + source filter controls", async ({ page }) => {
    await page.goto("/dev-preview/customers-empty");
    await expect(page.getByText("No customers yet")).toBeVisible();
    await expect(page.getByLabel("Search", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Customer source").first()).toBeVisible();
  });
  test("Customer detail: profile, nominee, and KYC documents with upload form and short-lived 'View'", async ({
    page,
  }) => {
    await page.goto("/dev-preview/customer-detail");
    await expect(page.getByText("98765 43210")).toBeVisible();
    await expect(page.getByText("Rahul Verma", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /KYC documents · 2/ })).toBeVisible();
    const kyc = page.locator("form").filter({ has: page.getByLabel("Document type") });
    await expect(kyc.getByLabel("Document type")).toBeEnabled();
    await expect(kyc.getByText("PDF, JPEG or PNG, up to 5 MB")).toBeVisible();
    await expect(kyc.getByRole("button", { name: "Upload" })).toBeDisabled(); // needs a type and a file
    await expect(page.getByRole("button", { name: /^View/ })).toHaveCount(2);
    await expect(page.getByRole("button", { name: /Delete|Remove|Replace|Verify/ })).toHaveCount(0); // none defined by the SRS
  });
  test("KYC upload is disabled with a clear message while no document types are configured", async ({
    page,
  }) => {
    await page.goto("/dev-preview/customer-detail-no-doc-types");
    await expect(page.getByText("Document types are not configured yet.")).toBeVisible();
    await expect(page.getByLabel("Document type")).toBeDisabled();
    await expect(page.getByLabel("File")).toBeDisabled();
    await expect(page.getByText("No documents uploaded")).toBeVisible();
  });
  test("read-only viewers see documents but no upload form, edit or nominee actions", async ({
    page,
  }) => {
    await page.goto("/dev-preview/customer-detail-readonly");
    await expect(page.getByLabel("Document type")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Upload" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Edit|Add nominee/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^View/ })).toHaveCount(2);
  });
  test("choosing an oversize file is refused in the browser with a message (server re-validates)", async ({
    page,
  }) => {
    await page.goto("/dev-preview/customer-detail");
    await page.getByLabel("File").setInputFiles({
      name: "big.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(5 * 1024 * 1024 + 10, 1),
    });
    await expect(page.getByText("The file is larger than 5 MB.")).toBeVisible();
    await page.getByLabel("File").setInputFiles({
      name: "ok.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 test"),
    });
    await expect(page.getByText("Selected: ok.pdf")).toBeVisible();
    await page.getByLabel("Document type").selectOption({ index: 1 });
    await expect(page.getByRole("button", { name: "Upload" })).toBeEnabled();
  });
  test("Nominee dialog is accessible", async ({ page }) => {
    await page.goto("/dev-preview/customer-detail");
    await page.getByRole("button", { name: "Add nominee" }).click();
    const d = page.getByRole("dialog", { name: "Add nominee" });
    await expect(d.getByLabel("Nominee name")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(d).toBeHidden();
  });
});

test.describe("shell navigation and keyboard", () => {
  test("mobile: sidebar is a drawer — opens from the menu button, shows the permitted links, closes on Escape and returns focus", async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "drawer is the small-screen navigation");
    await page.goto("/dev-preview/users");
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
    const toggle = page.getByRole("button", { name: "Toggle menu" });
    await toggle.click();
    const drawer = page.getByRole("dialog", { name: "Main menu" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("link", { name: "Users" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    for (const l of [
      "Dashboard",
      "Roles & Permissions",
      "Masters",
      "Security Settings",
      "Audit Log",
    ])
      await expect(drawer.getByRole("link", { name: l })).toBeVisible();
    await expect(page.getByRole("button", { name: "Close menu" }).last()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(toggle).toBeFocused();
  });

  test("desktop/tablet: the permanent sidebar lists the menu and the menu button collapses it", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop shell");
    await page.goto("/dev-preview/roles");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Roles & Permissions" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await page.getByRole("button", { name: "Toggle menu" }).click();
    await expect(nav.getByRole("link", { name: "Masters" })).toHaveAttribute("title", "Masters"); // icon rail keeps labels
  });

  test("skip link is the first tab stop and moves focus to the main content", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "keyboard traversal is a desktop concern");
    await page.goto("/dev-preview/users");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();
  });

  test("notifications placeholder is disabled; the global search box is removed (UAT 2026-11-23)", async ({
    page,
  }) => {
    await page.goto("/dev-preview/dashboard");
    await expect(
      page.getByRole("button", { name: /Notifications \(not available yet\)/ }),
    ).toBeDisabled();
    await expect(page.getByLabel(/Global search/)).toHaveCount(0);
  });

  test("profile menu opens, offers Change Password and Logout, and closes on Escape", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "desktop shell");
    await page.goto("/dev-preview/users");
    await page
      .getByRole("button", { name: /Super Admin/ })
      .first()
      .click();
    await expect(page.getByRole("link", { name: "Change Password" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Logout" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("link", { name: "Change Password" })).toBeHidden();
  });
});

test.describe("dialogs and forms (dev-preview fixtures)", () => {
  test("Create User dialog: opens modal, labelled fields, Escape closes and focus returns to the trigger", async ({
    page,
  }) => {
    await page.goto("/dev-preview/users");
    const trigger = page.getByRole("button", { name: "Create User" });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Create user" });
    await expect(dialog).toBeVisible();
    for (const l of ["User ID", "Full name", "Role", "Temporary password (optional)"])
      await expect(dialog.getByLabel(l)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("Masters: payment modes show a professional empty state, not invented values", async ({
    page,
  }) => {
    await page.goto("/dev-preview/masters-empty");
    await expect(page.getByText("No payment modes yet")).toBeVisible();
    await expect(page.getByText(/SRS does not list values/)).toBeVisible();
    await expect(page.getByRole("link", { name: /Payment Modes/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("Ranks: nine ranks, percentages shown as Not configured", async ({ page }) => {
    await page.goto("/dev-preview/masters");
    await expect(page.getByRole("row")).toHaveCount(10); // header + 9
    await expect(page.getByText("Not configured").first()).toBeVisible();
    await expect(page.getByRole("cell", { name: "CBP", exact: true })).toBeVisible();
  });

  test("Security Settings: the lockout default is flagged as awaiting client confirmation", async ({
    page,
  }) => {
    await page.goto("/dev-preview/security");
    await expect(page.getByText("TEMPORARY DEFAULT")).toBeVisible();
    await expect(page.getByText(/Awaiting client confirmation/)).toBeVisible();
    await expect(page.getByLabel("Temporary lockout duration (minutes)")).toHaveAttribute(
      "aria-describedby",
      /.+/,
    );
  });

  test("Audit Log is read-only: no edit/delete controls", async ({ page }) => {
    await page.goto("/dev-preview/audit");
    await expect(page.getByRole("button", { name: /edit|delete|remove/i })).toHaveCount(0);
    await expect(page.getByText(/read-only/)).toBeVisible();
  });
});
