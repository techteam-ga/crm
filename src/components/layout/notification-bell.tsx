"use client";

import { Archive, Bell, BellOff, Check, CheckCheck, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import { isSafeLink, NOTIFICATION_KIND_LABEL, type NotificationView } from "@/lib/notifications";

type ListResult = { notifications: NotificationView[]; total: number; unreadCount: number };

/** Top-bar bell: opens a bordered, shadowed panel with the latest notifications (Mark read, Archive, Mark all read). */
export function NotificationBell({
  unread: initialUnread,
  href,
}: {
  unread: number;
  href: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationView[]>([]);
  const [unread, setUnread] = useState(initialUnread);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await api<ListResult>("/notifications?page=1");
      setItems(r.notifications.slice(0, 8));
      setUnread(r.unreadCount);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      // load() already refreshes the panel AND the badge count (unreadCount); a full server re-render is only needed when the
      // notifications page itself is on screen (its list would otherwise be stale)
      await load();
      if (pathname === href || pathname.startsWith(`${href}/`)) router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    }
  }
  const markRead = (n: NotificationView) =>
    act(() => api(`/notifications/${n.id}/read`, { method: "POST", body: {} }));
  const archive = (n: NotificationView) =>
    act(() => api(`/notifications/${n.id}/archive`, { method: "POST", body: { archive: true } }));
  const markAll = () => act(() => api("/notifications/read-all", { method: "POST", body: {} }));
  async function openItem(n: NotificationView) {
    if (n.readAt === null)
      await api(`/notifications/${n.id}/read`, { method: "POST", body: {} }).catch(() => null);
    setOpen(false);
    if (isSafeLink(n.link)) router.push(n.link);
    else router.refresh();
  }

  const close = () => setOpen(false);
  const actionBtn =
    "border-line hover:bg-line flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] whitespace-nowrap shadow-sm transition-colors";

  return (
    <div className="sm:relative" ref={box}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        data-testid="notification-bell"
        onClick={() => {
          if (!open) void load();
          setOpen((o) => !o);
        }}
        className="text-ink hover:bg-line relative rounded-lg p-2 transition-transform active:scale-90"
      >
        <Bell className="h-5 w-5" aria-hidden />
        {unread > 0 && (
          <span
            data-testid="notification-badge"
            className="bg-alert absolute -top-0.5 -right-0.5 min-w-[18px] rounded-full px-1 text-center text-[11px] leading-[18px] font-semibold text-white"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          data-testid="notification-panel"
          className="animate-pop border-line bg-card rounded-card fixed inset-x-3 top-[4.25rem] z-50 flex max-h-[calc(100dvh-5.25rem)] flex-col overflow-hidden border shadow-[var(--shadow-pop)] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[26rem]"
        >
          <div className="border-line bg-table-head/60 flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold">Notifications</h2>
              <p className="text-muted text-[12px]">{unread} unread</p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={markAll}
                disabled={unread === 0}
                className="text-primary hover:bg-line flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium whitespace-nowrap disabled:opacity-40"
              >
                <CheckCheck className="h-4 w-4 shrink-0" aria-hidden /> Mark all read
              </button>
              <button
                type="button"
                aria-label="Close"
                onClick={close}
                className="text-muted hover:bg-line flex h-9 w-9 items-center justify-center rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {error && (
              <p className="bg-alert/10 text-alert border-line border-b px-4 py-2.5 text-[13px]">
                {error}
              </p>
            )}
            {loading && items.length === 0 && (
              <p className="text-muted px-4 py-12 text-center text-[14px]">Loading…</p>
            )}
            {items.length === 0 && !loading && (
              <div className="text-muted flex flex-col items-center gap-2 px-4 py-14 text-center text-[14px]">
                <BellOff className="h-8 w-8 opacity-50" aria-hidden />
                You are all caught up.
              </div>
            )}
            <ul className="divide-line divide-y">
              {items.map((n) => {
                const isUnread = n.readAt === null;
                return (
                  <li key={n.id} className={`px-4 py-4 ${isUnread ? "bg-primary/5" : ""}`}>
                    <button
                      type="button"
                      onClick={() => openItem(n)}
                      className="block w-full text-left"
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${isUnread ? "bg-primary" : "bg-line"}`}
                          aria-hidden
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-[14px] leading-snug ${isUnread ? "font-semibold" : ""}`}
                          >
                            {n.title}
                          </div>
                          {n.body && (
                            <div className="text-muted mt-1 text-[13px] leading-snug [overflow-wrap:anywhere]">
                              {n.body}
                            </div>
                          )}
                          <div className="text-muted mt-2 text-[12px]">
                            {NOTIFICATION_KIND_LABEL[n.kind] ?? n.kind} · {formatDate(n.createdAt)}
                          </div>
                        </div>
                      </div>
                    </button>
                    <div className="mt-3 flex flex-wrap gap-2 pl-[1.375rem]">
                      {isUnread && (
                        <button type="button" onClick={() => markRead(n)} className={actionBtn}>
                          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden /> Mark read
                        </button>
                      )}
                      <button type="button" onClick={() => archive(n)} className={actionBtn}>
                        <Archive className="h-3.5 w-3.5 shrink-0" aria-hidden /> Archive
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="border-line bg-table-head/40 shrink-0 border-t px-4 py-3 text-center">
            <Link
              href={href}
              onClick={close}
              className="text-primary text-[13px] font-semibold hover:underline"
            >
              View all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
