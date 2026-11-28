import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CustomerDetailView,
  CustomerListItem,
  DocumentView,
  FormOption,
  NomineeView,
} from "@/lib/customers";
import { AppError } from "@/server/http/errors";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const CUSTOMER_PAGE_SIZE = 25;

/** Only characters that are harmless inside a PostgREST filter value / LIKE pattern. */
const safe = (s: string) => s.replace(/[^A-Za-z0-9.@ -]/g, "").trim();

async function masterLabels(
  db: Db,
  type: "customer_source" | "document_type",
): Promise<Map<string, string>> {
  const { data, error } = await db.from("master_items").select("id, label").eq("master_type", type);
  if (error) throw error;
  return new Map((data ?? []).map((m) => [m.id, m.label]));
}

/** Active options for the forms: customer sources and document types (document types may be EMPTY — client pending). */
export async function listFormOptions(
  db: Db,
): Promise<{ sources: FormOption[]; documentTypes: FormOption[] }> {
  const { data, error } = await db
    .from("master_items")
    .select("id, label, master_type, sort_order")
    .eq("is_active", true)
    .in("master_type", ["customer_source", "document_type"])
    .order("sort_order")
    .order("label");
  if (error) throw error;
  const pick = (t: string) =>
    (data ?? []).filter((m) => m.master_type === t).map((m) => ({ id: m.id, label: m.label }));
  return { sources: pick("customer_source"), documentTypes: pick("document_type") };
}

/** Customer List (P08 / FR-CRM-002): search by name (also phone / email) and filter by source. Plot/project/associate need Booking + Associates. */
export async function listCustomers(
  db: Db,
  f: { q?: string; source?: string; page: number; limit?: number },
) {
  const size = f.limit ?? CUSTOMER_PAGE_SIZE;
  let q = db
    .from("customers")
    .select("id, name, phone, email, source_id", { count: "exact" })
    .order("name")
    .order("id");
  const term = f.q ? safe(f.q) : "";
  if (term) q = q.or(`name.ilike."*${term}*",phone.ilike."*${term}*",email.ilike."*${term}*"`);
  if (f.source) q = q.eq("source_id", f.source);
  const start = (f.page - 1) * size;
  const { data, count, error } = await q.range(start, start + size - 1);
  if (error) throw error;
  const rows = data ?? [];
  const [labels, summary] = await Promise.all([
    masterLabels(db, "customer_source"),
    rows.length
      ? db
          .from("customer_kyc_summary")
          .select("customer_id, document_count, last_uploaded_at")
          .in(
            "customer_id",
            rows.map((r) => r.id),
          )
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (summary.error) throw summary.error;
  const kyc = new Map((summary.data ?? []).map((s) => [s.customer_id, s]));
  const customers: CustomerListItem[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    email: r.email,
    sourceId: r.source_id,
    sourceLabel: r.source_id ? (labels.get(r.source_id) ?? "—") : "Associate referral",
    documentCount: kyc.get(r.id)?.document_count ?? 0,
    lastUploadedAt: kyc.get(r.id)?.last_uploaded_at ?? null,
  }));
  return { customers, total: count ?? 0, page: f.page, pageSize: size };
}

export async function listDocuments(db: Db, customerId: string): Promise<DocumentView[]> {
  const [{ data, error }, labels] = await Promise.all([
    db
      .from("customer_documents")
      .select("id, document_type_id, original_filename, content_type, size_bytes, created_at")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false }),
    masterLabels(db, "document_type"),
  ]);
  if (error) throw error;
  // The internal storage key is deliberately NOT selected: it never leaves the server.
  return (data ?? []).map((d) => ({
    id: d.id,
    documentTypeId: d.document_type_id,
    documentTypeLabel: labels.get(d.document_type_id) ?? "—",
    filename: d.original_filename,
    contentType: d.content_type,
    sizeBytes: Number(d.size_bytes),
    uploadedAt: d.created_at,
  }));
}

