"use client";

import { ArrowRightCircle, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, buttonVariants, ConfirmDialog } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import type { BookingView } from "@/lib/bookings";

/**
 * Lifecycle actions for one booking (P12): "Convert to Booking" (Add) for an ACTIVE reservation and "Release Plot" (Edit)
 * for an EXPIRED one. Buttons are a convenience; the database functions re-check permission, state and expiry.
 */
export function BookingActions({
  booking,
  canAdd,
  canEdit,
  compact,
}: {
  booking: BookingView;
  canAdd: boolean;
  canEdit: boolean;
  compact?: boolean;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function release() {
    setBusy(true);
    setError(null);
    try {
      await api(`/bookings/${booking.id}/release`, { method: "POST", body: {} });
      setConfirm(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  const label = `plot ${booking.plotNo}`;
  return (
    <>
      <div className="flex flex-wrap justify-end gap-1">
        {booking.displayStatus === "reserved" && canAdd && (
          <Link
            href={`/bookings/new?reservation=${booking.id}`}
            className={buttonVariants({ variant: "primary", size: "sm" })}
          >
            <ArrowRightCircle className="h-4 w-4" aria-hidden />
            <span className={compact ? "sr-only xl:not-sr-only" : undefined}>
              Convert to Booking<span className="sr-only"> for {label}</span>
            </span>
          </Link>
        )}
        {booking.displayStatus === "expired" && canEdit && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setError(null);
              setConfirm(true);
            }}
          >
            <Undo2 className="h-4 w-4" aria-hidden />
            <span className={compact ? "sr-only xl:not-sr-only" : undefined}>
              Release Plot<span className="sr-only"> {label}</span>
            </span>
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={release}
        loading={busy}
        danger
        confirmLabel="Release plot"
        title={`Release plot ${booking.plotNo}?`}
      >
        {error && (
          <Alert tone="error" className="mb-3">
            {error}
          </Alert>
        )}
        <p className="text-muted">
          The reservation expired without being converted to a booking. Releasing it returns the
          plot to Available inventory so it can be reserved again. This is recorded in the audit
          log.
        </p>
      </ConfirmDialog>
    </>
  );
}
