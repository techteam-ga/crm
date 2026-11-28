import { cn } from "@/lib/cn";

/**
 * REPLACEABLE PLACEHOLDER — in-house mark + text wordmark. The client's logo files are not available yet (W1-10);
 * swap this component's body when assets arrive.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={cn("h-9 w-9 shrink-0", className)} fill="none">
      <path
        d="M4 36V18l7-5v23M11 36V10l8-7 8 7v26M27 36V16l9 4v16M2 36h36"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d="M16 36V26h6v10M16 17h6M16 21h6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Brand({
  collapsed,
  className,
  tone = "gold",
}: {
  collapsed?: boolean;
  className?: string;
  /** gold on dark surfaces, emerald on light ones */
  tone?: "gold" | "emerald";
}) {
  const color = tone === "gold" ? "text-accent" : "text-primary";
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark className={color} />
      {!collapsed && (
        <div className="leading-tight">
          <div className={cn("text-[17px] font-semibold tracking-[0.18em]", color)}>SIGNATURE</div>
          <div
            className={cn(
              "text-[9.5px] font-medium tracking-[0.22em] uppercase",
              tone === "gold" ? "text-white/70" : "text-muted",
            )}
          >
            Real Estate CRM
          </div>
        </div>
      )}
    </div>
  );
}
