import { json, pathParam, protectedRoute } from "@/server/http/handler";
import { masterItemSchema, masterTypeKeySchema } from "@/lib/schemas";
import { createMasterItem, listMasterItems } from "@/server/services/masters";

export const GET = protectedRoute(
  { permission: { module: "masters", action: "view" } },
  async ({ session, params }) => ({
    items: await listMasterItems(session.db, pathParam(masterTypeKeySchema, params, "type")),
  }),
);

export const POST = protectedRoute(
  { permission: { module: "masters", action: "add" }, body: masterItemSchema },
  async ({ session, params, body }) =>
    json(
      await createMasterItem(session.db, pathParam(masterTypeKeySchema, params, "type"), body),
      201,
    ),
);
