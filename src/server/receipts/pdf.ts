import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit, { type Font as GlyphFont } from "@pdf-lib/fontkit";
import {
  PDFDocument,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import {
  amountInWordsInr,
  customerRef,
  formatInrText,
  isPlaceholderScheme,
  type ReceiptSnapshot,
} from "@/lib/receipts";

/**
 * Receipt PDF in the client-supplied SwapnaBhoomi Township layouts (receipt layout v2):
 *   - BOOKING AMOUNT RECEIPT for the first payment of a booking (snapshot.receipt_kind = 'booking'), A4 landscape;
 *   - MONEY RECEIPT for every later payment (EMI / part / balance / full & final) and for v1 snapshots, A4 portrait.
 * Rendered ONLY from the immutable receipt snapshot (never from current rows), so the bytes are a pure function of it and a
 * regenerated file is identical (fixed dates, fixed embedded-font name). It is a receipt, not a tax invoice: no GSTIN / tax
 * breakdown / SAC / HSN. Figures a v1 snapshot does not hold print as "-".
 * Text: WinAnsi characters use the standard PDF fonts; the rupee sign and other characters outside WinAnsi use the bundled
 * Noto Sans (SIL OFL, src/server/receipts/assets). Characters neither font has print as "?" (pdf-lib does no complex-script
 * shaping, so e.g. Devanagari is not printed; the snapshot keeps the exact text).
 * The logo, icon and palm artwork are cropped from the client's reference layout.
 */
const c = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const NAVY = c("#0F2B5B");
const NAVY_2 = c("#1D4E89");
const GOLD = c("#D9A93A");
const GOLD_DARK = c("#B8862A");
const CREAM = c("#F8EEDB");
const CREAM_2 = c("#FBF4E6");
const INK = c("#1F2633");
const MUTED = c("#6B7280");
const LINE = c("#E3E5E8");
const RULE = c("#3B4A63");
const GREEN = c("#1E7B3A");
const RED = c("#B81A1A");
const WHITE = rgb(1, 1, 1);

const RUPEE = "₹";
const ASSETS = path.join(process.cwd(), "src", "server", "receipts", "assets");
type Assets = {
  logo: Uint8Array;
  handshake: Uint8Array;
  palms: Uint8Array;
  notoRegular: GlyphFont;
  notoBold: GlyphFont;
};
let assetsPromise: Promise<Assets> | null = null;
const loadAssets = () =>
  (assetsPromise ??= Promise.all(
    [
      "swapnabhoomi-logo.png",
      "handshake.png",
      "palms.png",
      "NotoSans-Regular.ttf",
      "NotoSans-Bold.ttf",
    ].map((f) => readFile(path.join(ASSETS, f))),
  ).then(([logo, handshake, palms, notoRegular, notoBold]) => ({
    logo,
    handshake,
    palms,
    notoRegular: fontkit.create(notoRegular),
    notoBold: fontkit.create(notoBold),
  }))).catch((e) => {
    assetsPromise = null; // a transient read failure must not poison every later render
    throw e;
  });

// ---- text: split into runs ------------------------------------------------------------------------------------------------------
// WinAnsi characters are real text in a standard font. Other characters the bundled Noto Sans has (the rupee sign, extended Latin)
// are drawn as vector outlines read from the font file: the subset embedder in @pdf-lib/fontkit corrupts glyphs of these fonts, and
// embedding the whole font would add ~0.6 MB to every receipt. Anything neither has prints as "?".
type Face = { std: PDFFont; uni: GlyphFont };
type Run = { font: PDFFont | GlyphFont; text: string };
const charsets = new WeakMap<PDFFont, Set<number>>();
const charset = (f: PDFFont) => {
  let s = charsets.get(f);
  if (!s) charsets.set(f, (s = new Set(f.getCharacterSet())));
  return s;
};
const isStd = (f: PDFFont | GlyphFont): f is PDFFont => "widthOfTextAtSize" in f;
/** Indic scripts need shaping (reordered vowel signs, conjuncts) that glyph-by-glyph drawing cannot do: print "?" instead. */
const needsShaping = (cp: number) => cp >= 0x0900 && cp <= 0x0dff;
const runs = (face: Face, text: string): Run[] => {
  const out: Run[] = [];
  for (const ch of text.normalize("NFC")) {
    const cp = ch.codePointAt(0)!;
    const [font, glyph] = charset(face.std).has(cp)
      ? [face.std, ch]
      : !needsShaping(cp) && face.uni.hasGlyphForCodePoint(cp)
        ? [face.uni, ch]
        : [face.std, "?"];
    const last = out.at(-1);
    if (last && last.font === font) last.text += glyph;
    else out.push({ font, text: glyph });
  }
  return out;
};
const runWidth = ({ font, text }: Run, size: number) =>
  isStd(font)
    ? font.widthOfTextAtSize(text, size)
    : [...text].reduce(
        (w, ch) =>
          w + (font.glyphForCodePoint(ch.codePointAt(0)!).advanceWidth * size) / font.unitsPerEm,
        0,
      );
/** Negates every y coordinate of an absolute SVG path (fontkit emits M / L / Q / C / Z with "x y" pairs). */
const flipY = (d: string) =>
  d.replace(/([MLQCZ])([^MLQCZ]*)/gi, (_, cmd: string, args: string) => {
    const nums = args.trim()
      ? args
          .trim()
          .split(/[\s,]+/)
          .map(Number)
      : [];
    return cmd + nums.map((n, i) => (i % 2 ? -n : n)).join(" ");
  });
const widthOf = (face: Face, text: string, size: number) =>
  runs(face, text).reduce((w, r) => w + runWidth(r, size), 0);
const fit = (face: Face, text: string, size: number, max: number) => {
  let s = text.replace(/\s+/g, " ").trim();
  if (widthOf(face, s, size) <= max) return s;
  while (s.length > 1 && widthOf(face, `${s}...`, size) > max) s = s.slice(0, -1);
  return `${s}...`;
};
type TextOpts = { size: number; face: Face; color: RGB; align?: "left" | "right" | "center" };
const text = (page: PDFPage, t: string, x: number, y: number, o: TextOpts) => {
  const w = widthOf(o.face, t, o.size);
  let cx = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
  for (const r of runs(o.face, t)) {
    if (isStd(r.font))
      page.drawText(r.text, { x: cx, y, size: o.size, font: r.font, color: o.color });
    else
      for (const ch of r.text) {
        const glyph = r.font.glyphForCodePoint(ch.codePointAt(0)!);
        const k = o.size / r.font.unitsPerEm;
        // font units are y-up; drawSvgPath is y-down, so flip the outline
        page.drawSvgPath(flipY(glyph.path.toSVG()), {
          x: cx,
          y,
          scale: k,
          color: o.color,
          borderWidth: 0,
        });
        cx += glyph.advanceWidth * k;
      }
    if (isStd(r.font)) cx += runWidth(r, o.size);
  }
  return w;
};

// ---- formatting --------------------------------------------------------------------------------------------------------------
const dmy = (d: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? { d: m[3], m: m[2], y: m[1] } : null;
};
const dmyText = (d: string) => {
  const p = dmy(d);
  return p ? `${p.d}/${p.m}/${p.y}` : d;
};
/** "-1500.00" -> { neg: true, digits: "1,500.00" }; null / unparseable -> null. */
const money = (v: string | null | undefined) => {
  if (v === null || v === undefined || v === "") return null;
  const neg = v.startsWith("-");
  return { neg, digits: formatInrText(neg ? v.slice(1) : v) };
};
const pad2 = (n: number) => String(n).padStart(2, "0");
const dash = (v: string | null | undefined) => (v && v.trim() ? v : "-");
const remarksOf = (s: ReceiptSnapshot) =>
  [
    s.collected_by ? `Collected by ${s.collected_by}` : null,
    s.associate ? `Associate ${s.associate}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

type ModeKey = "cash" | "cheque" | "neft" | "upi" | "other";
const modeKey = (s: ReceiptSnapshot): ModeKey => {
  const code = (s.payment_mode_code ?? "").toUpperCase();
  if (code === "CASH") return "cash";
  if (code === "CHQ" || code === "CHEQUE") return "cheque";
  if (code === "NEFT" || code === "RTGS") return "neft";
  if (code === "UPI") return "upi";
  const label = (s.payment_mode ?? "").toLowerCase();
  if (/\bcash\b/.test(label)) return "cash";
  if (/cheque|check/.test(label)) return "cheque";
  if (/neft|rtgs|imps/.test(label)) return "neft";
  if (/\bupi\b/.test(label)) return "upi";
  return "other";
};
type AccountKey = "booking" | "emi" | "part" | "other";
const accountKey = (s: ReceiptSnapshot): AccountKey => {
  if (s.receipt_kind === "booking") return "booking";
  const code = (s.payment_type_code ?? "").toUpperCase();
  if (code === "EMI" || s.emi_seq) return "emi";
  if (code === "PART") return "part";
  if (code === "TOKEN" || code === "DP") return "booking";
  const label = (s.payment_type ?? "").toLowerCase();
  if (/\bemi\b|instal/.test(label)) return "emi";
  if (/part/.test(label)) return "part";
  if (/booking|token/.test(label)) return "booking";
  return "other";
};

export type ReceiptPdfInput = {
  receiptNo: string;
  numberingScheme: string;
  issuedAt: string;
  snapshot: ReceiptSnapshot;
};

type Ctx = {
  pdf: PDFDocument;
  page: PDFPage;
  sans: Face;
  sansBold: Face;
  serifBold: Face;
  serifItalic: Face;
  serifBoldItalic: Face;
};
type Art = { logo: PDFImage; handshake: PDFImage; palms: PDFImage };

export async function buildReceiptPdf(input: ReceiptPdfInput): Promise<Uint8Array> {
  const { snapshot: s } = input;
  const booking = s.receipt_kind === "booking";
  const pdf = await PDFDocument.create();
  const issued = new Date(input.issuedAt);
  pdf.setTitle(
    `${booking ? "Booking Amount Receipt" : "Money Receipt"} ${input.receiptNo}`.slice(0, 120),
  );
  pdf.setProducer("SIGNATURE Real Estate CRM");
  pdf.setCreator("SIGNATURE Real Estate CRM");
  pdf.setCreationDate(issued); // fixed from the receipt, so regeneration is byte-stable
  pdf.setModificationDate(issued);

  const a = await loadAssets();
  const notoR = a.notoRegular;
  const notoB = a.notoBold;
  const std = async (f: StandardFonts) => pdf.embedFont(f);
  const ctx: Ctx = {
    pdf,
    page: pdf.addPage(booking ? [841.89, 595.28] : [595.28, 841.89]),
    sans: { std: await std(StandardFonts.Helvetica), uni: notoR },
    sansBold: { std: await std(StandardFonts.HelveticaBold), uni: notoB },
    serifBold: { std: await std(StandardFonts.TimesRomanBold), uni: notoB },
    serifItalic: { std: await std(StandardFonts.TimesRomanItalic), uni: notoR },
    serifBoldItalic: { std: await std(StandardFonts.TimesRomanBoldItalic), uni: notoB },
  };
  if (booking)
    // artwork is embedded only where it is drawn (keeps the money receipt small)
    drawBookingReceipt(ctx, input, {
      logo: await pdf.embedPng(a.logo),
      handshake: await pdf.embedPng(a.handshake),
      palms: await pdf.embedPng(a.palms),
    });
  else drawMoneyReceipt(ctx, input);
  return pdf.save({ useObjectStreams: false });
}

/** Rounded rectangle as an SVG path (coordinates in the layout's own pixel grid, y down). */
const rr = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} ` +
  `H${x + r} Q${x},${y + h} ${x},${y + h - r} V${y + r} Q${x},${y} ${x + r},${y} Z`;

/**
 * A layout drawn in the reference image's pixel grid: px -> PDF points with a uniform scale and offset (y flipped).
 */
const grid = (page: PDFPage, s: number, ox: number, oy: number) => {
  const H = page.getHeight();
  const X = (px: number) => ox + px * s;
  const Y = (py: number) => H - (oy + py * s);
  const path = (
    d: string,
    o: { color?: RGB; borderColor?: RGB; borderWidth?: number; opacity?: number },
  ) =>
    page.drawSvgPath(d, {
      x: ox,
      y: H - oy,
      scale: s,
      ...o,
      borderWidth: o.borderWidth === undefined ? undefined : o.borderWidth * s,
    });
  const line = (x1: number, y1: number, x2: number, y2: number, w: number, color: RGB) =>
    page.drawLine({
      start: { x: X(x1), y: Y(y1) },
      end: { x: X(x2), y: Y(y2) },
      thickness: w * s,
      color,
    });
  const t = (
    str: string,
    x: number,
    y: number,
    size: number,
    face: Face,
    color: RGB,
    align?: TextOpts["align"],
  ) => text(page, str, X(x), Y(y), { size: size * s, face, color, align }) / s;
  const image = (img: PDFImage, x: number, y: number, w: number, h: number) =>
    page.drawImage(img, { x: X(x), y: Y(y + h), width: w * s, height: h * s });
  return { X, Y, path, line, t, image };
};

// =============================================================================================================================
// BOOKING AMOUNT RECEIPT — reference layout 1536 x 1024 px, A4 landscape
// =============================================================================================================================
function drawBookingReceipt(ctx: Ctx, input: ReceiptPdfInput, art: Art) {
  const { page } = ctx;
  const s = input.snapshot;
  const W = page.getWidth();
  const k = W / 1536;
  const g = grid(page, k, 0, (page.getHeight() - 1024 * k) / 2);
  page.drawRectangle({ x: 0, y: 0, width: W, height: page.getHeight(), color: WHITE });

  // card
  g.path(rr(18, 16, 1500, 988, 22), { borderColor: NAVY, borderWidth: 2.5 });

  // header: logo | divider | title pill, taglines and palms
  g.image(art.logo, 76, 26, 384, 174);
  g.line(491, 70, 491, 186, 3, GOLD);
  g.image(art.palms, 1145, 106, 370, 112);
  const tag = (word: string, x: number) => {
    let cx = x;
    for (const ch of word) cx += g.t(ch, cx, 89, 21, ctx.sans, NAVY) + 6.5;
  };
  tag("INVEST", 1068);
  g.line(1189, 64, 1189, 97, 2.5, GOLD);
  tag("BUILD", 1219);
  g.line(1321, 64, 1321, 97, 2.5, GOLD);
  tag("BELONG", 1353);
  g.path(rr(529, 117, 586, 72, 36), { color: NAVY, borderColor: GOLD, borderWidth: 5 });
  const t1 = "BOOKING AMOUNT ";
  const t2 = "RECEIPT";
  const tw = (widthOf(ctx.serifBold, t1, 37 * k) + widthOf(ctx.serifBold, t2, 39 * k)) / k;
  const tx = 822 - tw / 2;
  const w1 = g.t(t1, tx, 165, 37, ctx.serifBold, WHITE);
  g.t(t2, tx + w1, 165, 39, ctx.serifBold, GOLD);

  // receipt no. / date
  g.t("Receipt No. :", 60, 251, 24, ctx.sans, INK);
  g.line(225, 250, 552, 250, 1.5, RULE);
  g.t(fit(ctx.sansBold, input.receiptNo, 21 * k, 318 * k), 232, 244, 21, ctx.sansBold, NAVY);
  g.t("Date :", 1126, 251, 24, ctx.sans, INK);
  const dateParts = (d: string | null, y: number, segs: [number, number][], slashes: number[]) => {
    for (const [x1, x2] of segs) g.line(x1, y, x2, y, 1.5, RULE);
    for (const sx of slashes) g.t("/", sx, y - 2, 24, ctx.sans, INK);
    const p = d ? dmy(d) : null;
    if (p)
      [p.d, p.m, p.y].forEach((v, i) =>
        g.t(v, (segs[i][0] + segs[i][1]) / 2, y - 6, 20, ctx.sansBold, NAVY, "center"),
      );
  };
  dateParts(
    s.payment_date,
    250,
    [
      [1210, 1272],
      [1298, 1360],
      [1386, 1478],
    ],
    [1282, 1369],
  );

  // labelled rows
  const pill = (label: string, cy: number) => {
    g.path(rr(60, cy - 18, 343, 36, 9), { color: CREAM });
    g.t(label, 78, cy + 8, 22, ctx.sans, INK);
    g.t(":", 416, cy + 7, 22, ctx.sans, INK);
  };
  const valueRow = (
    label: string,
    cy: number,
    value: string,
    face = ctx.sansBold,
    color = INK,
    size = 21,
  ) => {
    pill(label, cy);
    g.line(443, cy + 16, 1478, cy + 16, 1.5, RULE);
    if (value) g.t(fit(face, value, size * k, 1020 * k), 452, cy + 8, size, face, color);
  };
  valueRow("Received with Thanks from", 306, dash(s.customer));
  valueRow("Contact No.", 350, s.customer_phone ?? "");
  // amount: rupee sign (Noto) and the digits (standard font) as separate runs
  pill("Amount (" + RUPEE + ")", 394);
  g.line(443, 410, 1478, 410, 1.5, RULE);
  const amt = money(s.amount);
  if (amt) {
    const rw = g.t(RUPEE, 452, 402, 22, ctx.sansBold, NAVY);
    g.t(amt.digits, 452 + rw + 8, 402, 22, ctx.sansBold, NAVY);
  }
  valueRow("Amount in Words", 438, amountInWordsInr(s.amount), ctx.sans, INK, 19);

  const box = (x: number, cy: number, checked: boolean) => {
    g.path(rr(x, cy - 12, 24, 24, 3), { borderColor: INK, borderWidth: 2 });
    if (checked)
      g.path(`M${x + 5},${cy} L${x + 10},${cy + 6} L${x + 20},${cy - 7}`, {
        borderColor: NAVY,
        borderWidth: 4,
      });
  };
  const option = (x: number, cy: number, label: string, checked: boolean) => {
    box(x, cy, checked);
    g.t(label, x + 40, cy + 8, 22, ctx.sans, INK);
  };
  // payment mode
  const mode = modeKey(s);
  pill("Payment Mode", 489);
  option(448, 489, "Cash", mode === "cash");
  option(605, 489, "Cheque", mode === "cheque");
  option(794, 489, "NEFT/RTGS", mode === "neft");
  option(1022, 489, "UPI", mode === "upi");
  option(1152, 489, "Other :", mode === "other");
  g.line(1287, 503, 1478, 503, 1.5, RULE);
  if (mode === "other" && s.payment_mode)
    g.t(fit(ctx.sansBold, s.payment_mode, 17 * k, 186 * k), 1291, 497, 17, ctx.sansBold, NAVY);
  g.t("Cheque / Transaction No. :", 448, 543, 21, ctx.sans, INK);
  g.line(750, 549, 1010, 549, 1.5, RULE);
  if (s.txn_ref)
    g.t(fit(ctx.sansBold, s.txn_ref, 18 * k, 255 * k), 754, 543, 18, ctx.sansBold, NAVY);
  g.path(rr(1084, 518, 108, 34, 7), { color: CREAM });
  g.t("Dated :", 1100, 543, 21, ctx.sans, INK);
  dateParts(
    s.txn_ref ? s.payment_date : null,
    549,
    [
      [1206, 1268],
      [1293, 1354],
      [1379, 1480],
    ],
    [1276, 1362],
  );

  // on account of
  const acc = accountKey(s);
  pill("On Account of", 590);
  option(449, 590, "Booking Amount", acc === "booking");
  option(727, 590, "EMI", acc === "emi");
  option(876, 590, "Part Payment", acc === "part");
  option(1126, 590, "Other :", acc === "other");
  g.line(1260, 603, 1480, 603, 1.5, RULE);
  if (acc === "other" && s.payment_type)
    g.t(fit(ctx.sansBold, s.payment_type, 17 * k, 215 * k), 1264, 597, 17, ctx.sansBold, NAVY);

  valueRow("Project", 635, dash(s.project), ctx.sansBold, NAVY, 25);
  valueRow("Plot / Unit No.", 680, dash(s.plot_no));
  valueRow("Remarks", 725, remarksOf(s), ctx.sans, INK, 18);

  if (isPlaceholderScheme(input.numberingScheme))
    g.t(
      "DEV PLACEHOLDER receipt numbering - not a final receipt number format.",
      62,
      772,
      15,
      ctx.sansBold,
      RED,
    );

  // thank-you band
  g.path(rr(58, 796, 765, 101, 46), { color: CREAM_2 });
  g.path(rr(58, 796, 765, 101, 46), { borderColor: CREAM, borderWidth: 2 });
  g.image(art.handshake, 82, 806, 82, 82);
  g.line(189, 810, 189, 882, 4, GOLD);
  g.t("Thank you for your valuable trust in", 222, 834, 31, ctx.serifItalic, NAVY);
  g.t("SwapnaBhoomi Township.", 220, 873, 33, ctx.serifBoldItalic, NAVY);

  // signature
  g.line(1080, 845, 1472, 845, 2.5, NAVY);
  g.t("Authorized Signature", 1276, 879, 27, ctx.sansBold, NAVY, "center");

  // wave footer
  g.path("M18,975 C300,930 620,955 900,982 C1150,1004 1380,968 1518,915 L1518,1004 L18,1004 Z", {
    color: NAVY,
  });
  g.path("M18,986 C320,950 640,972 920,992 C1160,1008 1390,980 1518,945 L1518,1004 L18,1004 Z", {
    color: NAVY_2,
    opacity: 0.55,
  });
  g.path(
    "M18,948 C300,912 620,945 900,972 C1150,996 1380,958 1518,906 L1518,918 C1380,972 1150,1004 900,984 C620,958 300,936 18,970 Z",
    { color: GOLD },
  );
  g.path(
    "M18,958 C300,926 620,954 900,979 C1150,1000 1380,965 1518,912 L1518,916 C1380,970 1150,1003 900,983 C620,958 300,932 18,962 Z",
    { color: GOLD_DARK, opacity: 0.6 },
  );
  // re-stroke the card's bottom corners over the wave
  g.path(rr(18, 16, 1500, 988, 22), { borderColor: NAVY, borderWidth: 2.5 });
}

// =============================================================================================================================
// MONEY RECEIPT — reference layout 624 x 610 px card, A4 portrait
// =============================================================================================================================
function drawMoneyReceipt(ctx: Ctx, input: ReceiptPdfInput) {
  const { page } = ctx;
  const s = input.snapshot;
  const W = page.getWidth();
  const k = (W - 2 * 24) / 612; // card fills the page width with 24 pt margins
  const g = grid(page, k, 24 - 6 * k, 30 - 6 * k);
  page.drawRectangle({ x: 0, y: 0, width: W, height: page.getHeight(), color: WHITE });
  g.path(rr(6, 6, 612, 600, 8), { color: WHITE, borderColor: c("#D5D9DF"), borderWidth: 1 });

  // header
  g.t("SwapnaBhoomi", 15, 32, 15.5, ctx.sansBold, NAVY);
  g.t("TOWNSHIP", 15, 48, 8.5, ctx.sans, MUTED);
  g.line(15, 53, 92, 53, 1.2, GOLD);
  g.t("MONEY RECEIPT", 608, 33, 13.5, ctx.sansBold, INK, "right");
  g.t("EMI / PART / BALANCE PAYMENT", 608, 47, 7.5, ctx.sans, MUTED, "right");
  g.line(15, 67, 608, 67, 0.8, LINE);

  // parties grid
  const field = (label: string, value: string, x: number, y: number, bold = false) => {
    g.t(label, x, y, 7.5, ctx.sans, MUTED);
    g.t(
      fit(ctx.sans, value, 10.5 * k, 280 * k),
      x,
      y + 13,
      10.5,
      bold ? ctx.sansBold : ctx.sans,
      INK,
    );
  };
  field("Receipt No.", input.receiptNo, 15, 92, true);
  field("Date", dmyText(s.payment_date), 315, 92, true);
  field("Customer Name", dash(s.customer), 15, 124);
  field("Customer ID", dash(customerRef(s.customer_id)), 315, 124);
  field("Project", dash(s.project), 15, 156, true);
  field("Plot No.", dash(s.plot_no), 315, 156, true);
  g.line(15, 190, 608, 190, 0.8, LINE);

  // payment details
  g.t("Payment Details", 15, 220, 12.5, ctx.sansBold, INK);
  g.t("Particulars", 15, 254, 10, ctx.sansBold, INK);
  g.t("Amount", 608, 254, 10, ctx.sansBold, INK, "right");
  g.line(15, 266, 608, 266, 0.8, LINE);
  const isEmi = accountKey(s) === "emi";
  const rows: [string, string | null | undefined, boolean][] = [
    ["Total Plot Value", s.total_price, false],
    ["Previous Payment Received", s.paid_before, false],
    [isEmi ? "Current EMI Received" : "Current Payment Received", s.amount, false],
    ["Total Payment Received", s.paid_to_date, true],
    ["Outstanding Balance", s.outstanding, true],
  ];
  rows.forEach(([label, value, strong], i) => {
    const y = 284 + i * 30;
    const face = strong ? ctx.sansBold : ctx.sans;
    g.t(label, 15, y, 10, face, INK);
    const m = money(value);
    if (!m) g.t("-", 608, y, 10, face, INK, "right");
    else {
      const dw = g.t(m.digits, 608, y, 10, face, INK, "right");
      const rw = widthOf(face, RUPEE, 10 * k) / k;
      g.t(RUPEE, 608 - dw - rw - 2.5, y, 10, face, INK);
      if (m.neg) g.t("-", 608 - dw - rw - 3.5, y, 10, face, INK, "right");
    }
    if (i < rows.length - 1) g.line(15, y + 12, 608, y + 12, 0.6, LINE);
  });
  g.line(15, 430, 608, 430, 0.8, LINE);

  // mode / EMI / reference / status
  g.t("Payment Mode", 15, 456, 7.5, ctx.sans, MUTED);
  g.t(fit(ctx.sansBold, dash(s.payment_mode), 13 * k, 285 * k), 15, 473, 13, ctx.sansBold, INK);
  g.t("EMI Number", 315, 456, 7.5, ctx.sans, MUTED);
  g.t(
    s.emi_seq && s.emi_count ? `${pad2(s.emi_seq)} / ${pad2(s.emi_count)}` : "-",
    315,
    473,
    13,
    ctx.sansBold,
    INK,
  );
  g.t("Transaction Reference", 15, 490, 7.5, ctx.sans, MUTED);
  g.t(fit(ctx.sans, dash(s.txn_ref), 10.5 * k, 285 * k), 15, 506, 10.5, ctx.sans, INK);
  g.t("Payment Status", 315, 490, 7.5, ctx.sans, MUTED);
  page.drawCircle({
    x: g.X(322),
    y: g.Y(503),
    size: 6 * k,
    borderColor: GREEN,
    borderWidth: 1.4 * k,
  });
  g.path("M319,503 L321.5,505.6 L325.5,500.6", { borderColor: GREEN, borderWidth: 1.4 });
  g.t("Approved", 333, 507, 12, ctx.sansBold, GREEN);
  g.line(15, 524, 608, 524, 0.8, LINE);

  // footer
  const rem = remarksOf(s);
  if (rem) g.t(fit(ctx.sans, rem, 7.5 * k, 590 * k), 15, 545, 7.5, ctx.sans, MUTED);
  g.line(470, 575, 608, 575, 0.8, INK);
  g.t("Thank you for your trust in SwapnaBhoomi Township.", 15, 591, 9, ctx.sans, INK);
  g.t("Authorized Signature", 608, 591, 7.5, ctx.sans, INK, "right");

  if (isPlaceholderScheme(input.numberingScheme))
    g.t(
      "DEV PLACEHOLDER receipt numbering - not a final receipt number format.",
      15,
      628,
      8,
      ctx.sansBold,
      RED,
    );
}
