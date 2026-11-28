import { nomineeSchema } from "@/lib/schemas";
import { json, protectedRoute, uuidParam } from "@/server/http/handler";
import { createNominee } from "@/server/services/customers";

/** Adding a nominee edits the customer record, so it needs the Edit permission. */
export const POST = protectedRoute(
  { permission: { module: "customers", action: "edit" }, body: nomineeSchema },
  async ({ session, params, body }) =>
    json(await createNominee(session.db, uuidParam(params, "id"), body), 201),
);
