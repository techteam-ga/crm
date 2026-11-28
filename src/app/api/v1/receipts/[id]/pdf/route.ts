import { protectedRoute, uuidParam } from "@/server/http/handler";
import {
  auditReceiptAccess,
  receiptPdfAccess,
  registerReceiptDocument,
} from "@/server/services/receipts";
import { createSupabaseReceiptStorage } from "@/server/storage/receipt-storage";

/** SRS §14 GET /receipts/{id}/pdf: authorises the caller for THIS receipt, then returns a SHORT-LIVED signed link (never a permanent URL). */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" } },
  async ({ session, params, meta }) =>
    receiptPdfAccess(
      {
        db: session.db,
        storage: createSupabaseReceiptStorage(),
        registerDocument: registerReceiptDocument,
        auditAccess: auditReceiptAccess,
      },
      uuidParam(params, "id"),
      session.authUserId,
      meta,
    ),
);
