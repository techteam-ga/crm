import { expect, type Page } from "@playwright/test";

/** Body rows of the (single) data table on a finance screen. */
export const rows = (page: Page) => page.locator("tbody tr");

/**
 * Click an export link and capture the download. Chromium does not route anchor downloads through page.route, so the proof is: the link's
 * href (a) is the list's own export route, (b) carries the CURRENT filters and the chosen format and no page number, and (c) clicking it makes the
 * browser start a file download (the response is an attachment). The file content itself is covered by the unit tests (xlsx / pdf builders).
 */
export async function exportDownload(
  page: Page,
  kind: "xlsx" | "pdf",
  route: string,
): Promise<{ url: URL; filename: string }> {
  const link = page.getByTestId(`export-${kind}`);
  const href = await link.getAttribute("href");
  expect(href).toContain(`/api/v1/${route}/export?`);
  const url = new URL(href as string, "http://localhost");
  expect(url.searchParams.get("format")).toBe(kind);
  expect(url.searchParams.has("page")).toBe(false);
  const dl = page.waitForEvent("download");
  await link.click();
  const d = await dl;
  return { url, filename: d.suggestedFilename() };
}

/** Finance list tables do not show Excel / PDF buttons (owner request 2026-11-24); the export routes remain. */
export async function expectNoExportButtons(page: Page) {
  await expect(page.getByTestId("export-xlsx")).toHaveCount(0);
  await expect(page.getByTestId("export-pdf")).toHaveCount(0);
}

/** Submit the GET filter form on the page and wait for the URL to carry a query. */
export async function applyFilter(page: Page) {
  await Promise.all([page.waitForURL(/\?/), page.getByRole("button", { name: "Filter" }).click()]);
}
