import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Surface: white, thin neutral border, hairline shadow (design rule: no floating giant cards). */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  // `p-0` means "flush" (tables / empty states): it must also cancel the responsive default padding.
  const flush = /(^|\s)p-0(\s|$)/.test(className ?? "");
  return (
    <div
      className={cn(
        "rounded-card bg-card border-line shadow-card border",
        flush ? "overflow-hidden" : "p-4 sm:p-5",
        className,
      )}
      {...props}
    />
  );
}

/** Card title row. `description` is a one-line helper under the title. */
export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-3 flex items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2 className="text-card-title text-ink">{title}</h2>
        {description && <p className="text-muted mt-0.5 text-[13px]">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** Alias used for data-bearing panels (table / chart wrappers) so screens read consistently. */
export const DataCard = Card;

/** Section heading inside a page (18/600) with optional trailing action. */
export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-section-title">{title}</h2>
        {description && <p className="text-muted text-[13px]">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** Compact KPI tile: tinted icon, label, 28/700 value, optional caption. */
export function StatCard({
  label,
  value,
  caption,
  icon,
  tone = "primary",
  testId,
}: {
  testId?: string;
  label: string;
  value: ReactNode;
  caption?: ReactNode;
  icon: ReactNode;
  tone?: "primary" | "gold" | "info" | "alert";
}) {
  const toneCls = {
    primary: "bg-primary/10 text-primary",
    gold: "bg-accent/20 text-gold-ink",
    info: "bg-info/10 text-info-ink",
    alert: "bg-alert/10 text-alert-ink",
  }[tone];
  return (
    <div
      data-testid={testId}
      className="rounded-card bg-card border-line shadow-card flex items-center gap-3 border p-4"
    >
      <span
        aria-hidden
        className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", toneCls)}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-muted truncate text-[13px] font-medium">{label}</div>
        <div className="text-kpi text-ink tabular-nums [overflow-wrap:anywhere]">{value}</div>
        {caption && <div className="text-muted truncate text-[12px]">{caption}</div>}
      </div>
    </div>
  );
}

/** Label / value pair for read-only detail grids. */
export function DetailItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted text-[12px] font-medium">{label}</dt>
      <dd className="text-ink mt-0.5 text-[14px] [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
