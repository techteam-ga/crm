"use client";

import { MoreVertical } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Overflow ("⋮") menu for secondary row actions. Closes on outside click and Escape; items are plain buttons. */
export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="relative inline-block" ref={ref}>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="text-muted hover:bg-table-head hover:text-ink rounded-lg p-1.5"
      >
        <MoreVertical className="h-4 w-4" aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          onClick={() => setOpen(false)}
          className="rounded-card bg-card border-line absolute right-0 z-20 mt-1 min-w-40 border p-1 shadow-[var(--shadow-pop)]"
        >
          {children}
        </div>
      )}
    </div>
  );
}

export function ActionMenuItem({
  className,
  danger,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      className={cn(
        "hover:bg-table-head flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-[13px]",
        danger && "text-alert-ink",
        className,
      )}
      {...props}
    />
  );
}
