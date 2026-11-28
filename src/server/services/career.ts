import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CareerProgress,
  InvestmentItem,
  PromotionRequestItem,
  ReferralItem,
} from "@/lib/sales-team";
import { AppError } from "@/server/http/errors";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
type One<T> = T | T[] | null | undefined;
const one = <T>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Target progress (FR-CAR-006): computed live by the database for an associate the caller may see; anything else is a 404. */
export async function careerProgress(db: Db, associateId: string): Promise<CareerProgress> {
  const { data, error } = await db.rpc("rpc_career_progress", { p_associate: associateId });
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Associate not found.");
  return data as unknown as CareerProgress;
}

/** The caller's own associate id (null when the login is not linked to an approved associate). */
export async function ownAssociateId(db: Db, authUserId: string): Promise<string | null> {
  const { data, error } = await db
    .from("associates")
    .select("id")
    .eq("user_id", authUserId)
    .eq("approval_status", "approved")
    .maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

export async function processPromotion(db: Db, associateId: string) {
  const { data, error } = await db.rpc("rpc_process_promotion", { p_associate: associateId });
  if (error) throw error;
  return data as { outcome: "promoted" | "approval_requested"; requestId?: string };
}

export async function decidePromotion(db: Db, id: string, v: { approve: boolean; note?: string }) {
  const { data, error } = await db.rpc("rpc_decide_promotion", {
    p_request: id,
    p_approve: v.approve,
    p_note: (v.note ?? null) as unknown as string,
  });
  if (error) throw error;
  return data;
}

export async function listPromotions(db: Db): Promise<PromotionRequestItem[]> {
  const { data, error } = await db
    .from("promotion_requests")
    .select(
      "id, associate_id, status, requested_at, decided_at, decision_note, associate:associates(full_name), from_rank:ranks!promotion_requests_from_rank_id_fkey(code), to_rank:ranks!promotion_requests_to_rank_id_fkey(code)",
    )
    .order("requested_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  type R = {
    id: string;
    associate_id: string;
    status: string;
    requested_at: string;
    decided_at: string | null;
    decision_note: string | null;
    associate?: One<{ full_name: string }>;
    from_rank?: One<{ code: string }>;
    to_rank?: One<{ code: string }>;
  };
  return ((data ?? []) as unknown as R[]).map((r) => ({
    id: r.id,
    associateId: r.associate_id,
    associateName: one(r.associate)?.full_name ?? "—",
    fromRank: String(one(r.from_rank)?.code ?? ""),
    toRank: String(one(r.to_rank)?.code ?? ""),
    status: r.status as PromotionRequestItem["status"],
    requestedAt: r.requested_at,
    decidedAt: r.decided_at,
    decisionNote: r.decision_note,
  }));
}

// ---- investors -----------------------------------------------------------------------------------------------------------------------------------
const ICOLS =
  "id, amount, payment_status, payment_reference, created_at, verified_at, sponsor_code_entered, investor:investors(id, investor_code, full_name, mobile, user_id), project:projects(name), sponsor:associates(full_name)";
type IRow = {
  id: string;
  amount: number;
  payment_status: string;
  payment_reference: string | null;
  created_at: string;
  verified_at: string | null;
  sponsor_code_entered: string | null;
  investor?: One<{
    id: string;
    investor_code: string;
    full_name: string;
    mobile: string | null;
    user_id: string | null;
  }>;
  project?: One<{ name: string }>;
  sponsor?: One<{ full_name: string }>;
};

/** Investor List (P27) / own investments: RLS decides (all, or the investor's own record). */
export const INVESTMENT_PAGE_SIZE = 25;
export type InvestmentFilters = {
  /** investor name, investor code or mobile */
  q?: string;
  status?: "pending" | "received_verified";
  page: number;
};
const safeTerm = (v?: string) => (v ?? "").replace(/[^A-Za-z0-9._@ -]/g, "").trim();

export async function listInvestments(
  db: Db,
  f: InvestmentFilters = { page: 1 },
): Promise<{ investments: InvestmentItem[]; total: number; page: number; pageSize: number }> {
  const term = safeTerm(f.q);
  let q = db
    .from("investments")
    .select(term ? ICOLS.replace("investor:investors(", "investor:investors!inner(") : ICOLS, {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .order("id");
  if (term)
    q = q.or(`full_name.ilike.*${term}*,investor_code.ilike.*${term}*,mobile.ilike.*${term}*`, {
      referencedTable: "investor",
    });
  if (f.status) q = q.eq("payment_status", f.status);
  const start = (f.page - 1) * INVESTMENT_PAGE_SIZE;
  const { data, count, error } = await q.range(start, start + INVESTMENT_PAGE_SIZE - 1);
  if (error) {
    if ((error as { code?: string }).code === "PGRST103") {
      const { count: c } = await q.range(0, 0);
      return { investments: [], total: c ?? 0, page: f.page, pageSize: INVESTMENT_PAGE_SIZE };
    }
    throw error;
  }
  const investments = ((data ?? []) as unknown as IRow[]).map((r) => {
    const inv = one(r.investor);
    return {
      id: r.id,
      investorId: inv?.id ?? "",
      investorCode: String(inv?.investor_code ?? ""),
      investorName: inv?.full_name ?? "—",
      mobile: inv?.mobile ?? null,
      amount: Number(r.amount),
      projectName: one(r.project)?.name ?? null,
      sponsorName: one(r.sponsor)?.full_name ?? null,
      sponsorCode: r.sponsor_code_entered,
      paymentStatus: r.payment_status as InvestmentItem["paymentStatus"],
      paymentReference: r.payment_reference,
      createdAt: r.created_at,
      verifiedAt: r.verified_at,
      hasLogin: !!inv?.user_id,
    };
  });
  return { investments, total: count ?? 0, page: f.page, pageSize: INVESTMENT_PAGE_SIZE };
}

export async function createInvestment(
  db: Db,
  v: {
    fullName: string;
    mobile: string | null;
    email: string | null;
    amount: number;
    projectId?: string | null;
    sponsorCode: string | null;
    note?: string | null;
    idempotencyKey: string;
  },
) {
  const nul = (x: string | null | undefined) => (x ?? null) as unknown as string;
  const { data, error } = await db.rpc("rpc_create_investment", {
    p_full_name: v.fullName,
    p_mobile: nul(v.mobile),
    p_email: nul(v.email),
    p_amount: v.amount,
    p_project_id: nul(v.projectId),
    p_sponsor_code: nul(v.sponsorCode),
    p_note: nul(v.note),
    p_idempotency_key: v.idempotencyKey,
  });
  if (error) throw error;
  return data as { id: string; investorId?: string; investorCode?: string; replayed: boolean };
}

export async function verifyInvestment(db: Db, id: string, reference: string) {
  const { data, error } = await db.rpc("rpc_verify_investment", {
    p_id: id,
    p_reference: reference,
  });
  if (error) throw error;
  return data as { id: string; changed: boolean };
}

export async function setInvestorLogin(db: Db, investorId: string, userId: string | null) {
  const { data, error } = await db.rpc("rpc_set_investor_login", {
    p_id: investorId,
    p_user_id: userId as unknown as string,
  });
  if (error) throw error;
  return data;
}

export async function myReferrals(db: Db): Promise<ReferralItem[]> {
  const { data, error } = await db.rpc("rpc_my_referrals");
  if (error) throw error;
  return (
    (data ?? []) as {
      investment_id: string;
      investor_name: string;
      invested_on: string;
      payment_status: string;
    }[]
  ).map((r) => ({
    investmentId: r.investment_id,
    investorName: r.investor_name,
    investedOn: r.invested_on,
    paymentStatus: r.payment_status as ReferralItem["paymentStatus"],
  }));
}

/** Active users of the investor panel that are not linked to an investor yet (for the Super Admin's link action). */
export async function listInvestorLoginOptions(db: Db) {
  const { data: roles } = await db
    .from("roles")
    .select("id")
    .eq("panel", "investor")
    .eq("is_active", true);
  const roleIds = (roles ?? []).map((r) => r.id);
  if (roleIds.length === 0) return [];
  const [{ data: users }, { data: linked }] = await Promise.all([
    db
      .from("users")
      .select("id, user_id, full_name")
      .in("role_id", roleIds)
      .eq("status", "active")
      .order("full_name"),
    db.from("investors").select("user_id").not("user_id", "is", null),
  ]);
  const taken = new Set((linked ?? []).map((l) => l.user_id));
  return (users ?? [])
    .filter((u) => !taken.has(u.id))
    .map((u) => ({ id: u.id, loginId: String(u.user_id), fullName: u.full_name }));
}
