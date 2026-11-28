import { protectedRoute } from "@/server/http/handler";

/** Real user activity ping. The proxy slides the inactivity cookie when this request passes through it. */
export const POST = protectedRoute({ allowPasswordChange: true }, async () => ({ ok: true }));
