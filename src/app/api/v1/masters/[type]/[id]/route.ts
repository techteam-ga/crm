import { masterItemUpdateSchema, masterTypeKeySchema } from "@/lib/schemas";
import { pathParam, protectedRoute, uuidParam } from "@/server/http/handler";
import { updateMasterItem } from "@/server/services/masters";

/** Edit / activate / deactivate. There is deliberately no DELETE: master data is deactivated, never removed. */
export const PATCH = protectedRoute(
  { permission: { module: "masters", action: "edit" }, body: masterItemUpdateSchema },
  async ({ session, params, body }) =>
    updateMasterItem(
      session.db,
      pathParam(masterTypeKeySchema, params, "type"),
      uuidParam(params, "id"),
      body,
    ),
);
