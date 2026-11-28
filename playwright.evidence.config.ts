import base from "./playwright.config";
import { defineConfig } from "@playwright/test";

/** Same suite as playwright.config.ts, but every test keeps a screenshot + trace as evidence (test-results/evidence). */
export default defineConfig({
  ...base,
  outputDir: "test-results/evidence",
  reporter: [["list"], ["html", { outputFolder: "test-results/evidence-report", open: "never" }], ["json", { outputFile: "test-results/evidence.json" }]],
  use: { ...base.use, screenshot: "on", trace: "on" },
});
