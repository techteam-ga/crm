import { investmentCreateSchema, investorQuerySchema } from "@/lib/schemas";
import { json, protectedRoute } from "@/server/http/handler";
import { createInvestment, listInvestments } from "@/server/services/career";

/** Investor List (P27): all investments for staff with full scope; the investor's own for an Investor login. */
export const GET = protectedRoute(
  { permission: { module: "investors", action: "view" }, query: investorQuerySchema },
  async ({ session, query }) => listInvestments(session.db, query),
);

/** Investor Form (P26): records the investor and a PENDING investment; optional Sponsor Code. 201 = created, 200 = idempotent replay. */
export const POST = protectedRoute(
  { permission: { module: "investors", action: "add" }, body: investmentCreateSchema },
  async ({ session, body }) => {
    const r = await createInvestment(session.db, {
      ...body,
      mobile: body.mobile ?? null,
      email: body.email ?? null,
      sponsorCode: body.sponsorCode ?? null,
    });
    return json(r, r.replayed ? 200 : 201);
  },
);
