import { protectedRoute } from "@/server/http/handler";
import { listFormOptions } from "@/server/services/customers";

/** Active customer sources and document types (the latter may be empty: values are client-pending). */
export const GET = protectedRoute(
  { permission: { module: "customers", action: "view" } },
  async ({ session }) => listFormOptions(session.db),
);
