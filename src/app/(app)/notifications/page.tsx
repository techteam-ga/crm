import type { Metadata } from "next";
import { NotificationsView } from "@/components/features/notifications/notifications-view";
import { PageHeader } from "@/components/ui";
import { NOTIFICATION_PANELS } from "@/lib/notifications";
import { notificationListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { listNotifications } from "@/server/services/notifications";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const session = await requirePageSession({ module: "notifications", panels: NOTIFICATION_PANELS });
  const parsed = notificationListQuerySchema.safeParse(
    queryParams(await searchParams, ["unread", "archived", "page"]),
  );
  const filters = parsed.success ? parsed.data : { unread: false, archived: false, page: 1 };
  const result = await listNotifications(session.db, filters);
  return (
    <div>
      <PageHeader title="Notifications" description="Events that concern you. Click one to open the related record." />
      <NotificationsView
        items={result.notifications}
        total={result.total}
        pageSize={result.pageSize}
        page={result.page}
        unreadOnly={filters.unread}
        archived={filters.archived}
        unreadCount={result.unreadCount}
      />
    </div>
  );
}