/** Customer Profile (P09): contact info, nominees, KYC summary + document metadata. RLS decides visibility (404 when not allowed). */
export async function getCustomer(db: Db, id: string): Promise<CustomerDetailView> {
  const { data, error } = await db
    .from("customers")
    .select(
      "id, name, phone, email, address, gst, aadhaar, pan, source_id, associate_id, user_id, created_at, updated_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Customer not found.");
  const [labels, nomineesRes, documents] = await Promise.all([
    masterLabels(db, "customer_source"),
    db
      .from("nominees")
      .select("id, name, relationship, phone")
      .eq("customer_id", id)
      .order("created_at"),
    listDocuments(db, id),
  ]);
  if (nomineesRes.error) throw nomineesRes.error;
  const nominees: NomineeView[] = (nomineesRes.data ?? []).map((n) => ({
    id: n.id,
    name: n.name,
    relationship: n.relationship,
    phone: n.phone,
  }));
  return {
    id: data.id,
    name: data.name,
    phone: data.phone,
    email: data.email,
    address: data.address,
    gst: data.gst,
    aadhaar: data.aadhaar,
    pan: data.pan,
    associateId: data.associate_id,
    sourceId: data.source_id,
    sourceLabel: data.source_id ? (labels.get(data.source_id) ?? "—") : "Associate referral",
    hasLogin: data.user_id !== null,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
    nominees,
    documents,
    documentCount: documents.length,
    lastUploadedAt: documents[0]?.uploadedAt ?? null,
  };
}

type CustomerInput = {
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  gst?: string | null;
  aadhaar?: string | null;
  pan?: string | null;
  sourceId?: string | null;
  /** Introducing associate (staff with full customer scope only; RLS + trigger re-check). */
  associateId?: string | null;
};

export async function createCustomer(db: Db, v: CustomerInput) {
  const { data, error } = await db
    .from("customers")
    .insert({
      name: v.name,
      phone: v.phone ?? null,
      email: v.email ?? null,
      address: v.address ?? null,
      gst: v.gst ?? null,
      aadhaar: v.aadhaar ?? null,
      pan: v.pan ?? null,
      source_id: v.sourceId ?? null,
      ...(v.associateId ? { associate_id: v.associateId } : {}),
    })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id };
}

/** Allow-listed columns only (user_id / created_* cannot be set here). 0 rows = not found OR not permitted (RLS) — indistinguishable. */
export async function updateCustomer(db: Db, id: string, v: Partial<CustomerInput>) {
  const patch: Database["public"]["Tables"]["customers"]["Update"] = {};
  if (v.name !== undefined) patch.name = v.name;
  if (v.phone !== undefined) patch.phone = v.phone;
  if (v.email !== undefined) patch.email = v.email;
  if (v.address !== undefined) patch.address = v.address;
  if (v.gst !== undefined) patch.gst = v.gst;
  if (v.aadhaar !== undefined) patch.aadhaar = v.aadhaar;
  if (v.pan !== undefined) patch.pan = v.pan;
  if (v.sourceId !== undefined) patch.source_id = v.sourceId;
  const { data, error } = await db.from("customers").update(patch).eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length)
    throw new AppError(404, "NOT_FOUND", "Customer not found, or you cannot change it.");
  return { id };
}

export async function createNominee(
  db: Db,
  customerId: string,
  v: { name: string; relationship?: string | null; phone?: string | null },
) {
  const { data, error } = await db
    .from("nominees")
    .insert({
      customer_id: customerId,
      name: v.name,
      relationship: v.relationship ?? null,
      phone: v.phone ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23503") throw new AppError(404, "NOT_FOUND", "Customer not found.");
    throw error;
  }
  return { id: data.id };
}

/** The nominee must belong to the customer in the path (IDOR guard); RLS adds the permission check. */
export async function updateNominee(
  db: Db,
  customerId: string,
  nomineeId: string,
  v: { name?: string; relationship?: string | null; phone?: string | null },
) {
  const patch: Database["public"]["Tables"]["nominees"]["Update"] = {};
  if (v.name !== undefined) patch.name = v.name;
  if (v.relationship !== undefined) patch.relationship = v.relationship;
  if (v.phone !== undefined) patch.phone = v.phone;
  const { data, error } = await db
    .from("nominees")
    .update(patch)
    .eq("id", nomineeId)
    .eq("customer_id", customerId)
    .select("id");
  if (error) throw error;
  if (!data?.length)
    throw new AppError(404, "NOT_FOUND", "Nominee not found, or you cannot change it.");
  return { id: nomineeId };
}

/** Link / unlink the application user that IS this customer (Super Admin only; the database guard enforces it too). */
export async function setCustomerLogin(db: Db, customerId: string, userId: string | null) {
  const { data, error } = await db
    .from("customers")
    .update({ user_id: userId })
    .eq("id", customerId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new AppError(404, "NOT_FOUND", "Customer not found.");
  return { id: customerId, linked: userId !== null };
}
