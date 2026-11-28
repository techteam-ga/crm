import { z } from "zod";
import { exportFormatSchema } from "@/lib/schemas";
import { ledgerTable } from "@/server/exports/finance";
import { exportResponse } from "@/server/exports/respond";
import { protectedRoute, uuidParam } from "@/server/http/handler";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const query = exportFormatSchema.extend({ from: date.optional(), to: date.optional() });

/** Customer ledger export (xlsx / pdf): same permission (accounts.view), date range and RLS as GET /customers/{id}/ledger; audited. */
export const GET = protectedRoute(
  { permission: { module: "accounts", action: "view" }, query },
  async ({ session, params, query: q, meta }) => {
    const { format, ...range } = q;
    return exportResponse(
      await ledgerTable(session.db, uuidParam(params, "id"), range),
      format,
      session.authUserId,
      meta,
    );
  },
);
