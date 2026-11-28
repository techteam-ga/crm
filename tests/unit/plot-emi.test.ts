// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlotEmiSection, EmiTileDot, emiAriaLabel } from "@/components/features/plots/plot-emi";
import { PlotLayoutView } from "@/components/features/plots/plot-layout";
import {
  combinePlotEmi,
  type EmiAmountsView,
  type EmiHealthView,
  type PlotEmiIndicator,
} from "@/lib/emi";
import { PLOT_PANELS, type PlotView } from "@/lib/plots";

/** FR-EMI-005 — plot-level EMI indicator: pure join, rendered output and static guarantees. No database, no network. */
const root = path.resolve(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const h = (
  bookingId: string,
  colour: EmiHealthView["colour"],
  o: Partial<EmiHealthView> = {},
): EmiHealthView => ({
  bookingId,
  customerId: "c",
  instalmentCount: 4,
  missedTotal: 0,
  missedRun: 0,
  colour,
  ...o,
});
const a = (bookingId: string, o: Partial<EmiAmountsView> = {}): EmiAmountsView => ({
  bookingId,
  instalmentCount: 4,
  scheduledTotal: 400,
  paidAmount: 100,
  unpaidAmount: 300,
  overdueAmount: 0,
  overdueCount: 0,
  nextDueDate: "2026-11-03",
  isClosed: false,
  ...o,
});

describe("combinePlotEmi: a join of existing database results, nothing calculated", () => {
  it("maps each colour exactly (green, orange, yellow, red) and keeps the plot -> booking link", () => {
    const rows = (["green", "orange", "yellow", "red"] as const).map((c, i) => ({
      id: "b" + i,
      plotId: "p" + i,
      c,
    }));
    const out = combinePlotEmi(
      rows.map((r) => ({ id: r.id, plotId: r.plotId })),
      rows.map((r) => h(r.id, r.c)),
      rows.map((r) => a(r.id)),
    );
    expect(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.colour]))).toEqual({
      p0: "green",
      p1: "orange",
      p2: "yellow",
      p3: "red",
    });
    expect(out.p3.bookingId).toBe("b3");
  });
  it("a missing colour (CD-8) stays null: it is never classified", () => {
    const out = combinePlotEmi(
      [{ id: "b", plotId: "p" }],
      [h("b", null, { missedTotal: 2, missedRun: 1 })],
      [a("b")],
    );
    expect(out.p.colour).toBeNull();
  });
  it("carries the overdue amount, overdue count, next due date and missed total straight from the existing views", () => {
    const out = combinePlotEmi(
      [{ id: "b", plotId: "p" }],
      [h("b", "yellow", { missedTotal: 2 })],
      [a("b", { overdueAmount: 450.75, overdueCount: 2, nextDueDate: "2026-12-01" })],
    );
    expect(out.p).toMatchObject({
      overdueAmount: 450.75,
      overdueCount: 2,
      nextDueDate: "2026-12-01",
      missedTotal: 2,
      fullyPaid: false,
    });
  });
  it("fullyPaid is true only when the existing view reports nothing unpaid", () => {
    expect(
      combinePlotEmi(
        [{ id: "b", plotId: "p" }],
        [h("b", "green")],
        [a("b", { unpaidAmount: 0, nextDueDate: null })],
      ).p.fullyPaid,
    ).toBe(true);
    expect(
      combinePlotEmi(
        [{ id: "b", plotId: "p" }],
        [h("b", "green")],
        [a("b", { unpaidAmount: 0.01 })],
      ).p.fullyPaid,
    ).toBe(false);
  });
  it("shows NOTHING without a visible health row, without an amounts row, or for a closed (cancelled) booking", () => {
    const bk = [{ id: "b", plotId: "p" }];
    expect(combinePlotEmi(bk, [], [a("b")])).toEqual({});
    expect(combinePlotEmi(bk, [h("b", "red")], [])).toEqual({});
    expect(combinePlotEmi(bk, [h("b", "red")], [a("b", { isClosed: true })])).toEqual({});
    expect(combinePlotEmi([], [h("b", "red")], [a("b")])).toEqual({});
  });
  it("one indicator per plot even if two bookings are returned", () => {
    const out = combinePlotEmi(
      [
        { id: "b1", plotId: "p" },
        { id: "b2", plotId: "p" },
      ],
      [h("b1", "green"), h("b2", "red")],
      [a("b1"), a("b2")],
    );
    expect(Object.keys(out)).toEqual(["p"]);
    expect(out.p.bookingId).toBe("b1");
  });
});

