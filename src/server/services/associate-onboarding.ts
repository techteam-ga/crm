import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ApplicationView,
  OnboardingDetails,
  OnboardingDocType,
  OnboardingStatus,
  PendingJoinRequest,
} from "@/lib/onboarding";
import { canAssignBookingAfterApproval, type BookingProjectOption } from "@/lib/onboarding";
import type { Access } from "@/lib/permissions";
import { createSupabaseAdminClient } from "@/server/db/admin-client";
import { listProjects } from "@/server/services/projects";
import { AppError, mapDbError } from "@/server/http/errors";
import { validateUpload, type UploadInput } from "@/server/storage/kyc-files";
import type { KycStorage } from "@/server/storage/kyc-storage";
import type { Database } from "@/types/database.types";
import { sponsorsByIds } from "./associates";
import { withTruncation, type Truncatable } from "./fetch-all";

/**
 * Associate onboarding (self-registration through a Sponsor link). The applicant's login holds NO module permission, so its own application is
 * read and written with the service-role client, ALWAYS keyed by the authenticated session's user id (never by anything the browser sends).
 * The database functions re-check ownership and state (rpc_save_onboarding_document, rpc_complete_onboarding: service role only).
 */
type Db = SupabaseClient<Database>;
type One<T> = T | T[] | null | undefined;
const one = <T>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

const settingValue = async (admin: Db, key: string) =>
  (await admin.from("settings").select("value").eq("key", key).maybeSingle()).data?.value ?? null;

async function docTypes(admin: Db): Promise<OnboardingDocType[]> {
  const { data, error } = await admin
    .from("master_items")
    .select("id, label, meta, sort_order")
    .eq("master_type", "associate_document_type")
    .eq("is_active", true)
    .order("sort_order");
  if (error) throw error;
  return (data ?? []).map((t) => ({
    id: t.id,
    label: t.label,
    required: (t.meta as { required?: boolean } | null)?.required === true,
  }));
}

/** Does this login own an application that is not yet active? Cheap check used by the app shell to send applicants to /application. */
export async function hasOpenApplication(authUserId: string): Promise<boolean> {
  const { data, error } = await createSupabaseAdminClient()
    .from("associates")
    .select("id")
    .eq("applicant_user_id", authUserId)
    .neq("onboarding_status", "active")
    .maybeSingle();
  if (error) throw error;
  return !!data;
}

/** The signed-in applicant's own application (status, what is still needed). null = this login has no application. */
export async function getMyApplication(authUserId: string): Promise<ApplicationView | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("associates")
    .select(
      "id, full_name, mobile, email, associate_code, approval_status, onboarding_status, reject_reason, created_at, decided_at, profile_completed_at, sponsor_id",
    )
    .eq("applicant_user_id", authUserId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const a = data as unknown as {
    id: string;
    full_name: string;
    mobile: string | null;
    email: string | null;
    associate_code: string | null;
    onboarding_status: string;
    reject_reason: string | null;
    created_at: string;
    decided_at: string | null;
    profile_completed_at: string | null;
    sponsor_id: string | null;
  };
  const [{ data: prof }, { data: docs }, types, fee, modes] = await Promise.all([
    admin
      .from("associate_profiles")
      .select("date_of_birth, city, state")
      .eq("associate_id", a.id)
      .maybeSingle(),
    admin
      .from("associate_documents")
      .select("id, document_type_id, original_filename, created_at")
      .eq("associate_id", a.id)
      .order("created_at", { ascending: false }),
    docTypes(admin),
    settingValue(admin, "associates.joining_fee_amount"),
    settingValue(admin, "associates.joining_fee_modes"),
  ]);
  const sponsor = (await sponsorsByIds(admin, [a.sponsor_id])).get(a.sponsor_id ?? "") ?? null;
  return {
    id: a.id,
    fullName: a.full_name,
    mobile: a.mobile,
    email: a.email,
    associateCode: a.associate_code === null ? null : String(a.associate_code),
    status: a.onboarding_status as OnboardingStatus,
    rejectReason: a.reject_reason,
    submittedAt: a.created_at,
    decidedAt: a.decided_at,
    completedAt: a.profile_completed_at,
    sponsorName: sponsor?.fullName ?? null,
    dateOfBirth: prof?.date_of_birth ?? null,
    city: prof?.city ?? null,
    state: prof?.state ?? null,
    documents: (docs ?? []).map((d) => ({
      id: d.id,
      documentTypeId: d.document_type_id,
      filename: d.original_filename,
      uploadedAt: d.created_at,
    })),
    documentTypes: types,
    joiningFee: Number(fee ?? 0) || 0,
    feeModes: Array.isArray(modes) ? (modes as string[]) : [],
  };
}

