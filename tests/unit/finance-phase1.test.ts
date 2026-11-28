// @vitest-environment node
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import {
  cancellationListQuerySchema,
  exportFormatSchema,
  expenseListQuerySchema,
  gatewayListQuerySchema,
  ledgerPageQuerySchema,
  paymentListQuerySchema,
  receiptListQuerySchema,
  redApprovalListQuerySchema,
  refundListQuerySchema,
} from "@/lib/schemas";
import { buildTablePdf, cellText } from "@/server/exports/pdf";
import {
  collectPages,
  EXPORT_CHUNK,
  EXPORT_MAX_ROWS,
  exportFilename,
  type ExportTable,
} from "@/server/exports/table";
import { buildXlsx } from "@/server/exports/xlsx";
import { listCases, listRefunds } from "@/server/services/cancellations";
import { listExpenses } from "@/server/services/expenses";
import { listGatewayTransactions } from "@/server/services/gateway";
import {
  ledgerCustomerSearch,
  listPayments,
  paymentsFilteredTotal,
  paymentsWithoutReceipt,
} from "@/server/services/payments";
import { listReceipts } from "@/server/services/receipts";

const U = (n: number) =>
  `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;

type Call = [table: string, op: string, args: unknown[]];
/** A chainable fake of the supabase query builder that records every call and resolves with `res[table]`. */
function rec(res: Record<string, { data?: unknown; count?: number }> = {}) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const r = res[table] ?? { data: [], count: 0 };
    const self: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === "then")
            return (ok: (v: unknown) => unknown) =>
              ok({ data: r.data ?? [], count: r.count ?? 0, error: null });
          if (prop === "maybeSingle")
            return () =>
              Promise.resolve({
                data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data,
                error: null,
              });
          return (...a: unknown[]) => {
            calls.push([table, prop, a]);
            return self;
          };
        },
      },
    );
    return self;
  };
  const on = (table: string, op: string, col?: string) =>
    calls.some(([t, o, a]) => t === table && o === op && (col === undefined || a[0] === col));
  const args = (table: string, op: string, col: string) =>
    calls.find(([t, o, a]) => t === table && o === op && a[0] === col)?.[2];
  return { db: { from } as never, calls, on, args };
}

describe("Phase 1 query schemas", () => {
  it("payments accept mode / type ids and dates, reject non-UUIDs and bad dates", () => {
    expect(
      paymentListQuerySchema.safeParse({ mode: U(1), type: U(2), from: "2026-10-01" }).success,
    ).toBe(true);
    expect(paymentListQuerySchema.safeParse({ mode: "cash" }).success).toBe(false);
    expect(paymentListQuerySchema.safeParse({ from: "01/10/2026" }).success).toBe(false);
    expect(paymentListQuerySchema.parse({})).toEqual({ page: 1 });
  });
  it("receipts, expenses, gateway, cancellations and red approvals take project / customer / date filters", () => {
    expect(receiptListQuerySchema.safeParse({ project: U(1) }).success).toBe(true);
    expect(receiptListQuerySchema.safeParse({ project: "x" }).success).toBe(false);
    expect(expenseListQuerySchema.safeParse({ from: "2026-10-01", to: "2026-10-31" }).success).toBe(
      true,
    );
    expect(
      gatewayListQuerySchema.safeParse({ status: "success", q: "asha", project: U(1), from: "2026-10-01" })
        .success,
    ).toBe(true);
    expect(gatewayListQuerySchema.safeParse({ status: "weird" }).success).toBe(false);
    expect(
      cancellationListQuerySchema.safeParse({ project: U(1), q: "a", from: "2026-10-01" }).success,
    ).toBe(true);
    expect(redApprovalListQuerySchema.parse({})).toEqual({ page: 1 });
    expect(redApprovalListQuerySchema.safeParse({ decision: "maybe" }).success).toBe(false);
  });
  it("refunds accept only the derived refund statuses; ledger page needs a UUID customer", () => {
    for (const s of ["not_started", "partially_paid", "paid"])
      expect(refundListQuerySchema.safeParse({ status: s }).success, s).toBe(true);
    expect(refundListQuerySchema.safeParse({ status: "completed" }).success).toBe(false);
    expect(ledgerPageQuerySchema.safeParse({ customer: "x" }).success).toBe(false);
    expect(ledgerPageQuerySchema.parse({ customer: U(3), page: "2" })).toMatchObject({ page: 2 });
  });
  it("export format is xlsx or pdf only (no csv / html / anything else)", () => {
    expect(exportFormatSchema.safeParse({ format: "xlsx" }).success).toBe(true);
    expect(exportFormatSchema.safeParse({ format: "pdf" }).success).toBe(true);
    for (const f of ["csv", "html", "", undefined])
      expect(exportFormatSchema.safeParse({ format: f }).success, String(f)).toBe(false);
  });
});

describe("list services filter and page IN SQL", () => {
  it("payments: mode / type / project / customer / date filters and a range", async () => {
    const r = rec();
    await listPayments(r.db, {
      page: 2,
      q: "Asha",
      project: U(1),
      mode: U(2),
      type: U(3),
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(r.args("payments", "eq", "payment_mode_id")).toEqual(["payment_mode_id", U(2)]);
    expect(r.args("payments", "eq", "payment_type_id")).toEqual(["payment_type_id", U(3)]);
    expect(r.on("payments", "ilike", "customers.name")).toBe(true);
    expect(r.on("payments", "eq", "bookings.plots.project_id")).toBe(true);
    expect(r.on("payments", "gte", "payment_date")).toBe(true);
    expect(r.on("payments", "lte", "payment_date")).toBe(true);
    expect(r.calls.find(([, o]) => o === "range")?.[2]).toEqual([25, 49]);
  });
  it("payments total sums every matching row in integer paise (no float drift) and uses the same filters", async () => {
    const r = rec({
      payments: {
        data: [
          { id: "1", amount: 0.1 },
          { id: "2", amount: 0.2 },
          { id: "3", amount: 100000.5 },
        ],
      },
    });
    const t = await paymentsFilteredTotal(r.db, { mode: U(2) });
    expect(t).toEqual({ amount: 100000.8, capped: false });
    expect(r.on("payments", "eq", "payment_mode_id")).toBe(true);
  });
  it("payments pageSize override is honoured (used by exports)", async () => {
    const r = rec();
    await listPayments(r.db, { page: 3, pageSize: 500 });
    expect(r.calls.find(([, o]) => o === "range")?.[2]).toEqual([1000, 1499]);
  });
  it("receipts: project filter resolves the project name and matches the immutable snapshot", async () => {
    const r = rec({ projects: { data: [{ name: "Eco Vista" }] } });
    await listReceipts(r.db, { page: 1, project: U(1) });
    expect(r.args("receipts", "eq", "snapshot->>project")).toEqual(["snapshot->>project", "Eco Vista"]);
  });
  it("receipts: an unknown project matches nothing (never everything)", async () => {
    const r = rec({ projects: { data: [] } });
    await listReceipts(r.db, { page: 1, project: U(1) });
    const v = r.args("receipts", "eq", "snapshot->>project")?.[1];
    expect(v).toBe("__no_such_project__");
  });
  it("cancellations list reads the view (refund status in the list, B6) with project / customer / date filters", async () => {
    const r = rec({
      cancellation_case_list: {
        count: 1,
        data: [
          {
            id: U(1),
            booking_id: U(2),
            customer_id: U(3),
            state: "completed",
            booking_status_at_open: "booked",
            origin: "manual",
            paid_total: 1000,
            total_deductions: 100,
            refund_amount: 900,
            shortfall_amount: null,
            initiated_at: "2026-10-01T00:00:00Z",
            executed_at: "2026-10-02T00:00:00Z",
            customer_name: "Asha",
            plot_no: "A-1",
            project_id: U(4),
            project_name: "Eco",
            refunded_amount: 300,
            remaining_amount: 600,
            refund_status: "partially_paid",
            last_refund_on: "2026-10-03",
          },
        ],
      },
    });
    const out = await listCases(r.db, { page: 1, project: U(4), q: "as", from: "2026-10-01", to: "2026-10-31" });
    expect(out.cases[0]).toMatchObject({
      customerName: "Asha",
      projectName: "Eco",
      refundStatus: "partially_paid",
      refundedAmount: 300,
      remainingAmount: 600,
    });
    expect(r.on("cancellation_case_list", "eq", "project_id")).toBe(true);
    expect(r.on("cancellation_case_list", "ilike", "customer_name")).toBe(true);
    expect(r.on("cancellation_case_list", "gte", "initiated_at")).toBe(true);
    expect(r.on("cancellations", "select")).toBe(false);
  });
  it("refunds list is COMPLETED cases only, filters by derived status and totals over all matching rows", async () => {
    const r = rec({
      cancellation_case_list: {
        count: 2,
        data: [
          { id: U(1), refund_amount: 900, approved_refund_amount: 900, refunded_amount: 300, remaining_amount: 600, refund_status: "partially_paid", state: "completed" },
          { id: U(2), refund_amount: 100.1, approved_refund_amount: 100.1, refunded_amount: 0.2, remaining_amount: 99.9, refund_status: "partially_paid", state: "completed" },
        ],
      },
    });
    const out = await listRefunds(r.db, { page: 1, status: "partially_paid" });
    expect(r.args("cancellation_case_list", "eq", "state")).toEqual(["state", "completed"]);
    expect(r.on("cancellation_case_list", "eq", "refund_status")).toBe(true);
    expect(out.totals).toEqual({ approved: 1000.1, refunded: 300.2, remaining: 699.9 });
    expect(out.refunds[0].approvedAmount).toBe(900);
  });
  it("online payments filter by project, customer and created date on the view", async () => {
    const r = rec();
    await listGatewayTransactions(r.db, { page: 1, status: "success", project: U(1), q: "asha", from: "2026-10-01", to: "2026-10-31" });
    for (const [op, col] of [["eq", "status"], ["eq", "project_id"], ["ilike", "customer_name"], ["gte", "created_at"], ["lte", "created_at"]])
      expect(r.on("pg_transaction_list", op, col), `${op} ${col}`).toBe(true);
  });
  it("expenses filter by recorded date", async () => {
    const r = rec();
    await listExpenses(r.db, { page: 1, from: "2026-10-01", to: "2026-10-31" });
    expect(r.on("project_expenses", "gte", "created_at")).toBe(true);
    expect(r.on("project_expenses", "lte", "created_at")).toBe(true);
  });
  it("ledger customer search is bounded (20) and ignores characters that could alter the filter", async () => {
    const r = rec({ customers: { data: [{ id: U(1), name: "Asha", phone: "99" }] } });
    expect(await ledgerCustomerSearch(r.db, "Asha")).toHaveLength(1);
    expect(r.calls.find(([, o]) => o === "limit")?.[2]).toEqual([20]);
    const orArg = String(r.calls.find(([, o]) => o === "or")?.[2][0]);
    expect(orArg).toBe('name.ilike."*Asha*",phone.ilike."*Asha*"');
    const r2 = rec();
    expect(await ledgerCustomerSearch(r2.db, '"),id.neq.(')).toEqual([]);
    const dirty = String(r2.calls.find(([, o]) => o === "or")?.[2][0]);
    expect(dirty).not.toMatch(/[()]/);
    expect(dirty.split(",")).toHaveLength(2); // no injected extra filter clause
  });
  it("Generate Receipt worklist keeps only payments with no receipt", async () => {
    const row = (id: string, receipt: unknown) => ({
      id,
      booking_id: U(1),
      customer_id: U(2),
      amount: 1,
      txn_ref: null,
      payment_date: "2026-10-01",
      source: "manual",
      created_at: "2026-10-01T00:00:00Z",
      payment_type: null,
      payment_mode: null,
      customers: { name: "A" },
      receipt,
      bookings: { plots: { plot_no: "A", project_id: U(3), projects: { name: "E" } } },
    });
    const r = rec({ payments: { data: [row(U(5), []), row(U(6), [{ id: U(7), receipt_no: "R-1" }])] } });
    const out = await paymentsWithoutReceipt(r.db);
    expect(out.map((p) => p.id)).toEqual([U(5)]);
  });
});

describe("navigation for the new finance pages (permission-driven, admin panel only)", () => {
  it("Refunds and Customer Ledger need accounts.view and never show on other panels", async () => {
    const { NAV_REGISTRY, visibleNav } = await import("@/lib/nav");
    const { buildAccess } = await import("@/lib/permissions");
    const grant = (module_key: string) => ({
      module_key,
      can_view: true,
      can_add: false,
      can_edit: false,
      can_delete: false,
      data_scope: "all" as const,
    });
    const acc = buildAccess(false, [grant("accounts")] as never, []);
    const none = buildAccess(false, [grant("plots")] as never, []);
    const keys = (a: typeof acc, p: "admin" | "advisor" | "customer" | "investor") =>
      visibleNav(a, p).map((n) => n.key);
    expect(keys(acc, "admin")).toEqual(expect.arrayContaining(["ledger", "refunds"]));
    expect(keys(none, "admin")).not.toContain("refunds");
    expect(keys(none, "admin")).not.toContain("ledger");
    for (const p of ["advisor", "customer", "investor"] as const)
      expect(keys(acc, p)).not.toEqual(expect.arrayContaining(["refunds"]));
    expect(NAV_REGISTRY.find((n) => n.key === "refunds")).toMatchObject({ href: "/refunds", module: "accounts" });
    expect(NAV_REGISTRY.find((n) => n.key === "ledger")).toMatchObject({ href: "/ledger", module: "accounts" });
  });
});

describe("export helpers", () => {
  const table: ExportTable = {
    name: "payments",
    title: "Payments",
    filters: ["Project: Eco Vista"],
    columns: [{ header: "Customer", width: 2 }, { header: "Amount", kind: "money" }, { header: "Count", kind: "int" }],
    rows: [
      ["Asha Verma", 100000.5, 3],
      ["=HYPERLINK(\"http://evil\")", 0.1, 1],
      [null, 0.2, 0],
    ],
    summary: [["Total", "INR 1,00,000.80"]],
  };
  it("collectPages walks every page, stops at the last one and flags truncation at the cap", async () => {
    const pages = [Array(EXPORT_CHUNK).fill(1), Array(EXPORT_CHUNK).fill(2), [3, 3]];
    const fn = vi.fn(async (p: number) => ({ rows: pages[p - 1] ?? [], total: 1002 }));
    const r = await collectPages(fn);
    expect(r.rows).toHaveLength(1002);
    expect(r.truncated).toBe(false);
    expect(fn).toHaveBeenCalledTimes(3);
    const big = await collectPages(async () => ({ rows: Array(EXPORT_CHUNK).fill(0), total: 999999 }));
    expect(big.rows).toHaveLength(EXPORT_MAX_ROWS);
    expect(big.truncated).toBe(true);
  });
  it("file names are slugged and carry the IST date", () => {
    expect(exportFilename("customer_ledger", "xlsx", new Date("2026-10-05T20:00:00Z"))).toBe(
      "customer-ledger-2026-10-06.xlsx",
    );
  });
  it("xlsx: a real workbook with a header row, numeric money, a summary, and formula-looking text neutralised", async () => {
    const bytes = await buildXlsx(table);
    expect(Buffer.from(bytes.slice(0, 2)).toString()).toBe("PK"); // a zip container
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(bytes) as never);
    const ws = wb.worksheets[0];
    const rows: unknown[][] = [];
    ws.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
    const head = rows.findIndex((r) => r[0] === "Customer");
    expect(head).toBeGreaterThan(0);
    expect(rows[head + 1]).toEqual(["Asha Verma", 100000.5, 3]);
    expect(typeof rows[head + 1][1]).toBe("number");
    expect(String(rows[head + 2][0]).startsWith("'=")).toBe(true);
    expect(rows.some((r) => String(r[0]).startsWith("Filters: Project: Eco Vista"))).toBe(true);
    expect(rows.some((r) => String(r[0]).startsWith("Total: INR"))).toBe(true);
    let fmt: string | undefined;
    ws.eachRow((row) => {
      if (row.getCell(1).value === "Asha Verma") fmt = row.getCell(2).numFmt;
    });
    expect(fmt).toBe("#,##0.00");
  });
  it("pdf: valid PDF, amounts print as INR (no rupee sign), long tables paginate", async () => {
    expect(cellText(100000.5, { header: "A", kind: "money" })).toBe("INR 1,00,000.50");
    expect(cellText(null, { header: "A" })).toBe("-");
    const one = await buildTablePdf(table, new Date("2026-10-05T00:00:00Z"));
    expect(Buffer.from(one.slice(0, 5)).toString()).toBe("%PDF-");
    expect((await PDFDocument.load(one)).getPageCount()).toBe(1);
    const many = await buildTablePdf({
      ...table,
      rows: Array.from({ length: 120 }, (_, i) => [`Customer ${i}`, i + 0.5, i] as (string | number)[]),
    });
    expect((await PDFDocument.load(many)).getPageCount()).toBeGreaterThan(2);
    const empty = await buildTablePdf({ ...table, rows: [] });
    expect((await PDFDocument.load(empty)).getPageCount()).toBe(1);
  });
});

describe("exportResponse audits BEFORE delivering a file", () => {
  it("writes export.generated metadata (name, format, row count; no filters) then returns an attachment", async () => {
    vi.resetModules();
    const rpc = vi.fn(async () => ({ error: null }));
    vi.doMock("@/server/db/admin-client", () => ({ createSupabaseAdminClient: () => ({ rpc }) }));
    const { exportResponse } = await import("@/server/exports/respond");
    const t: ExportTable = {
      name: "refunds",
      title: "Refunds",
      filters: ["Customer: Asha"],
      columns: [{ header: "A" }],
      rows: [["x"], ["y"]],
    };
    const res = await exportResponse(t, "pdf", U(9), { ip: "127.0.0.1", userAgent: "ua" });
    expect(rpc).toHaveBeenCalledWith("rpc_audit_export", {
      p_actor: U(9),
      p_export: "refunds",
      p_format: "pdf",
      p_rows: 2,
      p_ip: "127.0.0.1",
      p_ua: "ua",
    });
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment; filename="refunds-\d{4}-\d{2}-\d{2}\.pdf"$/);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    // an export that cannot be audited is not delivered
    rpc.mockResolvedValueOnce({ error: { message: "boom" } } as never);
    await expect(exportResponse(t, "xlsx", U(9), { ip: null, userAgent: null })).rejects.toThrow(/audit/);
    vi.doUnmock("@/server/db/admin-client");
  });
});
