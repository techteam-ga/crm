/**
 * Project expenses (Week 3 / 3F-A1; FR-ACC-001, Table 14 P32, Table 20). SRS fields: project, expense head, amount. Nothing else is defined, so
 * nothing else is captured: no date, description, reference, payment mode, attachment or approval (open client decisions CD-16b/c).
 * Phase 2 / G5: date + description, Edit (expenses.edit) and Void (expenses.delete; soft, reason required) exist with PLACEHOLDER rules (CD-16a-d). Expenses are PROJECT accounting: they never affect payments, ledger, receipts or EMI.
 * Money is NUMERIC(14,2) in the database and only DISPLAYED here.
 */
export const EXPENSE_PANELS = ["admin"] as const;

export type ExpenseView = {
  id: string;
  projectId: string;
  projectName: string | null;
  expenseHeadId: string;
  headLabel: string | null;
  /** False once the head has been deactivated: the historical expense stays valid; only NEW expenses cannot use it. */
  headActive: boolean;
  amount: number;
  createdAt: string;
  createdByName: string | null;
  /** The day the expense belongs to (its own date, else the day it was recorded, India time). */
  expenseDate: string;
  description: string | null;
  /** "voided" = soft-voided (never deleted); voided rows are excluded from totals. */
  status: "active" | "voided";
  voidedAt: string | null;
  voidReason: string | null;
};

export type ExpenseTotal = { projectId: string; expenseCount: number; totalAmount: number };
export type ExpenseOption = { id: string; label: string };
