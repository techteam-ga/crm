import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { formatInt } from "@/lib/format";

const btn =
  "border-line bg-card hover:bg-table-head inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border px-2 text-[13px] font-medium sm:px-3";
const off = "pointer-events-none opacity-40";

/**
 * List pagination: "Showing 1–25 of N items" with First / Previous / Next / Last links. Plain GET links, so the URL stays shareable;
 * `href(page)` builds the target (it is responsible for keeping the other query params). Compact on mobile: icon-only buttons and a short
 * "X / Y" page counter. Without `pageSize` the summary falls back to "N items · page X of Y".
 */
export function Pagination({
  total,
  page,
  pages,
  noun,
  href,
  pageSize,
  className,
}: {
  total: number;
  page: number;
  pages: number;
  noun: string;
  href: (page: number) => string;
  /** rows per page; enables the "Showing a–b of N" summary */
  pageSize?: number;
  className?: string;
}) {
  const plural = `${noun}${total === 1 ? "" : "s"}`;
  const from = pageSize ? Math.min(total, (page - 1) * pageSize + 1) : 0;
  const to = pageSize ? Math.min(total, page * pageSize) : 0;
  const nav = (target: number, label: string, icon: ReactNode, text: string, enabled: boolean, after = false) =>
    enabled ? (
      <Link className={btn} href={href(target)} aria-label={label} title={label}>
        {!after && icon}
        <span className="hidden sm:inline">{text}</span>
        {after && icon}
      </Link>
    ) : (
      <span className={cn(btn, off)} aria-hidden>
        {!after && icon}
        <span className="hidden sm:inline">{text}</span>
        {after && icon}
      </span>
    );
  const ico = "h-3.5 w-3.5";
  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "text-muted flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-[13px]",
        className,
      )}
    >
      <span data-testid="pagination-summary">
        {pageSize ? (
          total === 0 ? (
            <>No {noun}s</>
          ) : (
            <>
              Showing {formatInt(from)}–{formatInt(to)} of {formatInt(total)} {plural}
            </>
          )
        ) : (
          <>
            {formatInt(total)} {plural} · page {page} of {pages}
          </>
        )}
      </span>
      {pages > 1 && (
        <div className="flex items-center gap-1.5 sm:gap-2">
          {nav(1, "First page", <ChevronsLeft className={ico} aria-hidden />, "First", page > 1)}
          {nav(page - 1, "Previous page", <ChevronLeft className={ico} aria-hidden />, "Previous", page > 1)}
          <span className="px-1 tabular-nums" aria-current="page">
            {page} / {pages}
          </span>
          {nav(page + 1, "Next page", <ChevronRight className={ico} aria-hidden />, "Next", page < pages, true)}
          {nav(pages, "Last page", <ChevronsRight className={ico} aria-hidden />, "Last", page < pages, true)}
        </div>
      )}
    </nav>
  );
}
