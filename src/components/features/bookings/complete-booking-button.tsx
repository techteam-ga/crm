"use client";

import { BadgeCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, ConfirmDialog } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";

/**
 * Mark Registration Complete (P13, FR-BKG-006). The database function requires outstanding = 0 (PLACEHOLDER setting), moves the plot to Sold and audits it;
 * this button is a convenience. `preview` = fixture screens (nothing is sent).
 */
export function CompleteBookingButton({
  bookingId,
  blockedReason,
  preview,
}: {
  bookingId: string;
  /** a known reason it cannot be completed yet (outstanding > 0): the button stays visible but disabled, with the reason shown */
  blockedReason?: string | null;
  preview?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      if (preview) setDone(true);
      else {
        await api(`/bookings/${bookingId}/complete`, { method: "POST", body: {} });
        router.refresh();
      }
      setOpen(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="primary"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        disabled={!!blockedReason || done}
        title={blockedReason ?? undefined}
        data-testid="booking-complete"
      >
        <BadgeCheck className="h-4 w-4" aria-hidden /> Mark Registration Complete
      </Button>
      {blockedReason && (
        <span className="text-muted text-[12px]" data-testid="booking-complete-blocked">
          {blockedReason}
        </span>
      )}
      {done && (
        <span role="status" className="text-success text-[13px]" data-testid="booking-complete-done">
          Preview: the booking would be completed.
        </span>
      )}
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={run}
        loading={busy}
        confirmLabel="Mark complete"
        title="Mark registration complete?"
      >
        {error && (
          <Alert tone="error" className="mb-3">
            {error}
          </Alert>
        )}
        <p className="text-muted">
          The booking becomes Completed (final) and its plot becomes Sold. This needs the outstanding
          amount to be 0 and is recorded in the audit log. It cannot be undone.
        </p>
      </ConfirmDialog>
    </>
  );
}
