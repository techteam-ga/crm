import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/** Dense data table: light-grey header, hairline row dividers, 13–14px text. Presentational only. */
export function TableContainer({
  className,
  flush,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  /** Table sits directly inside a padding-free Card: no own border, inherits the card's rounding. */
  flush?: boolean;
}) {
  return (
    <div
      className={cn(
        "relative overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch]",
        flush ? "rounded-[inherit]" : "rounded-card bg-card border-line border",
        className,
      )}
      {...props}
    />
  );
}

/**
 * `cards`: below the md breakpoint (phones) every body row renders as a stacked card — the header row is visually
 * hidden and each `<Td label="…">` shows its label above its value; a `<Td>` without a label (title / actions) spans
 * the full card width. Every cell is shown in card mode, including columns hidden with `hidden lg:table-cell` etc., so
 * phone users see all values. At md and above the table is unchanged. Styles: `.table-cards` in globals.css.
 */
export function Table({
  className,
  cards,
  ...props
}: HTMLAttributes<HTMLTableElement> & { cards?: boolean }) {
  return (
    <table
      className={cn(
        "w-full border-collapse text-[14px]",
        // Tables without a card layout keep every row on one line on small screens and scroll sideways inside
        // their container (below lg), instead of wrapping each cell into a tall, ragged row.
        cards ? "table-cards" : "max-lg:[&_td]:whitespace-nowrap",
        className,
      )}
      {...props}
    />
  );
}

export function THead(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className="bg-table-head border-line border-b" {...props} />;
}

export function TBody(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className="divide-line divide-y" {...props} />;
}

export function Tr({ className, ...props }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn("hover:bg-primary-soft/40 transition-colors", className)} {...props} />;
}

export function Th({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope="col"
      className={cn(
        "text-muted-ink px-2.5 py-2.5 text-left text-[11.5px] font-semibold whitespace-nowrap uppercase sm:px-4 sm:tracking-wide",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Single-line text that ellipsises instead of wrapping; the full value is in the native tooltip (`title`) and stays in the
 * DOM for screen readers. Use inside a `Td` for names, emails, notes. Set `max` to cap the width (Tailwind max-w class).
 */
export function Truncate({
  children,
  className,
  title,
  max = "max-w-[16rem]",
}: {
  children: string | number | null | undefined;
  className?: string;
  title?: string;
  max?: string;
}) {
  if (children === null || children === undefined || children === "") return <span>—</span>;
  const text = String(children);
  return (
    <span title={title ?? text} className={cn("block truncate", max, className)}>
      {text}
    </span>
  );
}

export function Td({
  className,
  label,
  wide,
  cardTitle,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & {
  /** Field label shown above the value when the parent `<Table cards>` renders as mobile cards. */
  label?: string;
  /** Mobile card view: a labelled cell that spans the full card width (long text such as notes or addresses). */
  wide?: boolean;
  /** Mobile card view: this (unlabelled) cell is the card's title line and moves to the top of the card. */
  cardTitle?: boolean;
}) {
  return (
    <td
      data-label={label}
      data-wide={wide || undefined}
      data-card-title={cardTitle || undefined}
      className={cn("text-ink px-2.5 py-2.5 text-[13px] sm:px-4 md:text-[14px]", className)}
      {...props}
    />
  );
}
