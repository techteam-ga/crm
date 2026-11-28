import Link from "next/link";
import { cn } from "@/lib/cn";

export type LinkTab = { href: string; label: string; active: boolean; count?: number };

/** Navigation tabs (links, not widgets): current page is marked with aria-current. Scrolls horizontally on narrow screens. */
export function LinkTabs({ tabs, label }: { tabs: LinkTab[]; label: string }) {
  return (
    <nav
      aria-label={label}
      className="border-line relative mb-4 flex gap-1 overflow-x-auto border-b"
    >
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "-mb-px shrink-0 border-b-2 px-3.5 py-2 text-[14px] font-medium whitespace-nowrap transition-colors",
            t.active
              ? "border-primary text-primary font-semibold"
              : "text-muted hover:text-ink hover:border-line border-transparent",
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span
              className={cn(
                "ml-2 rounded-full px-1.5 py-0.5 text-[11px] font-semibold",
                t.active ? "bg-primary/10 text-primary" : "bg-table-head text-muted-ink",
              )}
            >
              {t.count}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
