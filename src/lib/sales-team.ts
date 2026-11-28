/**
 * Week 4 / 4D–4H shared types and labels: sales tracking, commission, payouts, career / promotion, investors, rank rules.
 * Every business value (percentages, targets, amounts) comes from the database / Settings; nothing here is a business rule.
 */
export const SALES_PANELS = ["admin", "advisor"] as const;
export const INVESTOR_PANELS = ["admin", "advisor", "investor"] as const;

export type SalesRow = {
  key: string;
  label: string;
  sub: string | null;
  count: number;
  /** sum of (rate − discount) of the counted bookings; units are an open client item (CD-2) */
  value: number;
};
export type SalesReport = {
  view: "individual" | "team" | "rank" | "project";
  rows: SalesRow[];
  totalCount: number;
  totalValue: number;
  /** paging of `rows` (the totals above always cover every row); absent on the full CSV report */
  total?: number;
  page?: number;
  pageSize?: number;
};

export type CommissionType = "direct" | "leadership" | "incentive" | "sponsor";
export type CommissionStatus = "generated" | "in_payout" | "paid";
export const COMMISSION_TYPE_LABEL: Record<CommissionType, string> = {
  direct: "Direct",
  leadership: "Leadership",
  incentive: "Incentive",
  sponsor: "Investor sponsor",
};
export const COMMISSION_STATUS_LABEL: Record<CommissionStatus, string> = {
  generated: "Generated",
  in_payout: "In payout",
  paid: "Paid",
};
export type CommissionLine = {
  id: string;
  type: CommissionType;
  status: CommissionStatus;
  associateId: string;
  associateName: string;
  associateCode: string | null;
  sourceName: string | null;
  bookingId: string | null;
  plotLabel: string | null;
  pct: number | null;
  base: number | null;
  amount: number;
  review: boolean;
  createdAt: string;
  payoutId: string | null;
};
/** Amounts by type plus the overall amount and line count (all pages of the current filters). */
export type CommissionTotals = Record<CommissionType, number> & { total: number; lines: number };

export type PayoutStatus = "generated" | "verified" | "approved" | "payable" | "paid" | "rejected";
export const PAYOUT_STATUS_LABEL: Record<PayoutStatus, string> = {
  generated: "Generated",
  verified: "Verified",
  approved: "Approved",
  payable: "Payable",
  paid: "Paid",
  rejected: "Rejected",
};
export type PayoutItem = {
  id: string;
  payoutNo: number;
  associateId: string;
  associateName: string;
  associateCode: string | null;
  status: PayoutStatus;
  totalAmount: number;
  lineCount: number;
  generatedAt: string;
  paidOn: string | null;
  paymentReference: string | null;
  rejectReason: string | null;
  verifiedBy: string | null;
};
export type PayoutDetailView = PayoutItem & {
  lines: CommissionLine[];
  history: {
    seq: number;
    fromStatus: string | null;
    toStatus: string;
    at: string;
    note: string | null;
  }[];
};

export type Criterion = {
  key: string;
  label: string;
  required: number | null;
  actual: number;
  met: boolean;
  evaluable: boolean;
};
export type CareerProgress = {
  associateId: string;
  rank: { id: string; code: string; name: string; level: number };
  nextRank: { id: string; code: string; name: string; level: number } | null;
  windowStart: string | null;
  windowEnd: string | null;
  sales: number;
  target: number | null;
  targetNeeded: number | null;
  percent: number | null;
  pending: number | null;
  criteria: Criterion[];
  needsRule: boolean;
  eligible: boolean;
  approvalRequired: boolean;
  pendingRequest: { id: string; toRank: string; requestedAt: string } | null;
};
export type PromotionRequestItem = {
  id: string;
  associateId: string;
  associateName: string;
  fromRank: string;
  toRank: string;
  status: "pending_approval" | "approved" | "rejected";
  requestedAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
};

export type InvestmentItem = {
  id: string;
  investorId: string;
  investorCode: string;
  investorName: string;
  mobile: string | null;
  amount: number;
  projectName: string | null;
  sponsorName: string | null;
  sponsorCode: string | null;
  paymentStatus: "pending" | "received_verified";
  paymentReference: string | null;
  createdAt: string;
  verifiedAt: string | null;
  hasLogin: boolean;
};
export type ReferralItem = {
  investmentId: string;
  investorName: string;
  investedOn: string;
  paymentStatus: "pending" | "received_verified";
};

export type RankRule = {
  rankId: string;
  code: string;
  name: string;
  level: number;
  directPct: number | null;
  leadershipPct: number | null;
  reviewMonths: number | null;
  salesTarget: number | null;
  achievePercent: number | null;
  teamRequired: number | null;
  activeRequired: number | null;
  eligibleRequired: number | null;
  approvalRequired: boolean;
};
export type SettingItem = {
  key: string;
  value: number;
  description: string | null;
  isPlaceholder: boolean;
};
