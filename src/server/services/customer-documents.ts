import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SIGNED_URL_TTL_SECONDS, type DocumentView } from "@/lib/customers";
import type { ClientMeta } from "@/server/auth/request-meta";
import { createSupabaseAdminClient } from "@/server/db/admin-client";
import { AppError } from "@/server/http/errors";
import { buildStorageKey, validateUpload, type UploadInput } from "@/server/storage/kyc-files";
import type { KycStorage } from "@/server/storage/kyc-storage";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export type DocumentDeps = {
  /** User-scoped client: RLS (customers visibility + Add permission) is the authority for every read and insert. */
  db: Db;
  storage: KycStorage;
  /** Records that a signed link was issued (never the link itself). Must succeed BEFORE a link is issued. */
  auditAccess: (
    actor: string,
    customerId: string,
    documentId: string,
    meta: ClientMeta,
  ) => Promise<void>;
};

const NO_TYPES =
  "No document types have been configured yet. An administrator must add them under Masters first.";

/**
 * Upload KYC metadata + file. Supabase Storage and PostgreSQL cannot share a transaction, so the order is chosen to leave
 * the least harm on failure:
 *   1. authorise + validate everything (customer visible under RLS, document type configured/active, file content/size/name);
 *   2. upload the object under a server-generated key;
 *   3. insert the metadata row under the caller's JWT (RLS + guard triggers);
 *   4. if step 3 fails, DELETE the just-uploaded object (compensation). If that delete also fails, an ORPHAN is logged.
 * Failure modes: (a) step 2 fails -> nothing exists; (b) step 3 fails -> object removed; (c) compensation fails or the process
 * dies between 2 and 3 -> an orphan object with no row (unreachable: no row = no access; reconcile by listing objects without rows);
 * (d) a row whose object was removed out-of-band -> access answers 404 "file unavailable". Replacement/removal of documents is not
 * supported (the SRS does not define it), so there is no mid-replacement state.
 */
export async function uploadDocument(
  deps: DocumentDeps,
  customerId: string,
  input: { documentTypeId: string; file: UploadInput },
): Promise<DocumentView> {
  const { data: customer, error: ce } = await deps.db
    .from("customers")
    .select("id")
    .eq("id", customerId)
    .maybeSingle();
  if (ce) throw ce;
  if (!customer) throw new AppError(404, "NOT_FOUND", "Customer not found.");

  const { data: types, error: te } = await deps.db
    .from("master_items")
    .select("id, label")
    .eq("master_type", "document_type")
    .eq("is_active", true);
  if (te) throw te;
  if (!types?.length) throw new AppError(409, "DOCUMENT_TYPES_NOT_CONFIGURED", NO_TYPES);
  const type = types.find((t) => t.id === input.documentTypeId);
  if (!type)
    throw new AppError(422, "INVALID_DOCUMENT_TYPE", "Select a valid document type.", {
      documentTypeId: ["Select a valid document type."],
    });

  const check = validateUpload(input.file);
  if (!check.ok)
    throw new AppError(check.code === "FILE_TOO_LARGE" ? 413 : 422, check.code, check.message, {
      file: [check.message],
    });

  const key = buildStorageKey(customerId, check.ext);
  await deps.storage.upload(key, input.file.bytes, check.mime);

  const { data: row, error } = await deps.db
    .from("customer_documents")
    .insert({
      customer_id: customerId,
      document_type_id: type.id,
      storage_path: key,
      original_filename: check.safeName,
      content_type: check.mime,
      size_bytes: check.size,
      sha256: check.sha256,
    })
    .select("id, created_at")
    .single();
  if (error) {
    try {
      await deps.storage.remove([key]);
    } catch {
      console.error(
        `ORPHAN_STORAGE_OBJECT: could not remove ${key} after a failed metadata insert`,
      );
    }
    throw error;
  }
  return {
    id: row.id,
    documentTypeId: type.id,
    documentTypeLabel: type.label,
    filename: check.safeName,
    contentType: check.mime,
    sizeBytes: check.size,
    uploadedAt: row.created_at,
  };
}

/**
 * Short-lived authorised access to ONE document. The document must belong to the customer in the path AND be visible to the
 * caller under RLS (IDOR guard): access to Customer A never implies access to Customer B's objects. The access is audited first;
 * the signed URL is returned to the caller only and is never stored or logged.
 */
export async function documentAccess(
  deps: DocumentDeps,
  customerId: string,
  documentId: string,
  actor: string,
  meta: ClientMeta,
): Promise<{ url: string; expiresInSeconds: number; filename: string }> {
  const { data, error } = await deps.db
    .from("customer_documents")
    .select("id, storage_path, original_filename")
    .eq("id", documentId)
    .eq("customer_id", customerId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError(404, "NOT_FOUND", "Document not found.");
  await deps.auditAccess(actor, customerId, documentId, meta);
  const url = await deps.storage.signedUrl(data.storage_path, SIGNED_URL_TTL_SECONDS);
  if (!url)
    throw new AppError(
      404,
      "FILE_UNAVAILABLE",
      "The file is not available. Please contact an administrator.",
    );
  return { url, expiresInSeconds: SIGNED_URL_TTL_SECONDS, filename: data.original_filename };
}

/** Production audit adapter (service role, server only). */
export async function auditDocumentAccess(
  actor: string,
  customerId: string,
  documentId: string,
  meta: ClientMeta,
) {
  const { error } = await createSupabaseAdminClient().rpc("rpc_audit_document_access", {
    p_actor: actor,
    p_customer_id: customerId,
    p_document_id: documentId,
    p_ip: (meta.ip ?? null) as unknown as string,
    p_ua: (meta.userAgent ?? null) as unknown as string,
  });
  if (error) throw new Error(`audit write failed: ${error.message}`);
}
