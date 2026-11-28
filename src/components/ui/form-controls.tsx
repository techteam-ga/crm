import { AlertCircle, CheckCircle2, Info, Search } from "lucide-react";
import type { FormHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Checkbox({
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return (
    <input
      type="checkbox"
      className={cn("border-line accent-primary h-4 w-4 rounded disabled:opacity-40", className)}
      {...props}
    />
  );
}

/** A labelled radio button (shared tokens; same size / accent as Checkbox). Group with the same `name` inside a <fieldset>. */
export function Radio({
  className,
  label,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode }) {
  return (
    <label className={cn("flex items-center gap-2", className)}>
      <input type="radio" className="accent-primary h-4 w-4 disabled:opacity-40" {...props} />
      {label}
    </label>
  );
}

/** Inline message: error / success / info. Errors use role=alert so screen readers announce them. */
export function Alert({
  tone = "info",
  children,
  className,
  "data-testid": testId,
}: {
  tone?: "error" | "success" | "info" | "warning";
  children: ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  const Icon = tone === "error" ? AlertCircle : tone === "success" ? CheckCircle2 : Info;
  return (
    <div
      data-testid={testId}
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex gap-2 rounded-lg px-3 py-2.5 text-[13px]",
        tone === "error" && "bg-alert/10 text-alert-ink",
        tone === "success" && "bg-success/10 text-success-ink",
        tone === "info" && "bg-info/10 text-info-ink",
        tone === "warning" && "bg-pending/15 text-pending-ink",
        className,
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
  breadcrumbs,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  breadcrumbs?: ReactNode;
}) {
  return (
    <div className="mb-5">
      {breadcrumbs}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-page-heading [overflow-wrap:anywhere]">{title}</h1>
          {description && <p className="text-muted mt-1 text-[14px]">{description}</p>}
        </div>
        {action && <div className="flex max-w-full flex-wrap items-center gap-2">{action}</div>}
      </div>
    </div>
  );
}

/** Titled group of related fields inside a form or detail page. */
export function FormSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset className={cn("border-line min-w-0 rounded-lg border p-4", className)}>
      <legend className="text-label text-ink px-1">{title}</legend>
      {description && <p className="text-muted -mt-1 mb-3 text-[13px]">{description}</p>}
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/**
 * Toolbar that groups search + filters + the primary action above a table. Renders a <form> when `action` is given.
 * Below sm every direct child stacks full width (give controls `w-full sm:w-44` etc. for their desktop width); put the
 * Apply / Reset buttons in a <FilterActions> so they share one row on a phone.
 */
export function FilterBar({
  children,
  className,
  ...form
}: { children: ReactNode; className?: string } & Omit<
  FormHTMLAttributes<HTMLFormElement>,
  "children"
>) {
  const cls = cn(
    "rounded-card bg-card border-line shadow-card mb-4 flex flex-wrap items-end gap-3 border p-3",
    // Phones: two fields per row; the search box, buttons and links span the full row.
    "max-sm:grid max-sm:grid-cols-2 max-sm:*:w-full max-sm:*:min-w-0 max-sm:[&>*:first-child]:col-span-2 max-sm:[&>a]:col-span-2 max-sm:[&>button]:col-span-2",
    className,
  );
  return form.action || form.method ? (
    <form className={cls} {...form}>
      {children}
    </form>
  ) : (
    <div className={cls}>{children}</div>
  );
}

/** Apply / Reset (or similar) buttons inside a <FilterBar>: one row, equal-width buttons on a phone, natural width from sm. */
export function FilterActions({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex gap-2 max-sm:col-span-2 max-sm:*:flex-1", className)}>{children}</div>
  );
}

/** Search box with a leading icon. Pass `name`/`defaultValue` for GET forms, or value/onChange for client state. */
export function SearchInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={cn("relative", className)}>
      <Search
        className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
        aria-hidden
      />
      <input
        type="search"
        className="border-line bg-card text-ink placeholder:text-muted focus:border-primary h-10 w-full rounded-lg border pr-3 pl-9 transition-[border-color] duration-150 md:h-9"
        {...props}
      />
    </div>
  );
}
