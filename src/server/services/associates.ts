import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ApprovalStatus,
  AssociateDetailView,
  AssociateListItem,
  AssociateStatus,
  SponsorOption,
  TreeNode,
  LinkableUser,
  RankHistoryEntry,
  RankRef,
  SponsorRef,
} from "@/lib/associates";
import { AppError } from "@/server/http/errors";
import type { Database } from "@/types/database.types";

/**
 * Associates (Week 4 / 4A). Reads go through the caller's RLS-scoped client (all / own-self; no hierarchy yet). Every write is ONE database
 * function that re-checks permission, scope and state and writes the audit rows in the same transaction. No direct table writes exist.
 */
type Db = SupabaseClient<Database>;
export const ASSOCIATE_PAGE_SIZE = 25;

const safe = (s: string) => s.replace(/[^A-Za-z0-9._@ -]/g, "").trim();
type One<T> = T | T[] | null | undefined;
const one = <T>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
type RankRow = { id: string; code: string; name: string; level: number };
const toRank = (r: RankRow | null): RankRef | null =>
  r ? { id: r.id, code: String(r.code), name: r.name, level: r.level } : null;

// The sponsor is NOT a PostgREST self-embed: hosted PostgREST does not resolve the self-referencing `associates_sponsor_id_fkey` hint (PGRST200),
// which broke every page that listed associates. It is read with ONE batched query under the caller's RLS instead (`sponsorsByIds`), so it is
// still null when the upline is outside the viewer's scope.
const LIST_COLS =
  "id, associate_code, full_name, joining_date, status, user_id, approval_status, sponsor_id, sponsor_code, mobile, email, profession, rank:ranks(id, code, name, level)";
const DETAIL_COLS = LIST_COLS + ", gst, aadhaar, pan, reject_reason, created_at, deactivated_at";
type SponsorRow = { id: string; full_name: string; associate_code: string | null };
type ListRow = {
  id: string;
  associate_code: string | null;
  full_name: string;
  joining_date: string;
  status: string;
  user_id: string | null;
  approval_status: string;
  sponsor_code: string | null;
  mobile: string | null;
  email: string | null;
  profession: string | null;
  sponsor_id: string | null;
  rank?: One<RankRow>;
};

/** Sponsors (id, name, code) for a set of associate ids, in ONE query under the caller's RLS. Invisible sponsors are simply absent. */
export async function sponsorsByIds(db: Db, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const out = new Map<string, SponsorRef>();
  if (unique.length === 0) return out;
  const { data, error } = await db
    .from("associates")
    .select("id, full_name, associate_code")
    .in("id", unique);
  if (error) throw error;
  for (const r of (data ?? []) as SponsorRow[])
    out.set(r.id, {
      id: r.id,
      fullName: r.full_name,
      associateCode: String(r.associate_code ?? ""),
    });
  return out;
}

const toListItem = (r: ListRow, sponsors: Map<string, SponsorRef>): AssociateListItem => {
  const sp = r.sponsor_id ? (sponsors.get(r.sponsor_id) ?? null) : null;
  return {
    id: r.id,
    associateCode: r.associate_code === null ? null : String(r.associate_code),
    approvalStatus: r.approval_status as ApprovalStatus,
    sponsor: sp,
    sponsorCode: r.sponsor_code === null ? null : String(r.sponsor_code),
    mobile: r.mobile,
    email: r.email,
    profession: r.profession,
    fullName: r.full_name,
    rank: toRank(one(r.rank)),
    joiningDate: r.joining_date,
    status: r.status as AssociateStatus,
    hasLogin: r.user_id !== null,
  };
};

/** Associate Directory (P22): search by name or code, filter by rank and status. Newest code last, alphabetical by name. */
export async function listAssociates(
  db: Db,
  f: {
    q?: string;
    rank?: string;
    status?: AssociateStatus;
    approval?: ApprovalStatus;
    page: number;
  },
) {
  let q = db
    .from("associates")
    .select(LIST_COLS, { count: "exact" })
    .order("full_name")
    .order("id");
  const term = f.q ? safe(f.q) : "";
  if (term) q = q.or(`full_name.ilike."*${term}*",associate_code.ilike."*${term}*"`);
  if (f.rank) q = q.eq("rank_id", f.rank);
  if (f.status) q = q.eq("status", f.status);
  if (f.approval) q = q.eq("approval_status", f.approval);
  const start = (f.page - 1) * ASSOCIATE_PAGE_SIZE;
  const { data, count, error } = await q.range(start, start + ASSOCIATE_PAGE_SIZE - 1);
  if (error) throw error;
  const rows = (data ?? []) as unknown as ListRow[];
  const sponsors = await sponsorsByIds(
    db,
    rows.map((r) => r.sponsor_id),
  );
  return {
    associates: rows.map((r) => toListItem(r, sponsors)),
    total: count ?? 0,
    page: f.page,
    pageSize: ASSOCIATE_PAGE_SIZE,
  };
}

