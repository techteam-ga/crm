"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  Field,
  Input,
  Textarea,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import type { BookingProjectOption, PendingJoinRequest } from "@/lib/onboarding";
import { AssignBookingDialog } from "./assign-booking-dialog";

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

/**
 * Pending join requests placed under the viewer's team (sponsor / uplines) or, for staff, all of them. Approve / Reject call the same endpoint as
 * the associate profile; the database decides who may act. `decidable` lists the request ids the viewer may decide. When `booking` is given
 * (staff with full booking access), approving opens the "Assign a booking" pop-up for the newly approved associate.
 */
export function PendingJoinRequests({
  requests,
  decidable,
  booking = null,
}: {
  requests: PendingJoinRequest[];
  decidable: string[];
  booking?: { projects: BookingProjectOption[] } | null;
}) {
  const router = useRouter();
  const [target, setTarget] = useState<{ r: PendingJoinRequest; approve: boolean } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [assignFor, setAssignFor] = useState<{ id: string; fullName: string } | null>(null);

  async function decide() {
    if (!target) return;
    setBusy(true);
    try {
      await api(`/associates/${target.r.id}/decide`, {
        body: target.approve ? { approve: true } : { approve: false, reason },
      });
      setMsg({
        tone: "success",
        text: target.approve
          ? `${target.r.fullName} was approved. They will now complete their profile to activate the account.`
          : `${target.r.fullName}'s request was rejected.`,
      });
      if (target.approve && booking) setAssignFor({ id: target.r.id, fullName: target.r.fullName });
      setTarget(null);
      setReason("");
      router.refresh();
    } catch (err) {
      setMsg({
        tone: "error",
        text: err instanceof ApiError ? err.message : "Could not reach the server.",
      });
      setTarget(null);
    } finally {
      setBusy(false);
    }
  }

  if (!requests.length && !msg) return null;
  return (
    <Card data-testid="pending-join-requests">
      <CardHeader
        title={`Pending join requests (${requests.length})`}
        description="People who registered with a Sponsor Code in your team and are waiting for approval."
      />
      {msg && (
        <Alert tone={msg.tone} className="mb-3">
          {msg.text}
        </Alert>
      )}
      <ul className="divide-line divide-y">
        {requests.map((r) => {
          const canAct = decidable.includes(r.id);
          return (
            <li
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
              data-testid="pending-join-row"
            >
              <div className="min-w-0">
                <Link
                  href={`/associates/${r.id}`}
                  className="text-ink font-semibold hover:underline"
                >
                  {r.fullName}
                </Link>
                <p className="text-muted text-[13px]">
                  {[
                    r.mobile,
                    r.sponsor ? `Sponsor: ${r.sponsor.fullName}` : null,
                    `Applied ${fmt(r.submittedAt)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {canAct && (
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => setTarget({ r, approve: true })}>
                    <Check className="h-4 w-4" /> Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setTarget({ r, approve: false })}
                  >
                    <X className="h-4 w-4" /> Reject
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        open={!!target}
        onClose={() => {
          setTarget(null);
          setReason("");
        }}
        onConfirm={decide}
        loading={busy}
        danger={target ? !target.approve : false}
        confirmDisabled={!!target && !target.approve && !reason.trim()}
        title={target?.approve ? "Approve this join request?" : "Reject this join request?"}
        confirmLabel={target?.approve ? "Approve" : "Reject"}
      >
        {target?.approve ? (
          <p className="text-[14px]">
            {target.r.fullName} joins the team under {target.r.sponsor?.fullName ?? "the sponsor"}{" "}
            and receives an Associate Code. They then complete their profile (KYC, bank, nominee) to
            activate their account.
          </p>
        ) : (
          <Field label="Reason (shown to the applicant)" htmlFor="pj-reason">
            <Textarea
              id="pj-reason"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        )}
      </ConfirmDialog>
      {booking && (
        <AssignBookingDialog
          key={assignFor?.id ?? "none"}
          open={!!assignFor}
          associate={assignFor}
          projects={booking.projects}
          onClose={() => {
            setAssignFor(null);
            router.refresh();
          }}
        />
      )}
    </Card>
  );
}
