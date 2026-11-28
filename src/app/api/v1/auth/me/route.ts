import { visibleNav } from "@/lib/nav";
import { protectedRoute } from "@/server/http/handler";

export const GET = protectedRoute({ allowPasswordChange: true }, async ({ session }) => ({
  userId: session.userId,
  fullName: session.fullName,
  role: session.role,
  mustChangePassword: session.mustChangePassword,
  sessionTimeoutMinutes: session.timeoutMinutes,
  access: session.access,
  menu: session.mustChangePassword
    ? []
    : visibleNav(session.access, session.role.panel).map((n) => ({
        key: n.key,
        label: n.label,
        href: n.href,
      })),
}));
