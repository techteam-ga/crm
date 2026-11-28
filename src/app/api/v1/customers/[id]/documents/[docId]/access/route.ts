import { protectedRoute, uuidParam } from "@/server/http/handler";
import { auditDocumentAccess, documentAccess } from "@/server/services/customer-documents";
import { createSupabaseKycStorage } from "@/server/storage/kyc-storage";

/** Issues a SHORT-LIVED signed link to one document after authorising the caller for that exact customer + document. */
export const GET = protectedRoute(
  { permission: { module: "customers", action: "view" } },
  async ({ session, params, meta }) =>
    documentAccess(
      { db: session.db, storage: createSupabaseKycStorage(), auditAccess: auditDocumentAccess },
      uuidParam(params, "id"),
      uuidParam(params, "docId"),
      session.authUserId,
      meta,
    ),
);
