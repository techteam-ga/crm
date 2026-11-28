import fs from "node:fs";
import path from "node:path";
import type { FullResult, Reporter, Suite } from "@playwright/test/reporter";

const ROOT = path.join("test-evidence", "commission");

/**
 * Reporter: at the end of the run write test-evidence/commission/INDEX.md, the table of contents of the evidence tree
 * (screen → role → viewport → numbered screenshots) and the result of every test, so a reviewer can browse without the HTML report.
 */
export default class EvidenceIndex implements Reporter {
  private suite?: Suite;

  onBegin(_config: unknown, suite: Suite) {
    this.suite = suite;
  }

  onEnd(result: FullResult) {
    const root = path.resolve(ROOT);
    fs.mkdirSync(root, { recursive: true });
    const tests = this.suite?.allTests() ?? [];
    const ran = tests.filter((t) => t.outcome() !== "skipped");
    const n = (o: string) => ran.filter((t) => t.outcome() === o).length;

    const body: string[] = [];
    body.push("## Test results", "", `Run status: **${result.status}** · ${Math.round(result.duration / 1000)} s`, "");
    body.push(`Passed ${n("expected")} · Failed ${n("unexpected")} · Flaky (passed on retry) ${n("flaky")} · Ran ${ran.length} (skipped by design ${tests.length - ran.length})`, "");
    body.push("| Spec | Test | Viewport | Result | Notes |", "|---|---|---|---|---|");
    const cell = (s: string) => s.replace(/\|/g, "/").replace(/\r?\n/g, " ");
    for (const t of ran) {
      const project = t.parent.project()?.name ?? "";
      const label = { expected: "passed", unexpected: "FAILED", flaky: "flaky" }[t.outcome() as string] ?? t.outcome();
      // a pass that carries a caveat (e.g. pending-migration) must not read as a clean pass
      const notes = [...t.annotations, ...(t.results.at(-1)?.annotations ?? [])]
        .filter((a) => a.type !== "skip")
        .map((a) => `**${a.type}**: ${a.description ?? ""}`);
      const err = t.outcome() === "unexpected" ? (t.results.at(-1)?.error?.message ?? "").split("\n")[0] : "";
      body.push(`| ${path.basename(t.location.file)} | ${cell(t.title)} | ${project} | ${label} | ${cell([...new Set(notes)].join("; ") || err)} |`);
    }
    body.push("");

    body.push("## Screenshots (screen / role / viewport)", "");
    let total = 0;
    const dirs = (p: string) =>
      fs.existsSync(p)
        ? fs
            .readdirSync(p, { withFileTypes: true })
            .filter((d) => d.isDirectory() && d.name !== "html-report")
            .map((d) => d.name)
            .sort()
        : [];
    for (const screen of dirs(root)) {
      body.push(`### ${screen}`, "");
      for (const role of dirs(path.join(root, screen))) {
        for (const vp of dirs(path.join(root, screen, role))) {
          const files = fs.readdirSync(path.join(root, screen, role, vp)).filter((f) => f.endsWith(".png")).sort();
          total += files.length;
          body.push(`- **${role}** · ${vp} (${files.length})`);
          for (const f of files) body.push(`  - [${f}](${[screen, role, vp, f].map(encodeURIComponent).join("/")})`);
        }
      }
      body.push("");
    }

    const head = [
      "# Commission module — test evidence",
      "",
      `Generated ${new Date().toISOString()} by \`npx playwright test -c playwright.commission.config.ts\`.`,
      "",
      `Screenshots: ${total} · HTML report: [html-report/index.html](html-report/index.html) · Raw results: results.json`,
      "",
      "Layout: `<NN-screen>/<role>/<viewport>/<NN-step>.png` (viewports: desktop 1280, tablet 768, mobile 375).",
      "",
    ];
    fs.writeFileSync(path.join(root, "INDEX.md"), [...head, ...body].join("\n"));
  }

  printsToStdio() {
    return false;
  }
}
