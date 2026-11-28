/** The one shape every list / ledger export is described in. Built by the services' export adapters; rendered by xlsx.ts / pdf.ts. */
export type ExportColumn = {
  header: string;
  /** Relative width weight (default 1). */
  width?: number;
  /** "money" cells are numbers (rupees) formatted with Indian grouping in the PDF and a 2-decimal number format in the workbook. */
  kind?: "text" | "money" | "int";
};
export type ExportCell = string | number | null;
export type ExportTable = {
  /** File-name stem and audit name: lowercase letters and underscores only (checked by the audit RPC). */
  name: string;
  title: string;
  /** Human readable active filters ("Project: Eco Vista"). */
  filters: string[];
  columns: ExportColumn[];
  rows: ExportCell[][];
  /** Label / value pairs printed above the table (totals). */
  summary?: [string, string][];
  /** True when the row cap was reached: the file says so. */
  truncated?: boolean;
};

export const EXPORT_FORMATS = ["xlsx", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
/** Hard cap per export (the lists are paged in 500s). */
export const EXPORT_MAX_ROWS = 5000;
export const EXPORT_CHUNK = 500;

export const exportFilename = (name: string, format: ExportFormat, on = new Date()) => {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(on);
  return `${name.replace(/_/g, "-")}-${d}.${format}`;
};

/** Collects every page of a paged list up to the cap. `fetchPage` returns the rows of that page and the grand total. */
export async function collectPages<T>(
  fetchPage: (page: number, pageSize: number) => Promise<{ rows: T[]; total: number }>,
): Promise<{ rows: T[]; total: number; truncated: boolean }> {
  const out: T[] = [];
  let total = 0;
  for (let page = 1; out.length < EXPORT_MAX_ROWS; page++) {
    const r = await fetchPage(page, EXPORT_CHUNK);
    total = r.total;
    out.push(...r.rows);
    if (r.rows.length < EXPORT_CHUNK || out.length >= total) break;
  }
  return { rows: out.slice(0, EXPORT_MAX_ROWS), total, truncated: total > EXPORT_MAX_ROWS };
}