const ind = (o: Partial<PlotEmiIndicator> = {}): PlotEmiIndicator => ({
  bookingId: "b1",
  colour: "red",
  missedTotal: 3,
  overdueAmount: 30000,
  overdueCount: 3,
  nextDueDate: null,
  fullyPaid: false,
  ...o,
});
const html = (c: PlotEmiIndicator, compact = false) =>
  renderToStaticMarkup(createElement(PlotEmiSection, { emi: c, compact }));

describe("rendered EMI section (Plot Detail)", () => {
  it("each colour uses the existing label and meaning; the section says it does not change the plot status", () => {
    for (const [c, label] of [
      ["green", "Green"],
      ["orange", "Orange"],
      ["yellow", "Yellow"],
      ["red", "Red"],
    ] as const) {
      const out = html(ind({ colour: c }));
      expect(out).toContain(label);
      expect(out).toContain("Shown beside the plot status; it does not change it.");
    }
  });
  it("a null colour renders the existing 'Needs a rule' wording, never a colour name", () => {
    const out = html(ind({ colour: null }));
    expect(out).toContain("Needs a rule");
    for (const c of ["Green", "Orange", "Yellow", ">Red<"]) expect(out).not.toContain(c);
  });
  it("shows the overdue amount in rupees, the overdue count, the next due date, and a link to the schedule", () => {
    const out = html(
      ind({ colour: "orange", overdueAmount: 5000.5, overdueCount: 1, nextDueDate: "2026-11-03" }),
    );
    expect(out).toContain("₹5,000.50");
    expect(out).toMatch(/plot-emi-overdue-count[^>]*>1</);
    expect(out).toContain("3 Nov 2026");
    expect(out).toContain('href="/bookings/b1"');
  });
  it("no next due date -> an em dash; fully paid adds the paid note", () => {
    expect(html(ind({ nextDueDate: null }))).toMatch(/plot-emi-next-due[^>]*>—</);
    expect(html(ind({ colour: "green", fullyPaid: true }))).toContain(
      "All scheduled instalments are paid.",
    );
    expect(html(ind({ fullyPaid: false }))).not.toContain("All scheduled instalments are paid.");
  });
  it("never shows outstanding balance, price, penalty or interest", () => {
    expect(html(ind())).not.toMatch(/outstanding|balance|penalt|interest|price|billed/i);
  });
  it("the compact form (layout dialog) has the same facts without a card or link", () => {
    const out = html(ind({ colour: "yellow", overdueCount: 2 }), true);
    expect(out).toContain("Yellow");
    expect(out).not.toContain("View EMI schedule");
  });
});

const plot = (id: string, status: PlotView["status"]): PlotView =>
  ({
    id,
    projectId: "pr",
    plotNo: id.toUpperCase(),
    size: null,
    area: null,
    rate: null,
    facing: null,
    isCorner: false,
    premium: null,
    status,
  }) as PlotView;
