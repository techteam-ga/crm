"use client";

import { Archive, ArchiveRestore, Bell, Check, CheckCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, buttonVariants, Card, EmptyState, Pagination } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import {
  isSafeLink,
  NOTIFICATION_KIND_LABEL,
  type NotificationView,
} from "@/lib/notifications";

/**
 * Notifications (BRD P35: Mark Read, Mark All Read). Clicking an item marks it read and opens the related record (an in-app path only).
 * `preview` = fixture screens: read state is kept in the page only and nothing is sent.
 */
export function NotificationsView({
  items,
  total,
  pageSize,
  page,
  unreadOnly,
  archived = false,
  unreadCount,
  basePath = "/notifications",
  preview = false,
}: {
  items: NotificationView[];
  total: number;
  pageSize: number;
  page: number;
  unreadOnly: boolean;
  archived?: boolean;
  unreadCount: number;
  basePath?: string;
  preview?: boolean;
}) {
  const router = useRouter();
  const [read, setRead] = useState<Set<string>>(new Set());
  const [unread, setUnread] = useState(unreadCount);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const isRead = (n: NotificationView) => n.readAt !== null || read.has(n.id);

  const link = (p: number, unreadFlag = unreadOnly, archivedFlag = archived) => {
    const q = new URLSearchParams();
    if (unreadFlag) q.set("unread", "true");
    if (archivedFlag) q.set("archived", "true");
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };

  async function markRead(n: NotificationView): Promise<boolean> {
    if (isRead(n)) return true;
    try {
      if (!preview) await api(`/notifications/${n.id}/read`, { method: "POST", body: {} });
      setRead((s) => new Set(s).add(n.id));
      setUnread((u) => Math.max(0, u - 1));
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not mark the notification read.");
      return false;
    }
  }

  async function archive(n: NotificationView, flag: boolean) {
    setError(null);
    try {
      if (!preview) await api(`/notifications/${n.id}/archive`, { method: "POST", body: { archive: flag } });
      setGone((g) => new Set(g).add(n.id));
      if (flag && !isRead(n)) setUnread((u) => Math.max(0, u - 1));
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not update the notification.");
    }
  }

  async function open(n: NotificationView) {
    setError(null);
    const ok = await markRead(n);
    if (ok && isSafeLink(n.link) && !preview) router.push(n.link);
  }

  async function markAll() {
    setBusy(true);
    setError(null);
    try {
      if (!preview) await api("/notifications/read-all", { method: "POST", body: {} });
      setRead(new Set(items.map((i) => i.id)));
      setUnread(0);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
        <div className="text-[14px]" data-testid="unread-count" aria-live="polite">
          <strong>{unread}</strong> unread
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          <Link
            href={link(1, false, false)}
            aria-current={!unreadOnly && !archived ? "page" : undefined}
            className={buttonVariants({ variant: !unreadOnly && !archived ? "primary" : "outline", size: "sm" })}
          >
            All
          </Link>
          <Link
            href={link(1, true, false)}
            aria-current={unreadOnly && !archived ? "page" : undefined}
            className={buttonVariants({ variant: unreadOnly && !archived ? "primary" : "outline", size: "sm" })}
          >
            Unread
          </Link>
          <Link
            href={link(1, false, true)}
            aria-current={archived ? "page" : undefined}
            className={buttonVariants({ variant: archived ? "primary" : "outline", size: "sm" })}
          >
            Archived
          </Link>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="self-start sm:ml-auto"
          onClick={markAll}
          loading={busy}
          disabled={unread === 0}
          data-testid="mark-all-read"
        >
          <CheckCheck className="h-4 w-4" aria-hidden /> Mark all read
        </Button>
      </div>
      {error && (
        <Alert tone="error" className="mb-3">
          {error}
        </Alert>
      )}
      <Card className="border-line overflow-hidden border p-0 shadow-[var(--shadow-pop)]">
        {items.length === 0 ? (
          <EmptyState
            title={archived ? "No archived notifications" : unreadOnly ? "No unread notifications" : "No notifications yet"}
            description="Payment, EMI, plot and payout events that concern you appear here."
          />
        ) : (
          <ul className="divide-line divide-y" data-testid="notification-list">
            {items.filter((n) => !gone.has(n.id)).map((n) => {
              const r = isRead(n);
              return (
                <li
                  key={n.id}
                  data-testid="notification"
                  data-read={r ? "true" : "false"}
                  className={`flex flex-col gap-3 px-4 py-4 transition-colors sm:flex-row sm:items-start sm:gap-4 sm:px-5 hover:bg-table-head/50 ${r ? "" : "bg-primary/5 border-l-primary border-l-4"}`}
                >
                  <Bell className={`mt-0.5 hidden h-4 w-4 shrink-0 sm:block ${r ? "text-muted" : "text-primary"}`} aria-hidden />
                  <button
                    type="button"
                    onClick={() => open(n)}
                    className="min-w-0 flex-1 text-left hover:underline focus-visible:underline"
                    data-testid="notification-open"
                  >
                    <div className={`text-[14px] ${r ? "" : "font-semibold"}`}>{n.title}</div>
                    {n.body && <div className="text-muted text-[13px] [overflow-wrap:anywhere]">{n.body}</div>}
                    <div className="text-muted mt-1 text-[12px]">{formatDate(n.createdAt)}</div>
                  </button>
                  <Badge tone="neutral" className="self-start">{NOTIFICATION_KIND_LABEL[n.kind] ?? n.kind}</Badge>
                  <div className="flex flex-wrap items-center gap-2 [&_button]:whitespace-nowrap sm:flex-col sm:items-end">
                    {!r && !archived && (
                      <Button variant="outline" size="sm" onClick={() => markRead(n)} data-testid="mark-read">
                        <Check className="h-4 w-4" aria-hidden /> Mark read
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => archive(n, !archived)}
                      data-testid={archived ? "unarchive" : "archive"}
                    >
                      {archived ? (
                        <ArchiveRestore className="h-4 w-4" aria-hidden />
                      ) : (
                        <Archive className="h-4 w-4" aria-hidden />
                      )}{" "}
                      {archived ? "Restore" : "Archive"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Pagination className="mt-4" total={total} page={page} pages={pages} pageSize={pageSize} noun="notification" href={link} />
    </>
  );
}
