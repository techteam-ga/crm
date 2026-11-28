import { AppError } from "@/server/http/errors";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { myCustomer } from "@/server/services/portal";
import {
  auditReceiptAccess,
  getReceipt,
  receiptPdfAccess,
  registerReceiptDocument,
} from "@/server/services/receipts";
import { createSupabaseReceiptStorage } from "@/server/storage/receipt-storage";

/**
 * GET /me/receipts/{id}/pdf (FR-CPT-004): a SHORT-LIVED signed link for one of the caller's OWN receipts. Another customer's receipt id is 404 (same
 * answer as a receipt that does not exist), checked twice: the receipt must belong to the derived customer AND be readable under the caller's RLS.
 */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" } },
  async ({ session, params, meta }) => {
    const id = uuidParam(params, "id");
    const me = await myCustomer(session.db, session.authUserId);
    const receipt = await getReceipt(session.db, id);
    if (receipt.customerId !== me.id) throw new AppError(404, "NOT_FOUND", "Receipt not found.");
    return receiptPdfAccess(
      {
        db: session.db,
        storage: createSupabaseReceiptStorage(),
        registerDocument: registerReceiptDocument,
        auditAccess: auditReceiptAccess,
      },
      id,
      session.authUserId,
      meta,
    );
  },
);
