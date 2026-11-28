"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, ConfirmDialog } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";

/**
 * "Generate payouts" (payout.generate): groups every associate's unpaid, not-under-review commission into one payout each. It touches many
 * associates at once, so it asks first. The database re-checks the permission.
 */
export function GeneratePayoutsButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  async function generate() {
    setBusy(true);
    setNote(null);
    try {
      const r = await api<{ payoutsCreated: number }>("/payouts", { body: {} });
      setNote(
        r.payoutsCreated
          ? {
              tone: "success",
              text: `${r.payoutsCreated} payout${r.payoutsCreated === 1 ? "" : "s"} generated.`,
            }
          : { tone: "info", text: "There is no unpaid commission to pay out." },
      );
      router.refresh();
    } catch (e) {
      setNote({ tone: "error", text: e instanceof ApiError ? e.message : "Request failed. Please try again." });
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)} data-testid="generate-payouts">
        <Plus className="h-4 w-4" /> Generate payouts
      </Button>
      {note && (
        <div className="w-full">
          <Alert tone={note.tone} data-testid="payout-note">
            {note.text}
          </Alert>
        </div>
      )}
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={generate}
        title="Generate payouts?"
        confirmLabel="Generate"
        loading={busy}
      >
        <p>
          Every associate&apos;s unpaid commission becomes one payout each, starting at Generated. Lines under
          review (cancelled bookings) are left out.
        </p>
      </ConfirmDialog>
    </>
  );
}
