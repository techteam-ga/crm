import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** SRS Table 26: primary emerald · gold (New Booking / View Project) · outline · red danger. */
export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg px-4 whitespace-nowrap text-[14px] font-semibold transition-[background-color,box-shadow,filter] duration-150 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-primary text-white shadow-sm hover:bg-primary-hover",
        // Dark text on gold: white on #D4AF37 fails contrast (see IMPLEMENTATION_PLAN §3).
        gold: "bg-accent text-sidebar shadow-sm hover:brightness-95",
        outline: "border border-line bg-card text-ink hover:bg-table-head",
        danger: "bg-alert text-white hover:brightness-90",
        ghost: "text-ink hover:bg-table-head",
      },
      size: { md: "h-10 md:h-9", sm: "h-8 px-3", icon: "h-10 w-10 px-0 md:h-9 md:w-9" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & { loading?: boolean };

export function Button({
  className,
  variant,
  size,
  loading,
  disabled,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
