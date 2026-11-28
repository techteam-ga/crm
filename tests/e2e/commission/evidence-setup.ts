import fs from "node:fs";
import path from "node:path";

/**
 * Global setup: start every run from an empty evidence folder so no screenshot from an earlier run (or an older folder layout) is mistaken for
 * this run's evidence. Only test-evidence/commission is touched (generated, git-ignored).
 */
export default function setup() {
  const root = path.resolve("test-evidence", "commission");
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
}
