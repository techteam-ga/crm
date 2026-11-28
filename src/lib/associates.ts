/**
 * Associates (Week 4 / 4A; FR-ASC-001, Table 14 P22, Table 20). An associate is a BUSINESS PROFILE: rank, Associate Code, joining date, rank
 * history, optional GST (FR-ACC-006). "Property Advisor" is a LOGIN ROLE; PA … CBP are business RANKS and never grant permissions.
 * NOT in 4A: sponsor / upline / downline / Sponsor Code (4B), public join (OI-12), commission, payouts, targets, promotion, associate KYC.
 * The Associate Code format is a DEV PLACEHOLDER until the client gives the final format; it is NOT the Sponsor Code.
 */
export const ASSOCIATE_PANELS = ["admin", "advisor"] as const;
/**
 * Profession dropdown (Add / Edit Associate). Fixed list — PLACEHOLDER, client to confirm (docs/CLIENT_DECISIONS_REQUIRED.md).
 * Mirrored by the CHECK constraint in supabase/migrations/20270503100000_identity_fields.sql.
 */
export const PROFESSIONS = [
  "Salaried",
  "Business",
  "Self-employed",
  "Professional",
  "Real-estate agent",
  "Retired",
  "Homemaker",
  "Student",
  "Other",
] as const;
export type Profession = (typeof PROFESSIONS)[number];
export const ASSOCIATE_STATUSES = ["active", "inactive"] as const;
export type AssociateStatus = (typeof ASSOCIATE_STATUSES)[number];
export const APPROVAL_STATUSES = ["pending", "approved", "rejected"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];
export const APPROVAL_LABEL: Record<ApprovalStatus, string> = {
  pending: "Pending approval",
  approved: "Approved",
  rejected: "Rejected",
};
/** Week 4 / 4B: sponsor, Sponsor Code and join approval were added. The Sponsor Code is NOT the Associate Code. */
export type SponsorRef = { id: string; fullName: string; associateCode: string };

export type RankRef = { id: string; code: string; name: string; level: number };

/** Directory row (P22): only what the directory shows. No contact, KYC, earnings or customer data exists here. */
export type AssociateListItem = {
  id: string;
  /** Empty for a pending / rejected join request (the code is issued at approval). */
  associateCode: string | null;
  approvalStatus: ApprovalStatus;
  /** Only when the sponsor is inside the viewer's scope (an Advisor does not see his upline). */
  sponsor: SponsorRef | null;
  sponsorCode: string | null;
  mobile: string | null;
  email: string | null;
  profession: string | null;
  fullName: string;
  rank: RankRef | null;
  joiningDate: string;
  status: AssociateStatus;
  hasLogin: boolean;
};

export type RankHistoryEntry = {
  seq: number;
  fromRank: RankRef | null;
  toRank: RankRef | null;
  /** 'initial' only in 4A (promotion / correction are future decisions). */
  reason: string;
  effectiveAt: string;
};

export type AssociateDetailView = AssociateListItem & {
  gst: string | null;
  aadhaar: string | null;
  pan: string | null;
  rejectReason: string | null;
  downlineCount: number;
  createdAt: string;
  deactivatedAt: string | null;
  /** Shown only to callers who may manage the login link (Super Admin); otherwise null. */
  login: { userId: string; loginId: string; fullName: string } | null;
  history: RankHistoryEntry[];
};

/** An existing ACTIVE advisor-panel user that is not linked to any associate (the only kind that can be linked). */
export type LinkableUser = { id: string; loginId: string; fullName: string };

export const ASSOCIATE_STATUS_LABEL: Record<AssociateStatus, string> = {
  active: "Active",
  inactive: "Inactive",
};
export const RANK_REASON_LABEL: Record<string, string> = { initial: "Initial rank" };

/** Team Tree node (P23). Built from the associates the viewer may see (all, or own + downline). */
export type TreeNode = {
  id: string;
  associateCode: string;
  fullName: string;
  rank: RankRef | null;
  status: AssociateStatus;
  sponsorId: string | null;
  sponsorCode: string | null;
  children: TreeNode[];
};
export type SponsorOption = {
  id: string;
  fullName: string;
  associateCode: string;
  rankCode: string;
};