/** One associate (RLS decides visibility: invisible = 404). The login details are loaded only when `withLogin` (Super Admin). */
export async function getAssociate(
  db: Db,
  id: string,
  opts: { withLogin?: boolean } = {},
): Promise<AssociateDetailView> {
  const { data, error } = await db
    .from("associates")
    .select(DETAIL_COLS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Associate not found.");
  const row = data as unknown as ListRow & {
    gst: string | null;
    aadhaar: string | null;
    pan: string | null;
    reject_reason: string | null;
    created_at: string;
    deactivated_at: string | null;
  };
  const [{ count: downline, error: dErr }, sponsors] = await Promise.all([
    db.from("associates").select("id", { count: "exact", head: true }).eq("sponsor_id", id),
    sponsorsByIds(db, [row.sponsor_id]),
  ]);
  if (dErr) throw dErr;

  const { data: hist, error: hErr } = await db
    .from("associate_rank_history")
    .select(
      "seq, reason, effective_at, from_rank:ranks!associate_rank_history_from_rank_id_fkey(id, code, name, level), to_rank:ranks!associate_rank_history_to_rank_id_fkey(id, code, name, level)",
    )
    .eq("associate_id", id)
    .order("seq");
  if (hErr) throw hErr;
  type HRow = {
    seq: number;
    reason: string;
    effective_at: string;
    from_rank?: One<RankRow>;
    to_rank?: One<RankRow>;
  };
  const history: RankHistoryEntry[] = ((hist ?? []) as unknown as HRow[]).map((h) => ({
    seq: h.seq,
    reason: h.reason,
    effectiveAt: h.effective_at,
    fromRank: toRank(one(h.from_rank)),
    toRank: toRank(one(h.to_rank)),
  }));

  let login: AssociateDetailView["login"] = null;
  if (opts.withLogin && row.user_id) {
    const { data: u, error: uErr } = await db
      .from("users")
      .select("id, user_id, full_name")
      .eq("id", row.user_id)
      .maybeSingle();
    if (uErr) throw uErr;
    if (u) login = { userId: u.id, loginId: String(u.user_id), fullName: u.full_name };
  }

  return {
    ...toListItem(row, sponsors),
    gst: row.gst,
    aadhaar: row.aadhaar,
    pan: row.pan,
    rejectReason: row.reject_reason,
    downlineCount: downline ?? 0,
    createdAt: row.created_at,
    deactivatedAt: row.deactivated_at,
    login,
    history,
  };
}

/** Active ranks for the Add Associate form (names / codes only: no percentage or target is read). */
export async function listRankOptions(db: Db): Promise<RankRef[]> {
  const { data, error } = await db
    .from("ranks")
    .select("id, code, name, level")
    .eq("is_active", true)
    .order("level");
  if (error) throw error;
  return (data ?? []).map((r) => toRank(r as RankRow)!);
}

/** Every rank (also inactive ones, for the directory filter). */
export async function listRankFilter(db: Db): Promise<RankRef[]> {
  const { data, error } = await db.from("ranks").select("id, code, name, level").order("level");
  if (error) throw error;
  return (data ?? []).map((r) => toRank(r as RankRow)!);
}

/**
 * Users that may be linked (Super Admin only): ACTIVE users whose role is an active advisor-panel role and who are not linked to any associate.
 * The database re-checks all of this when the link is saved.
 */
export async function listLinkableUsers(db: Db): Promise<LinkableUser[]> {
  const { data: roles, error: rErr } = await db
    .from("roles")
    .select("id")
    .eq("panel", "advisor")
    .eq("is_active", true);
  if (rErr) throw rErr;
  const roleIds = (roles ?? []).map((r) => r.id);
  if (roleIds.length === 0) return [];
  const [{ data: users, error: uErr }, { data: linked, error: lErr }] = await Promise.all([
    db
      .from("users")
      .select("id, user_id, full_name")
      .in("role_id", roleIds)
      .eq("status", "active")
      .order("full_name"),
    db.from("associates").select("user_id").not("user_id", "is", null),
  ]);
  if (uErr) throw uErr;
  if (lErr) throw lErr;
  const taken = new Set((linked ?? []).map((a) => a.user_id));
  return (users ?? [])
    .filter((u) => !taken.has(u.id))
    .map((u) => ({ id: u.id, loginId: String(u.user_id), fullName: u.full_name }));
}

export type CreateAssociateInput = {
  fullName: string;
  rankId: string;
  joiningDate: string;
  gst?: string | null;
  sponsorId?: string | null;
  mobile?: string | null;
  email?: string | null;
  profession?: string | null;
  aadhaar?: string | null;
  pan?: string | null;
  idempotencyKey: string;
};

type IdentityInput = { profession?: string | null; aadhaar?: string | null; pan?: string | null };
/** Profession / Aadhaar / PAN have their own database write path (rpc_set_associate_identity). */
async function setIdentity(db: Db, id: string, v: Required<IdentityInput>) {
  const { error } = await db.rpc("rpc_set_associate_identity", {
    p_id: id,
    p_profession: (v.profession ?? null) as unknown as string,
    p_aadhaar: (v.aadhaar ?? null) as unknown as string,
    p_pan: (v.pan ?? null) as unknown as string,
  });
  if (error) throw error;
}

/** Add Associate: associate + generated code + initial rank history + audit, atomically (one database function). */
export async function createAssociate(db: Db, v: CreateAssociateInput) {
  const { data, error } = await db.rpc("rpc_create_associate", {
    p_full_name: v.fullName,
    p_rank_id: v.rankId,
    p_joining_date: v.joiningDate,
    // explicit null (not undefined): an omitted argument would not match the function signature
    p_gst: (v.gst ?? null) as unknown as string,
    p_idempotency_key: v.idempotencyKey,
    p_sponsor_id: (v.sponsorId ?? null) as unknown as string,
    p_mobile: (v.mobile ?? null) as unknown as string,
    p_email: (v.email ?? null) as unknown as string,
  });
  if (error) throw error;
  const r = data as {
    id: string;
    associateCode: string;
    sponsorCode: string | null;
    replayed: boolean;
  };
  if (v.profession || v.aadhaar || v.pan)
    await setIdentity(db, r.id, {
      profession: v.profession ?? null,
      aadhaar: v.aadhaar ?? null,
      pan: v.pan ?? null,
    });
  return r;
}

/**
 * Edit Associate: name, joining date, GST, contact (rpc_update_associate: approved + active only) and profession / Aadhaar / PAN
 * (rpc_set_associate_identity: any non-rejected associate). Unspecified fields keep their current value; a path is called only when one of its
 * fields actually changes, so a pending associate's identity can still be corrected.
 */
export async function updateAssociate(
  db: Db,
  id: string,
  v: {
    fullName?: string;
    joiningDate?: string;
    gst?: string | null;
    mobile?: string | null;
    email?: string | null;
  } & IdentityInput,
) {
  const current = await getAssociate(db, id);
  const pick = <T>(next: T | undefined, cur: T) => (next === undefined ? cur : next);
  const base = {
    fullName: pick(v.fullName, current.fullName),
    joiningDate: pick(v.joiningDate, current.joiningDate),
    gst: pick(v.gst, current.gst) ?? null,
    mobile: pick(v.mobile, current.mobile) ?? null,
    email: pick(v.email, current.email) ?? null,
  };
  const baseChanged =
    base.fullName !== current.fullName ||
    base.joiningDate !== current.joiningDate ||
    base.gst !== (current.gst ?? null) ||
    base.mobile !== (current.mobile ?? null) ||
    base.email !== (current.email ?? null);
  if (baseChanged) {
    const { error } = await db.rpc("rpc_update_associate", {
      p_id: id,
      p_full_name: base.fullName,
      p_joining_date: base.joiningDate,
      p_gst: base.gst as unknown as string,
      p_mobile: base.mobile as unknown as string,
      p_email: base.email as unknown as string,
    });
    if (error) throw error;
  }
  const identity = {
    profession: pick(v.profession, current.profession) ?? null,
    aadhaar: pick(v.aadhaar, current.aadhaar) ?? null,
    pan: pick(v.pan, current.pan) ?? null,
  };
  if (
    identity.profession !== (current.profession ?? null) ||
    identity.aadhaar !== (current.aadhaar ?? null) ||
    identity.pan !== (current.pan ?? null)
  )
    await setIdentity(db, id, identity);
  return { id };
}

/** Deactivate (P22): never deletes; repeating it is a safe no-op (`changed: false`). */
export async function deactivateAssociate(db: Db, id: string) {
  const { data, error } = await db.rpc("rpc_deactivate_associate", { p_id: id });
  if (error) throw error;
  return data as { id: string; status: "inactive"; changed: boolean };
}

/** Link (userId) or unlink (null) the advisor login that IS this associate. Super Admin only; never creates a user or changes a role. */
export async function setAssociateLogin(db: Db, id: string, userId: string | null) {
  const { data, error } = await db.rpc("rpc_set_associate_login", {
    p_id: id,
    p_user_id: userId as unknown as string, // null = unlink
  });
  if (error) throw error;
  return data as { id: string; userId: string | null; changed: boolean };
}

/**
 * Associates that may SPONSOR a new associate (active, approved, rank at or above the Sponsor Code minimum). Read under the caller's RLS; the database
 * re-checks the rule when the associate is saved.
 */
export async function listSponsorOptions(db: Db): Promise<SponsorOption[]> {
  const { data: min } = await db
    .from("settings")
    .select("value")
    .eq("key", "associates.sponsor_code_min_rank_level")
    .maybeSingle();
  const minLevel = Number(min?.value ?? 2) || 2;
  const { data, error } = await db
    .from("associates")
    .select("id, full_name, associate_code, rank:ranks!inner(code, level)")
    .eq("status", "active")
    .eq("approval_status", "approved")
    .gte("rank.level", minLevel)
    .order("full_name")
    .limit(500);
  if (error) throw error;
  type Row = { id: string; full_name: string; associate_code: string; rank: One<{ code: string }> };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    fullName: r.full_name,
    associateCode: String(r.associate_code),
    rankCode: String(one(r.rank)?.code ?? ""),
  }));
}

