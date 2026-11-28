import type { ProjectView, StatusCounts } from "@/lib/plots";

/** Dashboard figures shared by the server service and the view (plain data, no server imports). */
export type InventorySummary = {
  projectCount: number;
  totalPlots: number;
  totals: StatusCounts;
  projects: ProjectView[];
};
export type CrmSummary = {
  customerCount: number;
  withDocuments: number;
  bySource: { label: string; count: number }[];
  recent: { id: string; name: string; sourceLabel: string; createdAt: string }[];
};
