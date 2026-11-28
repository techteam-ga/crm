import { z } from "zod";
import { protectedRoute } from "@/server/http/handler";
import { availablePlots } from "@/server/services/bookings";

/** Available plots of one project, for the booking section of Add Associate (same list as New Booking step 1). */
export const GET = protectedRoute(
  {
    permission: { module: "bookings", action: "add" },
    query: z.object({ project: z.uuid("Select a project.") }),
  },
  async ({ session, query }) => ({ plots: await availablePlots(session.db, query.project) }),
);
