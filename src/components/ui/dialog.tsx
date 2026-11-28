"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./button";

/** Accessible modal built on the native <dialog> element (focus trap + Esc handled by the browser). */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** md = forms (32rem); xl = wide content such as the permission matrix (56rem). */
  size?: "md" | "lg" | "xl";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
    if (!open) return;
    // Lock page scroll behind the modal; restore exactly what was there.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby={titleId}
      className={`rounded-card bg-card text-ink animate-rise backdrop:bg-sidebar/50 m-auto w-[calc(100%-1.5rem)] overflow-hidden overscroll-contain p-0 sm:w-[calc(100%-2rem)] ${size === "xl" ? "max-w-4xl" : size === "lg" ? "max-w-2xl" : "max-w-lg"} shadow-[var(--shadow-pop)]`}
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col sm:max-h-[85dvh]">
          <div className="border-line bg-table-head/60 flex shrink-0 items-center justify-between border-b px-5 py-3">
            <h2 id={titleId} className="text-section-title min-w-0 truncate pr-2">
              {title}
            </h2>
            <button
              aria-label="Close"
              onClick={onClose}
              className="text-muted hover:bg-line rounded-lg p-1"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && (
            <div className="border-line bg-table-head/40 flex shrink-0 flex-col-reverse gap-2 border-t px-5 py-3 max-sm:*:w-full sm:flex-row sm:flex-wrap sm:justify-end">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

/** Confirmation dialog for destructive or consequential actions (danger = red confirm button). */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  children,
  confirmLabel = "Confirm",
  danger,
  loading,
  confirmDisabled,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  /** Keeps the confirm button disabled (e.g. while a required reason is empty). */
  confirmDisabled?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            loading={loading}
            disabled={confirmDisabled}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
