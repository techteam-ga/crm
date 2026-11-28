import { emiScheduleSchema } from "@/lib/schemas";
import { json, protectedRoute } from "@/server/http/handler";
import { createSchedule } from "@/server/services/emi";

/** Create an EMI schedule from instalments the caller supplies explicitly (no generator: CD-6). 201 = created, 200 = identical replay. */
export const POST = protectedRoute(
  { permission: { module: "emi", action: "add" }, body: emiScheduleSchema },
  async ({ session, body }) => {
    const r = await createSchedule(session.db, body);
    return json(r, r.replayed ? 200 : 201);
  },
);
