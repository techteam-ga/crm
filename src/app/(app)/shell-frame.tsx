"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell, type ShellNavItem, type ShellUser } from "@/components/layout";

/** Client wrapper that marks the active menu item from the URL (the server decides WHICH items exist). */
export function ShellFrame({
  items,
  user,
  notifications,
  children,
}: {
  items: ShellNavItem[];
  user: ShellUser;
  notifications?: { unread: number; href: string } | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  // Longest matching href wins, so exactly one item is ever active (e.g. /payments vs /payments/online).
  const active = items
    .filter((i) => i.href && (pathname === i.href || pathname.startsWith(`${i.href}/`)))
    .sort((a, b) => (b.href?.length ?? 0) - (a.href?.length ?? 0))[0]?.key;
  return (
    <AppShell navItems={items} activeKey={active} user={user} notifications={notifications}>
      {children}
    </AppShell>
  );
}
