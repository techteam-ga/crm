import { nomineeUpdateSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { updateNominee } from "@/server/services/customers";

export const PATCH = protectedRoute(
  { permission: { module: "customers", action: "edit" }, body: nomineeUpdateSchema },
  async ({ session, params, body }) =>
    updateNominee(session.db, uuidParam(params, "id"), uuidParam(params, "nid"), body),
);