/**
 * Team Tree (P23, FR-ASC-006): every APPROVED associate the viewer may see, linked by sponsor. A Super Admin / Management / Sales Admin sees the whole
 * network (several roots); an Advisor sees himself and his downline only (his own node is the root: his upline is outside his scope).
 */
export async function teamTree(db: Db): Promise<{ roots: TreeNode[]; total: number }> {
  const { data, error } = await db
    .from("associates")
    .select(
      "id, associate_code, full_name, status, sponsor_id, sponsor_code, rank:ranks(id, code, name, level)",
    )
    .eq("approval_status", "approved")
    .order("full_name")
    .limit(5000);
  if (error) throw error;
  type Row = {
    id: string;
    associate_code: string;
    full_name: string;
    status: string;
    sponsor_id: string | null;
    sponsor_code: string | null;
    rank?: One<RankRow>;
  };
  const rows = (data ?? []) as unknown as Row[];
  const nodes = new Map<string, TreeNode>(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        associateCode: String(r.associate_code),
        fullName: r.full_name,
        rank: toRank(one(r.rank)),
        status: r.status as AssociateStatus,
        sponsorId: r.sponsor_id,
        sponsorCode: r.sponsor_code === null ? null : String(r.sponsor_code),
        children: [],
      },
    ]),
  );
  const roots: TreeNode[] = [];
  for (const n of nodes.values()) {
    const parent = n.sponsorId ? nodes.get(n.sponsorId) : undefined;
    if (parent) parent.children.push(n);
    else roots.push(n); // no sponsor, or a sponsor outside the viewer's scope
  }
  return { roots, total: rows.length };
}

