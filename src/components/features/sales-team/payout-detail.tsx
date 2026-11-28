"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  DetailItem,
  Dialog,
  Field,
  Input,
  StatusBadge,
  Textarea,
  ValidatedField,
  allValid,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { formatDate, formatDay, formatRupees } from "@/lib/format";
import { todayIst } from "@/lib/payments";
import { pastDateError } from "@/lib/validators";
import { PAYOUT_STATUS_LABEL, type PayoutDetailView } from "@/lib/sales-team";
import { CommissionTable } from "./commission-table";
import { payoutTone } from "./payout-tone";

type Can = { verify: boolean; approve: boolean; pay: boolean };
type Step = "verify" | "approve" | "payable" | "paid" | "reject";

/** Payout detail (P31): the lines, the stage history and the next action for the viewer. The database enforces stage order, permission and separation of duties. */
export function PayoutDetail({
  payout: p,
  can,
  viewerId,
}: {
  payout: PayoutDetailView;
  can: Can;
  /** the signed-in user's auth id: the person who verified a payout cannot approve it */
  viewerId: string;
}) {
  const router = useRouter();
  const [dlg, setDlgRaw] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [paidOn, setPaidOn] = useState(todayIst());
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  /** opening a dialog starts clean (no error left over from an earlier attempt) */
  const setDlg = (d: Step | null) => {
    if (d) {
      setError(null);
      setFields({});
    }
    setDlgRaw(d);
  };

  async function run(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await api(`/payouts/${p.id}/${path}`, { body: body ?? {} });
      setDlg(null);
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message);
        setFields(e.fields ?? {});
      } else setError("Request failed. Please try again.");
      if (!(e instanceof ApiError && e.status === 422)) setDlg(null);
    } finally {
      setBusy(false);
    }
  }

  const next: {
    key: "verify" | "approve" | "payable" | "paid";
    label: string;
    allowed: boolean;
  } | null =
    p.status === "generated"
      ? { key: "verify", label: "Verify", allowed: can.verify }
      : p.status === "verified"
        ? { key: "approve", label: "Approve", allowed: can.approve && p.verifiedBy !== viewerId }
        : p.status === "approved"
          ? { key: "payable", label: "Mark Payable", allowed: can.pay }
          : p.status === "payable"
            ? { key: "paid", label: "Mark Paid", allowed: can.pay }
            : null;
  const canReject =
    ["generated", "verified", "approved"].includes(p.status) && (can.verify || can.approve);
  const selfVerified = p.status === "verified" && can.approve && p.verifiedBy === viewerId;
  const reasonOk = reason.trim().length > 0 && reason.trim().length <= 500;

  return (
    <div className="space-y-4">
      {error && !dlg && (
        <Alert tone="error" data-testid="payout-error">
          {error}
        </Alert>
      )}
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge tone={payoutTone(p.status)}>{PAYOUT_STATUS_LABEL[p.status]}</StatusBadge>
          <span className="text-[14px] font-medium tabular-nums">{formatRupees(p.totalAmount)}</span>
          <span className="text-muted text-[13px]">
            {p.lineCount} line{p.lineCount === 1 ? "" : "s"}
          </span>
          {next && !next.allowed && (
            <span className="text-muted text-[13px]" data-testid="payout-waiting">
              {selfVerified
                ? "You verified this payout, so another person must approve it."
                : `Next step: ${next.label}`}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {next?.allowed && (
            <Button onClick={() => setDlg(next.key)} data-testid="payout-next">
              {next.label}
            </Button>
          )}
          {canReject && (
            <Button variant="danger" onClick={() => setDlg("reject")}>
              Reject
            </Button>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Payout" />
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
          <DetailItem label="Associate">
            {p.associateName}{" "}
            <span className="text-muted font-mono text-[12px]">{p.associateCode}</span>
          </DetailItem>
          <DetailItem label="Generated">{formatDate(p.generatedAt)}</DetailItem>
          <DetailItem label="Paid on">{p.paidOn ? formatDay(p.paidOn) : "—"}</DetailItem>
          <DetailItem label="Payment reference">{p.paymentReference ?? "—"}</DetailItem>
          {p.rejectReason && <DetailItem label="Rejected because">{p.rejectReason}</DetailItem>}
        </dl>
      </Card>

      <CommissionTable
        lines={p.lines}
        showEarner={false}
        emptyTitle="No lines"
        emptyDescription={
          p.status === "rejected"
            ? "A rejected payout releases its lines back to unpaid commission for a later payout."
            : "This payout has no lines."
        }
      />

      <Card>
        <CardHeader title="Stage history" />
        <ol className="divide-line divide-y" data-testid="payout-history">
          {p.history.map((h) => (
            <li key={h.seq} className="py-2 text-[14px]">
              <span className="font-medium">
                {PAYOUT_STATUS_LABEL[h.toStatus as keyof typeof PAYOUT_STATUS_LABEL] ?? h.toStatus}
              </span>
              <span className="text-muted"> · {formatDate(h.at)}</span>
              {h.note && <span className="text-muted"> · {h.note}</span>}
            </li>
          ))}
        </ol>
      </Card>

      <ConfirmDialog
        open={dlg === "verify"}
        onClose={() => setDlg(null)}
        onConfirm={() => run("verify")}
        title="Verify this payout?"
        confirmLabel="Verify"
        loading={busy}
      >
        <p>Confirms the lines and amount are correct. A different person must approve it.</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={dlg === "approve"}
        onClose={() => setDlg(null)}
        onConfirm={() => run("approve")}
        title="Approve this payout?"
        confirmLabel="Approve"
        loading={busy}
      >
        <p>
          Approves {formatRupees(p.totalAmount)} for {p.associateName}. You cannot approve a payout
          you verified.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={dlg === "payable"}
        onClose={() => setDlg(null)}
        onConfirm={() => run("payable")}
        title="Mark payable?"
        confirmLabel="Mark Payable"
        loading={busy}
      >
        <p>The approved payout is ready to be paid.</p>
      </ConfirmDialog>
      <Dialog
        open={dlg === "paid"}
        onClose={() => setDlg(null)}
        title="Mark paid"
        footer={
          <>
            <Button variant="outline" onClick={() => setDlg(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="paid-form"
              loading={busy}
              disabled={
                !paidOn || !!pastDateError(paidOn) || !allValid([["bankRef", reference, true]])
              }
            >
              Mark Paid
            </Button>
          </>
        }
      >
        <form
          id="paid-form"
          className="space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!paidOn || pastDateError(paidOn) || !allValid([["bankRef", reference, true]])) return;
            void run("paid", { paidOn, reference: reference.trim() });
          }}
        >
          {error && <Alert tone="error">{error}</Alert>}
          <Field
            label="Payment date"
            htmlFor="pd-date"
            error={fields.paidOn?.[0] ?? pastDateError(paidOn) ?? undefined}
          >
            <Input
              id="pd-date"
              type="date"
              max={todayIst()}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
            />
          </Field>
          <ValidatedField
            kind="bankRef"
            id="pd-ref"
            label="Payment reference"
            hint="Bank / UTR / cheque number: 6-30 letters, digits, / or -."
            required
            value={reference}
            onChange={setReference}
            serverError={fields.reference?.[0]}
          />
        </form>
      </Dialog>
      <Dialog
        open={dlg === "reject"}
        onClose={() => setDlg(null)}
        title="Reject payout"
        footer={
          <>
            <Button variant="outline" onClick={() => setDlg(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={busy}
              disabled={!reasonOk}
              onClick={() => run("reject", { reason: reason.trim() })}
            >
              Reject
            </Button>
          </>
        }
      >
        {error && <Alert tone="error">{error}</Alert>}
        <Field
          label="Reason"
          htmlFor="rj-reason"
          error={fields.reason?.[0]}
          hint="The lines return to unpaid commission for a later payout."
        >
          <Textarea
            id="rj-reason"
            maxLength={500}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </Dialog>
    </div>
  );
}
