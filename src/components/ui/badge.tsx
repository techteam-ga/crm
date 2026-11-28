import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * SRS Table 26 payment-status badges — Paid green, Partial amber, Pending blue,
 * Overdue red: soft background with coloured text. Plot/EMI colours: Table 25.
 */
const badgeVariants = cva(
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] leading-5 font-medium",
  {
    variants: {
      tone: {
        neutral: "bg-muted/10 text-muted-ink",
        paid: "bg-success/10 text-success-ink",
        partial: "bg-pending/15 text-pending-ink",
        pending: "bg-info/10 text-info-ink",
        overdue: "bg-alert/10 text-alert-ink",
        available: "bg-plot-available/10 text-success-ink",
        reserved: "bg-plot-reserved/10 text-info-ink",
        booked: "bg-plot-booked/15 text-gold-ink",
        sold: "bg-plot-sold/10 text-alert-ink",
        blocked: "bg-plot-blocked/10 text-muted-ink",
        cancelled: "bg-plot-cancelled/15 text-alert-ink",
        primary: "bg-primary/10 text-primary",
        gold: "bg-accent/20 text-gold-ink",
        "emi-green": "bg-emi-green/10 text-success-ink",
        "emi-orange": "bg-emi-orange/15 text-pending-ink",
        "emi-yellow": "bg-emi-yellow/25 text-pending-ink",
        "emi-red": "bg-emi-red/10 text-alert-ink",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export function Badge({
  className,
  tone,
  dot,
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants> & { dot?: boolean }) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      {dot && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />}
      {children}
    </span>
  );
}

/** Semantic status chip (dot + label). One component for every status in the product. */
export function StatusBadge({
  tone,
  children,
  className,
}: {
  tone: NonNullable<VariantProps<typeof badgeVariants>["tone"]>;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Badge tone={tone} dot className={className}>
      {children}
    </Badge>
  );
}