/** The caller's own Sponsor Code card (P24): null when the login is not linked to an approved associate. */
export async function mySponsorCard(db: Db, authUserId: string) {
  const { data, error } = await db
    .from("associates")
    .select("id, associate_code, full_name, sponsor_code, status, rank:ranks(code, name, level)")
    .eq("user_id", authUserId)
    .eq("approval_status", "approved")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const r = data as unknown as {
    id: string;
    associate_code: string;
    full_name: string;
    sponsor_code: string | null;
    status: string;
    rank?: One<{ code: string; name: string; level: number }>;
  };
  return {
    id: r.id,
    associateCode: String(r.associate_code),
    fullName: r.full_name,
    sponsorCode: r.sponsor_code === null ? null : String(r.sponsor_code),
    status: r.status as AssociateStatus,
    rank: one(r.rank),
  };
}

/** Approve (code + rank history + tree position) or reject (reason required) a pending join request. */
export async function decideJoin(db: Db, id: string, v: { approve: boolean; reason?: string }) {
  const { data, error } = await db.rpc("rpc_decide_join", {
    p_id: id,
    p_approve: v.approve,
    p_reason: (v.reason ?? null) as unknown as string,
  });
  if (error) throw error;
  return data as { id: string; status: "approved" | "rejected" };
}

/** Associates that can be credited as the SELLER of a booking (active + approved). For staff with full booking access. */
export async function listSellerOptions(db: Db): Promise<SponsorOption[]> {
  const { data, error } = await db
    .from("associates")
    .select("id, full_name, associate_code, rank:ranks(code)")
    .eq("status", "active")
    .eq("approval_status", "approved")
    // a self-registered associate is offered as a seller only once the profile is completed (activation)
    .eq("onboarding_status", "active")
    .order("full_name")
    .limit(1000);
  if (error) throw error;
  type Row = { id: string; full_name: string; associate_code: string; rank: One<{ code: string }> };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    fullName: r.full_name,
    associateCode: String(r.associate_code),
    rankCode: String(one(r.rank)?.code ?? ""),
  }));
}