/**
 * Upload one onboarding document for the signed-in applicant. Same order as customer KYC (customer-documents.ts): validate → store under a
 * server-generated key → record the row; if recording fails, remove the object (compensation).
 */
export async function uploadOnboardingDocument(
  storage: KycStorage,
  authUserId: string,
  input: { documentTypeId: string; file: UploadInput },
) {
  const app = await getMyApplication(authUserId);
  if (!app) throw new AppError(404, "NOT_FOUND", "Application not found.");
  if (app.status !== "profile_pending")
    throw new AppError(
      409,
      "CONFLICT",
      "Documents can be uploaded only after approval and before activation.",
    );
  if (!app.documentTypes.some((t) => t.id === input.documentTypeId))
    throw new AppError(422, "INVALID_DOCUMENT_TYPE", "Select a valid document type.", {
      documentTypeId: ["Select a valid document type."],
    });
  const check = validateUpload(input.file);
  if (!check.ok)
    throw new AppError(check.code === "FILE_TOO_LARGE" ? 413 : 422, check.code, check.message, {
      file: [check.message],
    });
  const key = `associates/${app.id}/${randomUUID()}.${check.ext}`;
  await storage.upload(key, input.file.bytes, check.mime);
  const { data, error } = await createSupabaseAdminClient().rpc("rpc_save_onboarding_document", {
    p_user: authUserId,
    p_document_type_id: input.documentTypeId,
    p_storage_path: key,
    p_filename: check.safeName,
    p_content_type: check.mime,
    p_size: check.size,
    p_sha256: check.sha256,
  });
  if (error) {
    try {
      await storage.remove([key]);
    } catch {
      console.error(`ORPHAN_KYC_OBJECT: ${key}`);
    }
    throw mapDbError(error) ?? error;
  }
  return { id: (data as { id: string }).id, filename: check.safeName };
}

/** Complete Profile → activation (the login becomes a Property Advisor linked to the associate). */
export async function completeOnboarding(authUserId: string, body: Record<string, unknown>) {
  const { data, error } = await createSupabaseAdminClient().rpc("rpc_complete_onboarding", {
    p_user: authUserId,
    p: body as never,
  });
  if (error) throw mapDbError(error) ?? error;
  return data as { id: string; status: "active" };
}

/** Pending join requests the caller may see (staff: all; an advisor: those placed under his downline). RLS decides. */
export const PENDING_JOIN_LIMIT = 200;
export async function listPendingJoins(db: Db): Promise<Truncatable<PendingJoinRequest>> {
  const { data, error } = await db
    .from("associates")
    .select("id, full_name, mobile, email, created_at, applicant_user_id, sponsor_id")
    .eq("approval_status", "pending")
    .order("created_at", { ascending: true })
    .limit(PENDING_JOIN_LIMIT + 1);
  if (error) throw error;
  type Row = {
    id: string;
    full_name: string;
    mobile: string | null;
    email: string | null;
    created_at: string;
    applicant_user_id: string | null;
    sponsor_id: string | null;
  };
  const rows = (data ?? []) as unknown as Row[];
  const sponsors = await sponsorsByIds(
    db,
    rows.map((r) => r.sponsor_id),
  );
  const mapped = rows.map((r) => {
    const sp = r.sponsor_id ? (sponsors.get(r.sponsor_id) ?? null) : null;
    return {
      id: r.id,
      fullName: r.full_name,
      mobile: r.mobile,
      email: r.email,
      submittedAt: r.created_at,
      selfRegistered: r.applicant_user_id !== null,
      sponsor: sp,
    };
  });
  return withTruncation(mapped, PENDING_JOIN_LIMIT);
}

