import { RECORD_REFUND_ACTION } from "@/lib/cancellations";
import { hasAction } from "@/lib/permissions";
import { refundPaymentSchema } from "@/lib/schemas";
import { AppError } from "@/server/http/errors";
import { json, protectedRoute, uuidParam } from "@/server/http/handler";
import { recordRefundPayment } from "@/server/services/cancellations";

/**
 * Record ONE refund part of a COMPLETED cancellation case (3D-D; client decisions Q2 / Q3). Allowed for the Super Admin and for a role holding the
 * explicit action cancellation.record_refund (Accounts by default). The database re-checks everything (authority, state, cap) and writes the part,
 * its ledger Debit and the audit event in ONE transaction. There is no PATCH / DELETE: refund parts are append-only. No gateway refund.
 */
export const POST = protectedRoute(
  { permission: { module: "accounts", action: "view" }, body: refundPaymentSchema },
  async ({ session, params, body }) => {
    if (!hasAction(session.access, RECORD_REFUND_ACTION))
      throw new AppError(403, "FORBIDDEN", "You do not have permission to do that.");
    const r = await recordRefundPayment(session.db, uuidParam(params, "id"), body);
    return json(r, r.replayed ? 200 : 201);
  },
);
