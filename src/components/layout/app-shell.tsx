"use client";

import {
  Bell,
  ChevronDown,
  ShieldCheck,
  ChevronsLeft,
  KeyRound,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Brand } from "./brand";
import { NotificationBell } from "./notification-bell";

export type ShellNavItem = {
  key: string;
  label: string;
  /** A rendered element, e.g. <Home className="h-5 w-5" /> (server→client safe). */
  icon: ReactNode;
  href?: string;
  /** Optional section caption; consecutive items with the same group share one caption. */
  group?: string;
};

export type ShellUser = { name: string; roleName: string; userId?: string };

/** auto = icon rail on tablet, full sidebar from lg; open / rail = the user's explicit choice. */
type SidebarMode = "auto" | "open" | "rail";

/**
 * Responsive shell (SRS §8, Tables 11 & 26). Presentational: the caller supplies permission-filtered nav items and
 * the signed-in user. The bell shows unread notifications.
 */
export function AppShell({
  navItems,
  activeKey,
  user,
  notifications,
  children,
}: {
  navItems: ShellNavItem[];
  activeKey?: string;
  user?: ShellUser;
  /** When given, the bell links to the notifications page and shows the unread count; otherwise it stays the disabled placeholder. */
  notifications?: { unread: number; href: string } | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mode, setMode] = useState<SidebarMode>("auto");
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [pending, setPending] = useState<{ key: string; from?: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeDrawerRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);

  // Mobile drawer: move focus in, close on Escape, and hand focus back to the toggle (modal dialog behaviour).
  useEffect(() => {
    if (!drawerOpen) return;
    closeDrawerRef.current?.focus();
    const toggle = mobileToggleRef.current;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setDrawerOpen(false);
    document.addEventListener("keydown", esc);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // no background scroll behind the drawer
    return () => {
      document.removeEventListener("keydown", esc);
      document.body.style.overflow = prevOverflow;
      toggle?.focus();
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: MouseEvent) =>
      !menuRef.current?.contains(e.target as Node) && setMenuOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [menuOpen]);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }).catch(
      () => null,
    );
    router.replace("/login");
    router.refresh();
  }

  function toggleSidebar() {
    if (!window.matchMedia("(min-width: 768px)").matches) return setDrawerOpen(true);
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    const railNow = mode === "rail" || (mode === "auto" && !wide);
    setMode(railNow ? "open" : "rail");
  }

  // Visibility is pure CSS keyed off the sidebar's data-mode, so the tablet default (rail) needs no JS and does not
  // flash. The mobile drawer is always data-mode="open".
  // (literal class strings so Tailwind can see them)
  const showInline =
    "hidden group-data-[mode=open]/side:inline lg:group-data-[mode=auto]/side:inline";
  const showBlock = "hidden group-data-[mode=open]/side:block lg:group-data-[mode=auto]/side:block";
  const hideWhenWide =
    "block group-data-[mode=open]/side:hidden lg:group-data-[mode=auto]/side:hidden";

  // Optimistic highlight: the clicked item lights up at once and every other item goes inactive; it is ignored as soon
  // as the real route (activeKey) changes, so it can never get stuck.
  const shownKey = pending && pending.from === activeKey ? pending.key : activeKey;

  const nav = (onNavigate?: () => void, animate = false) => {
    let lastGroup: string | undefined;
    return (
      <nav
        aria-label="Main"
        className="sidebar-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 pt-1 pb-3"
      >
        <ul className="space-y-1.5">
          {navItems.map(({ key, label, icon, href, group }, i) => {
            const active = key === shownKey;
            const caption = group && group !== lastGroup ? group : null;
            lastGroup = group ?? lastGroup;
            return (
              <li
                key={key}
                className={animate ? "animate-nav-in motion-reduce:animate-none" : undefined}
                style={animate ? { animationDelay: `${Math.min(i, 14) * 25}ms` } : undefined}
              >
                {caption && (
                  // Colour lives on the wrapper (not merged with text-eyebrow) so no utility can strip it.
                  <div
                    className={cn("px-3 pb-1 text-white/70", i === 0 ? "pt-2" : "pt-4", showBlock)}
                  >
                    <span className="text-eyebrow text-[10.5px]">{caption}</span>
                  </div>
                )}
                <Link
                  href={href ?? "#"}
                  // Prefetching every link on screen fires a request per menu item; fetch only on navigation.
                  prefetch={false}
                  onClick={(e) => {
                    if (!href || active) {
                      // Already here (or no target): do not re-request the page.
                      if (active) e.preventDefault();
                      onNavigate?.();
                      return;
                    }
                    setPending({ key, from: activeKey });
                    onNavigate?.();
                  }}
                  title={label}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group/item focus-visible:outline-accent relative flex items-center justify-center gap-3 rounded-xl border px-0 py-2.5 text-[14px] transition-all duration-200 ease-out group-data-[mode=open]/side:justify-start group-data-[mode=open]/side:px-3 lg:group-data-[mode=auto]/side:justify-start lg:group-data-[mode=auto]/side:px-3",
                    active
                      ? "bg-accent-soft border-accent/60 font-semibold text-[color:var(--color-sidebar)] shadow-[0_6px_16px_-4px_rgb(0_0_0/0.45),0_2px_4px_rgb(0_0_0/0.25)]"
                      : "hover:bg-sidebar-hover border-transparent bg-transparent font-medium text-white shadow-none hover:translate-x-0.5 active:scale-[0.97]",
                  )}
                >
                  {active && (
                    <span
                      aria-hidden
                      className="bg-accent animate-fade absolute top-1/2 left-0 h-5 w-1 -translate-y-1/2 rounded-r-full"
                    />
                  )}
                  <span
                    className={cn(
                      "shrink-0 transition-transform duration-200 [&>svg]:h-[18px] [&>svg]:w-[18px]",
                      !active && "group-hover/item:scale-110",
                    )}
                  >
                    {icon}
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1 text-left leading-snug text-inherit [overflow-wrap:anywhere]",
                      showBlock,
                    )}
                  >
                    {label}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  };

  const footer = (onNavigate?: () => void) => (
    <div className="bg-sidebar shrink-0 border-t border-white/10 px-3 py-3">
      <button
        type="button"
        onClick={() => {
          onNavigate?.();
          void signOut();
        }}
        disabled={signingOut}
        title="Logout"
        aria-label="Logout"
        className="focus-visible:outline-accent flex w-full items-center justify-center gap-3 rounded-xl border border-white/20 bg-white/5 px-0 py-2.5 text-[14px] font-medium text-white transition-all duration-200 group-data-[mode=open]/side:justify-start group-data-[mode=open]/side:px-3 hover:border-red-300/50 hover:bg-red-500/25 active:scale-[0.97] disabled:opacity-60 lg:group-data-[mode=auto]/side:justify-start lg:group-data-[mode=auto]/side:px-3"
      >
        <LogOut className={cn("h-[18px] w-[18px] shrink-0", signingOut && "animate-pulse")} />
        <span className={showInline}>{signingOut ? "Signing out…" : "Logout"}</span>
      </button>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      <a
        href="#main-content"
        className="bg-card text-ink focus:ring-primary sr-only z-50 rounded-lg px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:ring-2"
      >
        Skip to main content
      </a>
      <aside
        data-mode={mode}
        className={cn(
          "group/side bg-sidebar sticky top-0 hidden h-screen shrink-0 flex-col transition-[width] duration-200 md:flex",
          mode === "open" ? "w-56" : mode === "rail" ? "w-[68px]" : "w-[68px] lg:w-56",
        )}
      >
        <div className="flex h-[72px] shrink-0 items-center justify-center border-b border-white/10 px-0 group-data-[mode=open]/side:px-3 lg:group-data-[mode=auto]/side:px-3">
          <div className={cn("w-full", showBlock)}>
            <SidebarLogo />
          </div>
          <div className={hideWhenWide}>
            <SidebarLogo compact />
          </div>
        </div>
        <div className="shrink-0 px-3 pt-3">
          <button
            ref={toggleRef}
            type="button"
            aria-label="Collapse or expand sidebar"
            title="Collapse / expand sidebar"
            className="focus-visible:outline-accent group/item flex w-full items-center justify-center gap-3 rounded-xl border border-white/20 bg-white/[0.07] px-0 py-2.5 text-[13px] font-medium text-white shadow-[0_4px_12px_-2px_rgb(0_0_0/0.4)] transition-all duration-200 group-data-[mode=open]/side:justify-start group-data-[mode=open]/side:px-3 hover:-translate-y-px hover:border-white/35 hover:bg-white/15 hover:shadow-[0_8px_18px_-4px_rgb(0_0_0/0.5)] active:scale-[0.97] lg:group-data-[mode=auto]/side:justify-start lg:group-data-[mode=auto]/side:px-3"
            onClick={toggleSidebar}
          >
            <ChevronsLeft className="h-[18px] w-[18px] shrink-0 rotate-180 transition-transform duration-300 group-data-[mode=open]/side:rotate-0 lg:group-data-[mode=auto]/side:rotate-0" />
            <span className={cn("truncate", showBlock)}>Collapse menu</span>
          </button>
        </div>
        {nav()}
        {footer()}
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            aria-label="Close menu"
            className="animate-fade bg-sidebar/60 absolute inset-0 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Main menu"
            data-mode="open"
            className="group/side bg-sidebar animate-slide-in relative flex h-full w-[82vw] max-w-72 flex-col shadow-[var(--shadow-pop)] motion-reduce:animate-none"
          >
            <div className="flex h-[72px] shrink-0 items-center justify-between gap-3 border-b border-white/10 px-3">
              <div className="min-w-0 flex-1">
                <SidebarLogo />
              </div>
              <button
                ref={closeDrawerRef}
                aria-label="Close menu"
                className="focus-visible:outline-accent rounded-lg p-1.5 text-white hover:bg-white/10"
                onClick={() => setDrawerOpen(false)}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav(() => setDrawerOpen(false), true)}
            {footer(() => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-line bg-card sticky top-0 z-30 flex h-16 items-center gap-3 border-b px-4 md:px-6">
          <button
            ref={mobileToggleRef}
            aria-label="Open menu"
            aria-expanded={drawerOpen}
            className="text-ink hover:bg-table-head rounded-lg p-2 transition-transform active:scale-90 md:hidden"
            onClick={() => setDrawerOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="ml-auto flex items-center gap-2">
            {notifications ? (
              <NotificationBell unread={notifications.unread} href={notifications.href} />
            ) : (
              <button
                disabled
                aria-label="Notifications (not available yet)"
                className="text-muted cursor-not-allowed rounded-lg p-2 opacity-60"
              >
                <Bell className="h-5 w-5" aria-hidden />
              </button>
            )}
            {user && (
              <div className="border-line border-l pl-3 sm:relative" ref={menuRef}>
                <button
                  type="button"
                  aria-expanded={menuOpen}
                  aria-haspopup="dialog"
                  aria-label="Account"
                  data-testid="profile-menu"
                  onClick={() => setMenuOpen((o) => !o)}
                  className="hover:bg-table-head flex min-h-10 items-center gap-2 rounded-lg p-1 pr-1.5 transition-transform active:scale-95 sm:pr-2"
                >
                  <span className="bg-primary ring-primary/20 flex h-9 w-9 items-center justify-center rounded-full text-[14px] font-semibold text-white ring-2">
                    {user.name.trim().charAt(0).toUpperCase() || "?"}
                  </span>
                  <span className="hidden text-left leading-tight md:block">
                    <span className="block max-w-[10rem] truncate text-[13px] font-semibold">
                      {user.name}
                    </span>
                    <span className="text-muted block max-w-[10rem] truncate text-[12px]">
                      {user.roleName}
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      "text-muted h-4 w-4 transition-transform",
                      menuOpen && "rotate-180",
                    )}
                    aria-hidden
                  />
                </button>
                {menuOpen && (
                  <div
                    role="dialog"
                    aria-label="My Profile"
                    className="animate-pop border-line bg-card rounded-card fixed inset-x-3 top-[4.25rem] z-50 flex max-h-[calc(100dvh-5.25rem)] flex-col overflow-hidden border shadow-[var(--shadow-pop)] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[19rem]"
                  >
                    <div className="bg-table-head/60 border-line flex flex-col items-center border-b px-4 py-5 text-center">
                      <Brand tone="emerald" />
                      <span className="bg-primary ring-primary/20 mt-4 flex h-16 w-16 items-center justify-center rounded-full text-[26px] font-semibold text-white shadow-lg ring-4">
                        {user.name.trim().charAt(0).toUpperCase() || "?"}
                      </span>
                      <div className="mt-3 max-w-full truncate text-[16px] font-semibold">
                        {user.name}
                      </div>
                      <span className="bg-primary-soft text-primary mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span className="truncate">{user.roleName}</span>
                      </span>
                      {user.userId && (
                        <div className="text-muted mt-2 max-w-full truncate text-[13px]">
                          User ID: {user.userId}
                        </div>
                      )}
                    </div>
                    <div className="p-2">
                      <Link
                        href="/change-password"
                        onClick={() => setMenuOpen(false)}
                        className="hover:bg-table-head flex min-h-11 items-center gap-3 rounded-lg px-3 text-[14px] whitespace-nowrap"
                      >
                        <KeyRound className="text-muted h-[18px] w-[18px] shrink-0" aria-hidden />{" "}
                        Change Password
                      </Link>
                      <button
                        type="button"
                        onClick={signOut}
                        disabled={signingOut}
                        className="text-alert-ink hover:bg-alert/10 flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[14px] font-medium whitespace-nowrap disabled:opacity-60"
                      >
                        <LogOut className="h-[18px] w-[18px] shrink-0" aria-hidden />
                        {signingOut ? "Signing out..." : "Logout"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none md:p-6">
          <div className="mx-auto w-full max-w-[1400px]">{children}</div>
        </main>
      </div>
    </div>
  );
}

/**
 * Signature Group logo on a white plate so the dark artwork stays readable on the emerald sidebar.
 * Rendered for every signed-in user: it is branding, not permission-gated content.
 * `compact` crops to the "S" mark for the narrow icon rail.
 */
function SidebarLogo({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <div className="relative h-10 w-10 overflow-hidden rounded-xl bg-white shadow-[0_4px_12px_-2px_rgb(0_0_0/0.5)] ring-1 ring-white/40">
        <Image
          src="/images/signature-group-logo.jpg"
          alt="Signature Group"
          width={1205}
          height={370}
          priority
          className="absolute top-1/2 left-[3px] h-16 w-auto max-w-none -translate-y-1/2 mix-blend-multiply"
        />
      </div>
    );
  }
  return (
    <div className="flex h-12 w-full items-center justify-center overflow-hidden rounded-xl bg-white px-3 shadow-[0_6px_16px_-4px_rgb(0_0_0/0.55)] ring-1 ring-white/40 transition-transform duration-200 hover:-translate-y-px">
      <Image
        src="/images/signature-group-logo.jpg"
        alt="Signature Group"
        width={1205}
        height={370}
        priority
        className="h-9 w-auto max-w-full object-contain mix-blend-multiply"
      />
    </div>
  );
}
