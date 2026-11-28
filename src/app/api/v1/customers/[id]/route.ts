import { customerUpdateSchema } from "@/lib/schemas";
import { protectedRoute, uuidParam } from "@/server/http/handler";
import { getCustomer, updateCustomer } from "@/server/services/customers";

export const GET = protectedRoute(
  { permission: { module: "customers", action: "view" } },
  async ({ session, params }) => ({
    customer: await getCustomer(session.db, uuidParam(params, "id")),
  }),
);

export const PATCH = protectedRoute(
  { permission: { module: "customers", action: "edit" }, body: customerUpdateSchema },
  async ({ session, params, body }) => updateCustomer(session.db, uuidParam(params, "id"), body),
);