describe("layout tile: a SECONDARY dot, never the status", () => {
  const out = (emi: Record<string, PlotEmiIndicator>) =>
    renderToStaticMarkup(
      createElement(PlotLayoutView, {
        plots: [plot("a1", "booked"), plot("a2", "available"), plot("a3", "booked")],
        canEdit: false,
        emi,
      }),
    );
  it("a booked EMI plot gets a dot and its accessible name keeps the plot status AND adds the EMI colour", () => {
    const o = out({ a1: ind({ colour: "red" }) });
    expect(o).toContain('aria-label="Plot A1, Booked, EMI Red"');
    expect(o).toContain('data-emi="red"');
  });
  it("a plot without an indicator (available, or booked without EMI access) shows no dot and an unchanged name", () => {
    const o = out({ a1: ind() });
    expect(o).toContain('aria-label="Plot A2, Available"');
    expect(o).toContain('aria-label="Plot A3, Booked"');
    expect((o.match(/data-testid="emi-tile-dot"/g) ?? []).length).toBe(1);
  });
  it("the plot status label and colour class are unchanged by the dot; a Red EMI is still 'Booked'", () => {
    const o = out({ a1: ind({ colour: "red" }), a3: ind({ colour: "green" }) });
    expect((o.match(/aria-label="Plot A[13], Booked/g) ?? []).length).toBe(2);
    expect(o).not.toMatch(/>Red</);
  });
  it("a null colour is an empty ring labelled 'needs a rule' (CD-8), not a guessed colour", () => {
    const o = out({ a1: ind({ colour: null }) });
    expect(o).toContain("EMI needs a rule");
    expect(o).toContain('data-emi="review"');
    expect(emiAriaLabel(ind({ colour: null }))).toBe("EMI needs a rule");
  });
  it("EmiTileDot is purely visual (aria-hidden) and carries a tooltip", () => {
    const o = renderToStaticMarkup(createElement(EmiTileDot, { emi: ind({ colour: "orange" }) }));
    expect(o).toContain('aria-hidden="true"');
    expect(o).toContain("EMI Orange");
  });
});

describe("static guarantees", () => {
  it("the service reads only existing authoritative sources and writes nothing", () => {
    const s = strip(read("src/server/services/emi.ts"));
    const fn = s.slice(s.indexOf("export async function plotEmiIndicators"));
    for (const t of ['"bookings"', '"booking_emi_health"', '"booking_emi_amounts"'])
      expect(fn).toContain(t);
    expect(fn).toContain('.eq("status", "booked")');
    expect(fn).toContain('.eq("payment_plan", "emi")');
    expect(fn).not.toMatch(/\.(insert|update|upsert|delete|rpc)\(/);
    expect(fn).not.toMatch(/createSupabaseAdminClient|service_role/);
  });
  it("no EMI maths in React: the components only format values they are given", () => {
    for (const f of [
      "src/components/features/plots/plot-emi.tsx",
      "src/components/features/plots/plot-detail.tsx",
      "src/components/features/plots/plot-layout.tsx",
    ]) {
      const s = strip(read(f));
      expect(s, f).not.toMatch(
        /missedTotal\s*[<>+*/-]|overdueAmount\s*[+*/-]|\.reduce\(|Date\.now|new Date\(|getTime\(/,
      );
    }
  });
  it("the pages ask for the indicator only when the caller holds emi.view, and the layout only for booked plots", () => {
    const d = read("src/app/(app)/plots/[id]/page.tsx");
    expect(d).toContain('can(session.access, "emi", "view")');
    const l = read("src/app/(app)/plots/layout/page.tsx");
    expect(l).toContain('can(session.access, "emi", "view")');
    expect(l).toContain('p.status === "booked"');
  });
  it("plot pages stay on the plot panels (the customer portal is not on them) and the dot is never a status", () => {
    expect([...PLOT_PANELS]).not.toContain("customer");
    const tile = strip(read("src/components/features/plots/plot-emi.tsx"));
    expect(tile).not.toMatch(/PLOT_STATUS|setStatus|\bstatus\s*[:=]\s*["{]/);
  });
  it("uses design tokens only: no raw hex colours in the new component", () => {
    expect(read("src/components/features/plots/plot-emi.tsx")).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
  it("this feature adds no migration and no EMI / cancellation / payment write path", () => {
    const mig = strip(
      read("src/app/(app)/plots/[id]/page.tsx") + read("src/app/(app)/plots/layout/page.tsx"),
    );
    expect(mig).not.toMatch(/rpc_|\.insert\(|\.update\(/);
  });
});
