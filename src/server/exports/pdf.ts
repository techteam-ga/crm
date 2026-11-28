import "server-only";
import { PDFDocument, rgb, StandardFonts, type PDFFont } from "pdf-lib";
import { formatInrText } from "@/lib/receipts";
import type { ExportCell, ExportColumn, ExportTable } from "./table";

/**
 * Landscape A4 table PDF for list / ledger exports. Emerald Luxury colours. Amounts print as "INR 1,23,456.00": the standard PDF fonts cannot
 * encode the rupee sign (known limitation shared with the receipt PDF); only Latin-1 text is printable, anything else prints as "?".
 */
const c = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const DARK = c("#12372A");
const EMERALD = c("#1F6F54");
const GOLD = c("#D4AF37");
const INK = c("#1F2937");
const MUTED = c("#6B7280");
const LINE = c("#E4E7E0");
const STRIPE = c("#F7F8F4");

const printable = (font: PDFFont, text: string) => {
  const set = new Set(font.getCharacterSet());
  return [...text.normalize("NFC")].map((ch) => (set.has(ch.codePointAt(0)!) ? ch : "?")).join("");
};
const fit = (font: PDFFont, text: string, size: number, max: number) => {
  let s = printable(font, text.replace(/\s+/g, " "));
  if (font.widthOfTextAtSize(s, size) <= max) return s;
  while (s.length > 1 && font.widthOfTextAtSize(`${s}...`, size) > max) s = s.slice(0, -1);
  return `${s}...`;
};
export const cellText = (v: ExportCell, col: ExportColumn): string => {
  if (v === null || v === undefined || v === "") return "-";
  if (col.kind === "money" && typeof v === "number") return `INR ${formatInrText(v.toFixed(2))}`;
  return String(v);
};

export async function buildTablePdf(t: ExportTable, now = new Date()): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(t.title.slice(0, 120));
  pdf.setProducer("SIGNATURE Real Estate CRM");
  pdf.setCreator("SIGNATURE Real Estate CRM");
  pdf.setCreationDate(now);
  pdf.setModificationDate(now);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 841.89;
  const H = 595.28;
  const M = 32;
  const inner = W - 2 * M;
  const weights = t.columns.map((col) => col.width ?? 1);
  const wsum = weights.reduce((a, b) => a + b, 0) || 1;
  const colW = weights.map((w) => (w / wsum) * inner);
  const rowH = 17;
  const generated = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(now);

  let page = pdf.addPage([W, H]);
  let pageNo = 0;
  let y = 0;
  const header = () => {
    pageNo++;
    page.drawRectangle({ x: 0, y: H - 54, width: W, height: 54, color: DARK });
    page.drawText("SIGNATURE", { x: M, y: H - 32, size: 17, font: bold, color: GOLD });
    page.drawText(printable(bold, t.title), {
      x: M + 120,
      y: H - 31,
      size: 13,
      font: bold,
      color: rgb(1, 1, 1),
    });
    page.drawRectangle({ x: 0, y: H - 57, width: W, height: 3, color: GOLD });
    y = H - 74;
    if (pageNo === 1) {
      const lines = [
        `Generated ${generated} IST`,
        t.filters.length ? `Filters: ${t.filters.join("; ")}` : "Filters: none",
        ...(t.summary ?? []).map(([k, v]) => `${k}: ${v}`),
        ...(t.truncated
          ? ["Only the first rows are included (export row cap reached). Narrow the filters."]
          : []),
      ];
      for (const l of lines) {
        page.drawText(fit(regular, l, 9, inner), { x: M, y, size: 9, font: regular, color: MUTED });
        y -= 13;
      }
      y -= 6;
    }
    page.drawRectangle({ x: M, y: y - 5, width: inner, height: rowH, color: EMERALD });
    let x = M;
    t.columns.forEach((col, i) => {
      page.drawText(fit(bold, col.header, 8.5, colW[i] - 8), {
        x: x + 4,
        y,
        size: 8.5,
        font: bold,
        color: rgb(1, 1, 1),
      });
      x += colW[i];
    });
    y -= rowH + 2;
  };
  const footer = () => {
    page.drawText(`Page ${pageNo}`, { x: W - M - 40, y: 16, size: 8, font: regular, color: MUTED });
    page.drawText("SIGNATURE Real Estate CRM", { x: M, y: 16, size: 8, font: regular, color: MUTED });
  };
  header();
  if (t.rows.length === 0) {
    page.drawText("No rows match these filters.", {
      x: M + 4,
      y: y - 4,
      size: 10,
      font: regular,
      color: MUTED,
    });
  }
  t.rows.forEach((r, ri) => {
    if (y < 40) {
      footer();
      page = pdf.addPage([W, H]);
      header();
    }
    if (ri % 2 === 1)
      page.drawRectangle({ x: M, y: y - 5, width: inner, height: rowH, color: STRIPE });
    let x = M;
    t.columns.forEach((col, i) => {
      const txt = fit(regular, cellText(r[i], col), 8.5, colW[i] - 8);
      const right = col.kind === "money" || col.kind === "int";
      const tw = regular.widthOfTextAtSize(txt, 8.5);
      page.drawText(txt, {
        x: right ? x + colW[i] - 4 - tw : x + 4,
        y,
        size: 8.5,
        font: regular,
        color: INK,
      });
      x += colW[i];
    });
    page.drawLine({
      start: { x: M, y: y - 5 },
      end: { x: M + inner, y: y - 5 },
      thickness: 0.4,
      color: LINE,
    });
    y -= rowH;
  });
  footer();
  return pdf.save({ useObjectStreams: false });
}
