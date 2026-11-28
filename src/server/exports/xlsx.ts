import "server-only";
import ExcelJS from "exceljs";
import type { ExportTable } from "./table";

const stamp = () =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date());

/** Excel workbook for one table: title, filters, optional summary, then a header row and the data. Money stays numeric (2 decimals). */
export async function buildXlsx(t: ExportTable): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SIGNATURE Real Estate CRM";
  wb.created = new Date();
  const ws = wb.addWorksheet(t.title.slice(0, 31).replace(/[\\/?*[\]:]/g, " "));
  const last = Math.max(1, t.columns.length);
  const note = (text: string, bold = false) => {
    const row = ws.addRow([text]);
    row.getCell(1).font = {
      bold,
      size: bold ? 14 : 10,
      color: { argb: bold ? "FF12372A" : "FF6B7280" },
    };
    ws.mergeCells(row.number, 1, row.number, last);
  };
  note(t.title, true);
  note(`Generated ${stamp()} IST`);
  note(t.filters.length ? `Filters: ${t.filters.join("; ")}` : "Filters: none");
  for (const [k, v] of t.summary ?? []) note(`${k}: ${v}`);
  if (t.truncated)
    note("Only the first rows are included (export row cap reached). Narrow the filters to see the rest.");
  ws.addRow([]);
  const head = ws.addRow(t.columns.map((c) => c.header));
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F6F54" } };
    c.alignment = { vertical: "middle", wrapText: true };
  });
  for (const r of t.rows) {
    // Text that starts with = + - @ would be read as a formula by Excel: neutralise it with a leading apostrophe.
    const row = ws.addRow(
      r.map((v, i) =>
        typeof v === "string" && t.columns[i]?.kind !== "money" && /^[=+\-@]/.test(v)
          ? "'" + v
          : v,
      ),
    );
    t.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      if (c.kind === "money") {
        cell.numFmt = "#,##0.00";
        cell.alignment = { horizontal: "right" };
      } else if (c.kind === "int") cell.alignment = { horizontal: "right" };
    });
  }
  t.columns.forEach((c, i) => {
    ws.getColumn(i + 1).width = Math.round(10 + 8 * (c.width ?? 1));
  });
  ws.views = [{ state: "frozen", ySplit: head.number }];
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
