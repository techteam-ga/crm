import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NotificationView } from "@/lib/notifications";
import type { Database } from "@/types/database.types";

type Db = SupabaseClient<Database>;
export const NOTIFICATION_PAGE_SIZE = 20;

const COLS = "id, kind, title, body, link, entity_type, read_at, archived_at, created_at";
type Row = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  entity_type: string | null;
  read_at: string | null;
  archived_at: string | null;
  created_at: string;
};
export const toNotificationDto = (r: Row): NotificationView => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  body: r.body,
  link: r.link,
  entityType: r.entity_type,
  readAt: r.read_at,
  archivedAt: r.archived_at,
  createdAt: r.created_at,
});

/** The caller's OWN notifications (RLS keeps every other user's rows out), newest first. */
export async function listNotifications(db: Db, f: { unread?: boolean; archived?: boolean; page: number; pageSize?: number }) {
  const size = f.pageSize ?? NOTIFICATION_PAGE_SIZE;
  let q = db.from("notifications").select(COLS, { count: "exact" });
  q = f.archived ? q.not("archived_at", "is", null) : q.is("archived_at", null);
  if (f.unread) q = q.is("read_at", null);
  const start = (f.page - 1) * size;
  const { data, count, error } = await q
    .order("created_at", { ascending: false })
    .order("id")
    .range(start, start + size - 1);
  if (error) throw error;
  return {
    notifications: ((data ?? []) as unknown as Row[]).map(toNotificationDto),
    total: count ?? 0,
    unreadCount: await unreadCount(db),
    page: f.page,
    pageSize: size,
  };
}

export async function unreadCount(db: Db): Promise<number> {
  const { count, error } = await db.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null).is("archived_at", null);
  if (error) throw error;
  return count ?? 0;
}

export async function markNotificationRead(db: Db, id: string) {
  const { error } = await db.rpc("rpc_mark_notification_read", { p_id: id });
  if (error) throw error;
  return { id };
}

export async function markAllNotificationsRead(db: Db) {
  const { data, error } = await db.rpc("rpc_mark_all_notifications_read");
  if (error) throw error;
  return data as { marked: number };
}

export async function archiveNotification(db: Db, id: string, archive: boolean) {
  const { error } = await db.rpc("rpc_archive_notification", { p_id: id, p_archive: archive });
  if (error) throw error;
  return { id, archived: archive };
}