/** Can the caller decide this request? (same rule as the database: staff, or the sponsor / an upline of the sponsor). */
export async function canDecideJoin(db: Db, associateId: string): Promise<boolean> {
  const { data, error } = await db.rpc("rpc_can_decide_join", { p_id: associateId });
  if (error) return false;
  return data === true;
}

/** Onboarding details for the associate profile page (RLS: the person and staff with associates scope all). Bank number masked unless `unmasked`. */
export async function getOnboardingDetails(
  db: Db,
  associateId: string,
  opts: { unmasked: boolean },
): Promise<OnboardingDetails | null> {
  const [{ data: a }, { data: p }, { data: n }, { data: f }, { data: d }] = await Promise.all([
    db
      .from("associates")
      .select("onboarding_status, profile_completed_at, pan, aadhaar, profession")
      .eq("id", associateId)
      .maybeSingle(),
    db.from("associate_profiles").select("*").eq("associate_id", associateId).maybeSingle(),
    db
      .from("associate_nominees")
      .select("name, relationship, phone")
      .eq("associate_id", associateId)
      .maybeSingle(),
    db
      .from("associate_joining_fees")
      .select("amount, mode, reference, paid_on, status")
      .eq("associate_id", associateId)
      .maybeSingle(),
    db
      .from("associate_documents")
      .select("id, original_filename, created_at, type:master_items(label)")
      .eq("associate_id", associateId)
      .order("created_at", { ascending: false }),
  ]);
  if (!a || (!p && !n && !f && !(d ?? []).length)) return null;
  const acct = p?.bank_account_number ?? null;
  const row = a as unknown as {
    onboarding_status: string;
    profile_completed_at: string | null;
    pan: string | null;
    aadhaar: string | null;
    profession: string | null;
  };
  return {
    status: row.onboarding_status as OnboardingStatus,
    completedAt: row.profile_completed_at,
    pan: row.pan,
    aadhaarLast4: row.aadhaar ? row.aadhaar.slice(-4) : null,
    profession: row.profession,
    dateOfBirth: p?.date_of_birth ?? null,
    address: p ? [p.address_line, p.city, p.state, p.pincode].filter(Boolean).join(", ") : null,
    bank: p?.bank_account_holder
      ? {
          holder: p.bank_account_holder,
          account: acct ? (opts.unmasked ? acct : `XXXX${acct.slice(-4)}`) : null,
          ifsc: p.bank_ifsc,
          name: p.bank_name,
        }
      : null,
    nominee: n ? { name: n.name, relationship: n.relationship, phone: n.phone } : null,
    joiningFee: f
      ? {
          amount: Number(f.amount),
          mode: f.mode,
          reference: f.reference,
          paidOn: f.paid_on,
          status: f.status,
        }
      : null,
    documents: (d ?? []).map((x) => ({
      id: x.id,
      filename: x.original_filename,
      uploadedAt: x.created_at,
      type: one((x as unknown as { type: One<{ label: string }> }).type)?.label ?? "",
    })),
  };
}

/** Pending requests visible to the caller + which of them the caller may decide (for the Team / Sponsor pages). */
export async function pendingJoinsForViewer(db: Db) {
  const requests = await listPendingJoins(db);
  const flags = await Promise.all(requests.map((r) => canDecideJoin(db, r.id)));
  return {
    requests,
    truncated: requests.truncated,
    decidable: requests.filter((_, i) => flags[i]).map((r) => r.id),
  };
}

/**
 * Projects for the "Assign a booking" pop-up shown after an approval — only for callers with full booking + customer access (otherwise null and
 * no pop-up). Read under the caller's RLS.
 */
export async function bookingAfterApproval(
  db: Db,
  access: Access,
): Promise<{ projects: BookingProjectOption[] } | null> {
  if (!canAssignBookingAfterApproval(access)) return null;
  const projects = await listProjects(db).catch(() => []);
  return { projects: projects.map((p) => ({ id: p.id, name: p.name, location: p.location })) };
}
