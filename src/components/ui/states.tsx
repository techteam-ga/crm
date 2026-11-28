import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Spinner({ className, label = "Loading" }: { className?: string; label?: string }) {
  return (
    <Loader2
      role="status"
      aria-label={label}
      className={cn("text-primary h-5 w-5 animate-spin", className)}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("bg-line animate-pulse rounded-md", className)} />;
}

/** Loading state: skeleton rows with an accessible status label. */
export function LoadingState({ rows = 3, label = "Loading…" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3 p-5">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-4 w-full" />
      ))}
    </div>
  );
}

function StateShell({
  icon,
  title,
  description,
  action,
  tone,
  role,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  tone: string;
  role?: "alert";
}) {
  return (
    <div role={role} className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <div className={cn("flex h-12 w-12 items-center justify-center rounded-full", tone)}>
        {icon}
      </div>
      <h3 className="text-card-title text-ink">{title}</h3>
      {description && <p className="text-muted max-w-md text-[14px]">{description}</p>}
      {action}
    </div>
  );
}

export function EmptyState(props: { title: string; description?: string; action?: ReactNode }) {
  return (
    <StateShell
      {...props}
      tone="bg-primary/10 text-primary"
      icon={<Inbox className="h-6 w-6" aria-hidden />}
    />
  );
}

export function ErrorState(props: { title?: string; description?: string; action?: ReactNode }) {
  return (
    <StateShell
      {...props}
      title={props.title ?? "Something went wrong"}
      role="alert"
      tone="bg-alert/10 text-alert"
      icon={<AlertTriangle className="h-6 w-6" aria-hidden />}
    />
  );
}
