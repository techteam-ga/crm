import { customerListQuerySchema, customerSchema } from "@/lib/schemas";
import { json, protectedRoute } from "@/server/http/handler";
import { createCustomer, listCustomers } from "@/server/services/customers";

export const GET = protectedRoute(
  { permission: { module: "customers", action: "view" }, query: customerListQuerySchema },
  async ({ session, query }) => listCustomers(session.db, query),
);

export const POST = protectedRoute(
  { permission: { module: "customers", action: "add" }, body: customerSchema },
  async ({ session, body }) => json(await createCustomer(session.db, body), 201),
);
