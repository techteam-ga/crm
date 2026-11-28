import { z } from "zod";
import { KYC_MAX_BYTES } from "@/lib/customers";
import { AppError } from "@/server/http/errors";
import { json, protectedRoute, uuidParam } from "@/server/http/handler";
import { listDocuments } from "@/server/services/customers";
import { auditDocumentAccess, uploadDocument } from "@/server/services/customer-documents";
import { createSupabaseKycStorage } from "@/server/storage/kyc-storage";

export const GET = protectedRoute(
  { permission: { module: "customers", action: "view" } },
  async ({ session, params }) => ({
    documents: await listDocuments(session.db, uuidParam(params, "id")),
  }),
);

/**
 * Upload a KYC document (multipart: `file`, `documentTypeId`). "Upload KYC (Add)" => Add permission. The file is validated by
 * CONTENT, size and name on the server; the object key is generated here; the browser never sees a key or a permanent URL.
 */
export const POST = protectedRoute(
  { permission: { module: "customers", action: "add" } },
  async ({ session, params, req }) => {
    const customerId = uuidParam(params, "id");
    const length = Number(req.headers.get("content-length"));
    if (!Number.isFinite(length) || length <= 0)
      throw new AppError(411, "LENGTH_REQUIRED", "The upload size could not be determined.");
    if (length > KYC_MAX_BYTES + 512 * 1024)
      throw new AppError(413, "FILE_TOO_LARGE", "The file is larger than 5 MB.");

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new AppError(400, "BAD_REQUEST", "Malformed upload.");
    }
    const file = form.get("file");
    const typeId = z.uuid().safeParse(form.get("documentTypeId"));
    if (!(file instanceof File))
      throw new AppError(422, "VALIDATION", "Choose a file to upload.", {
        file: ["Choose a file to upload."],
      });
    if (!typeId.success)
      throw new AppError(422, "VALIDATION", "Select a document type.", {
        documentTypeId: ["Select a document type."],
      });

    const doc = await uploadDocument(
      { db: session.db, storage: createSupabaseKycStorage(), auditAccess: auditDocumentAccess },
      customerId,
      {
        documentTypeId: typeId.data,
        file: {
          name: file.name,
          declaredType: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        },
      },
    );
    return json({ document: doc }, 201);
  },
);
