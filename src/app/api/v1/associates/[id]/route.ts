import { associateUpdateSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getAssociate, updateAssociate } from "@/server/services/associates";

/** View Associate. An associate the caller may not see is a 404 (indistinguishable from a missing one). */
export const GET = protectedRoute(
  { permission: { module: "associates", action: "view" } },
  async ({ session, params }) =>
    getAssociate(session.db, uuidParam(params, "id"), { withLogin: session.role.isSystem }),
);

/** Edit Associate: name, joining date and GST ONLY (rank, code, status and login link are refused by the schema and the database). */
export const PATCH = protectedRoute(
  { permission: { module: "associates", action: "edit" }, body: associateUpdateSchema },
  async ({ session, params, body }) => updateAssociate(session.db, uuidParam(params, "id"), body),
);
