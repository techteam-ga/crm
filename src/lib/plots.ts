/**
 * Plot status model (FR-PLT-002, Table 25). ONE module shared by UI, zod schemas and services; the database trigger
 * `app.plots_guard` + table `plot_status_transitions` are the authority (a test asserts they agree).
 */
export const PLOT_STATUSES = [
  "available",
  "reserved",
  "booked",
  "sold",
  "blocked",
  "cancelled",
] as const;
export type PlotStatus = (typeof PLOT_STATUSES)[number];

export const PLOT_STATUS_LABEL: Record<PlotStatus, string> = {
  available: "Available",
  reserved: "Reserved",
  booked: "Booked",
  sold: "Sold",
  blocked: "Blocked",
  cancelled: "Cancelled",
};

/**
 * Status changes an authorised user may make BY HAND in Week 2 (FR-PLT-006: block / unblock). Reserved, Booked, Sold and
 * Cancelled can only ever be reached through the Booking / cancellation workflows (later milestones, via trusted database
 * functions) — they are deliberately NOT settable here. Do not extend without a SRS-backed rule and a migration.
 */
export const MANUAL_TRANSITIONS: ReadonlyArray<readonly [PlotStatus, PlotStatus]> = [
  ["available", "blocked"],
  ["blocked", "available"],
];
/** The only status values the plot edit endpoint accepts from a client. */
export const MANUALLY_SETTABLE = ["available", "blocked"] as const;

export const isManualTransitionAllowed = (from: PlotStatus, to: PlotStatus) =>
  MANUAL_TRANSITIONS.some(([f, t]) => f === from && t === to);

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
/** Natural plot-number order: "2" < "10", "A-2" < "A-10". */
export const comparePlotNo = (a: string, b: string) => collator.compare(a, b);

/** Roles whose panel may browse projects/plots (SRS Table 12: Admin, Advisor "Projects", Investor "Explore Properties"). */
export const PLOT_PANELS = ["admin", "advisor", "investor"] as const;

/** Plain view types shared by services (server) and components (client). */
export type StatusCounts = Record<PlotStatus, number>;
export type PlotView = {
  id: string;
  projectId: string;
  plotNo: string;
  size: string | null;
  area: number | null;
  rate: number | null;
  facing: string | null;
  isCorner: boolean;
  premium: number | null;
  status: PlotStatus;
  createdAt: string;
  updatedAt: string;
};
export type ProjectView = {
  id: string;
  name: string;
  location: string | null;
  createdAt: string;
  updatedAt: string;
  counts: StatusCounts;
  totalPlots: number;
};

/** Indian digit grouping for amounts / areas; no currency or unit is implied (the SRS does not define them yet). */
export const fmtNumber = (v: number | null | undefined) =>
  v === null || v === undefined
    ? "—"
    : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(v);

/** Choose the project a plots page shows: the requested id if it is one the viewer can see, otherwise the first. */
export function pickProject<T extends { id: string }>(projects: T[], requested: unknown): T | null {
  if (typeof requested === "string") {
    const hit = projects.find((p) => p.id === requested);
    if (hit) return hit;
  }
  return projects[0] ?? null;
}
