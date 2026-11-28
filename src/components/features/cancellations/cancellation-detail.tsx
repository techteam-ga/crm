"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  CardHeader,
  ConfirmDialog,
  DetailItem,
  Dialog,
  Field,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Textarea,
  Tr,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  approveRemarkError,
  CANCEL_LIMITS,
  withdrawReasonError,
} from "@/lib/cancellation-form";
import {
  CASE_ORIGIN_LABEL,
  CASE_STATE_MEANING,
  type CaseGatewayInfo,
  type CaseView,
  type RefundView,
} from "@/lib/cancellations";
import { BOOKING_DISPLAY_LABEL, type BookingDisplayStatus } from "@/lib/bookings";
import { formatDate, formatRupees } from "@/lib/format";
import { PLOT_STATUS_LABEL, type PlotStatus } from "@/lib/plots";
import { CaseStateBadge } from "./case-status";
import { RefundPayments } from "./refund-payments";

/**
 * One cancellation case. Shows the frozen snapshot only (nothing here is editable). Actions are Super Admin only (the server and the database
 * enforce it again): Approve, Withdraw, Cancel & Release. On hold: Withdraw ONLY. Cancel & Release is blocked while a gateway payment for the
 * booking is created / pending / needs review. A COMPLETED case also shows its refund (approved / refunded / remaining / derived status / history); the
 * refund control is a SEPARATE component offered to the Super Admin and to roles allowed to record refunds (3D-D; Q2 / Q3) with its own server rules.
 */
export function CancellationDetail({
  c,
  gateway,
  refund,
  canAct,
  canRefund,
}: {
  c: CaseView;
  gateway: CaseGatewayInfo;
  /** Present for a COMPLETED case only (approved / refunded / remaining / derived status / history). */
  refund: RefundView | null;
  canAct: boolean;
  /** Super Admin or a role holding cancellation.record_refund (the server and the database enforce it again). */
  canRefund: boolean;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<null | "approve" | "withdraw" | "execute">(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string[]>>({});
  const [textTouched, setTextTouched] = useState(false);
  const close = () => {
    setDialog(null);
    setText("");
    setError(null);
    setFieldErr({});
    setTextTouched(false);
  };
  async function run(path: string, body: unknown) {
    setBusy(true);
    setError(null);
    setFieldErr({});
    try {
      await api(`/cancellations/${c.id}/${path}`, { body });
      close();
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not reach the server.");
      if (e instanceof ApiError) setFieldErr(e.fields ?? {});
    } finally {
      setBusy(false);
    }
  }
  const blocked = gateway.inFlight > 0 || gateway.needsReview > 0;
  const live = c.state === "awaiting_approval" || c.state === "on_hold" || c.state === "approved";
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-muted text-[13px]">
            {c.refundAmount === null ? "Refund" : "Calculated refund"}
          </div>
          <div className="text-kpi tabular-nums" data-testid="refund-amount">
            {c.refundAmount === null ? "On hold" : formatRupees(c.refundAmount)}
          </div>
        </div>
        <CaseStateBadge state={c.state} />
      </Card>
      <Alert tone={c.state === "on_hold" ? "warning" : "info"}>{CASE_STATE_MEANING[c.state]}</Alert>
      {c.state === "on_hold" && c.shortfallAmount !== null && (
        <Alert tone="warning" data-testid="hold-reason">
          <strong>Manual review.</strong> Total deductions ({formatRupees(c.totalDeductions)}) are
          more than the amount paid ({formatRupees(c.paidTotal)}), a shortfall of{" "}
          {formatRupees(c.shortfallAmount)}. No refund can be calculated and no debt is created.
          Approve and Cancel & Release are not available: withdraw this case and open a corrected
          one.
        </Alert>
      )}
      {live && gateway.inFlight > 0 && (
        <Alert tone="error" data-testid="gateway-block">
          <strong>Cancel & Release is blocked.</strong> {gateway.inFlight} online payment
          {gateway.inFlight === 1 ? " is" : "s are"} still in progress (created or pending) for this
          booking. Wait until {gateway.inFlight === 1 ? "it is" : "they are"} confirmed or failed.
        </Alert>
      )}
      {gateway.needsReview > 0 && (
        <Alert tone={live ? "error" : "warning"} data-testid="gateway-review">
          <strong>Online payment needs review.</strong> {gateway.needsReview} online payment
          {gateway.needsReview === 1 ? "" : "s"} for this booking{" "}
          {gateway.needsReview === 1 ? "was" : "were"} reported by the gateway but could not be
          recorded (nothing was posted).{" "}
          {live ? (
            <>
              <strong>
                Cancel & Release cannot be executed until the gateway transaction is reconciled.
              </strong>
            </>
          ) : (
            "It stays unresolved; how such a payment is settled has not been decided yet."
          )}
        </Alert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Booking and plot" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Booking">
              <Link href={`/bookings/${c.bookingId}`} className="text-primary hover:underline">
                {[c.projectName, c.plotNo && `Plot ${c.plotNo}`].filter(Boolean).join(" · ") ||
                  "Booking"}
              </Link>
            </DetailItem>
            <DetailItem label="Customer">{c.customerName ?? "—"}</DetailItem>
            <DetailItem label="Booking state when opened">
              {c.bookingStatusAtOpen === "booked" ? "Booked" : "Reserved"}
            </DetailItem>
            <DetailItem label="Booking now">
              {c.bookingStatus
                ? (BOOKING_DISPLAY_LABEL[c.bookingStatus as BookingDisplayStatus] ?? c.bookingStatus)
                : "—"}
            </DetailItem>
            <DetailItem label="Plot now">
              {c.plotStatus
                ? (PLOT_STATUS_LABEL[c.plotStatus as PlotStatus] ?? c.plotStatus)
                : "—"}
            </DetailItem>
            <DetailItem label="Plot release">
              {c.state === "completed"
                ? "Released: Available"
                : "Not released yet (only by Cancel & Release)"}
            </DetailItem>
            <DetailItem label="Origin">{CASE_ORIGIN_LABEL[c.origin]}</DetailItem>
            {c.redApprovalId && (
              <DetailItem label="Red EMI approval">
                <Link href="/emi/red-approvals" className="text-primary hover:underline">
                  Linked approval
                </Link>
              </DetailItem>
            )}
          </dl>
          <div className="mt-4 text-[13px]">
            <div className="text-muted">Reason for cancellation</div>
            <div className="[overflow-wrap:anywhere]" data-testid="case-reason">
              {c.reason}
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Amount paid (snapshot)"
            description="Posted payments of this booking when the case was opened"
          />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Total paid">{formatRupees(c.paidTotal)}</DetailItem>
            <DetailItem label="Payments counted">{c.paidCount}</DetailItem>
            <DetailItem label="Manual payments">{formatRupees(c.paidManual)}</DetailItem>
            <DetailItem label="Online (gateway) payments">{formatRupees(c.paidGateway)}</DetailItem>
          </dl>
        </Card>
      </div>
      <Card>
        <CardHeader
          title="Deductions"
          description="Entered by the Super Admin; frozen once the case is opened"
        />
        <dl className="mb-4 grid gap-x-8 gap-y-4 sm:grid-cols-3">
          <DetailItem label="Commission deduction">
            {formatRupees(c.commissionAmount)}
            {c.commissionReason && (
              <div className="text-muted text-[12px] [overflow-wrap:anywhere]">
                {c.commissionReason}
              </div>
            )}
          </DetailItem>
          <DetailItem label="GST deduction">
            {c.gstApplicable ? formatRupees(c.gstAmount) : "Not applicable"}
            {c.gstApplicable && (c.gstRate !== null || c.gstBaseAmount !== null) && (
              <div className="text-muted text-[12px]">
                {c.gstRate !== null && <>Rate {c.gstRate}% </>}
                {c.gstBaseAmount !== null && <>on {formatRupees(c.gstBaseAmount)} </>}(recorded for
                reference)
              </div>
            )}
          </DetailItem>
          <DetailItem label="Total deductions">{formatRupees(c.totalDeductions)}</DetailItem>
        </dl>
        <h3 className="mb-1 text-[14px] font-semibold">Government fees</h3>
        {c.governmentFees.length === 0 ? (
          <p className="text-muted mb-4 text-[13px]">None</p>
        ) : (
          <TableContainer>
            <Table cards>
              <caption className="sr-only">Government fees</caption>
              <THead>
                <tr>
                  <Th>Description</Th>
                  <Th className="hidden sm:table-cell">Reference</Th>
                  <Th className="text-right">Amount</Th>
                </tr>
              </THead>
              <TBody>
                {c.governmentFees.map((f) => (
                  <Tr key={f.id}>
                    <Td className="[overflow-wrap:anywhere]">{f.description}</Td>
                    <Td label="Reference" className="hidden [overflow-wrap:anywhere] sm:table-cell">
                      {f.reference ?? "—"}
                    </Td>
                    <Td label="Amount" className="text-right whitespace-nowrap tabular-nums">
                      {formatRupees(f.amount)}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
        <h3 className="mt-4 mb-1 text-[14px] font-semibold">Other deductions</h3>
        {c.otherDeductions.length === 0 ? (
          <p className="text-muted text-[13px]">None</p>
        ) : (
          <TableContainer>
            <Table cards>
              <caption className="sr-only">Other deductions</caption>
              <THead>
                <tr>
                  <Th>Reason</Th>
                  <Th className="text-right">Amount</Th>
                </tr>
              </THead>
              <TBody>
                {c.otherDeductions.map((o) => (
                  <Tr key={o.id}>
                    <Td className="[overflow-wrap:anywhere]">{o.reason}</Td>
                    <Td label="Amount" className="text-right whitespace-nowrap tabular-nums">
                      {formatRupees(o.amount)}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
        <p className="text-muted mt-4 text-[12px]">
          Refund = amount paid − commission − GST − government fees − other deductions. The refund
          is paid, in parts, only after Cancel &amp; Release (see Refund below once completed).
        </p>
      </Card>
      <Card>
        <CardHeader title="History" />
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <DetailItem label="Opened">
            {formatDate(c.initiatedAt)}
            <div className="text-muted text-[12px]">{c.initiatedByName ?? "—"}</div>
          </DetailItem>
          <DetailItem label="Approved">
            {c.approvedAt ? formatDate(c.approvedAt) : "—"}
            {c.approvedAt && (
              <div className="text-muted text-[12px]">{c.approvedByName ?? "—"}</div>
            )}
            {c.approvalRemark && (
              <div className="text-muted text-[12px] [overflow-wrap:anywhere]">
                {c.approvalRemark}
              </div>
            )}
          </DetailItem>
          <DetailItem label="Cancel & Release">
            {c.executedAt ? formatDate(c.executedAt) : "—"}
            {c.executedAt && (
              <div className="text-muted text-[12px]">{c.executedByName ?? "—"}</div>
            )}
          </DetailItem>
          <DetailItem label="Withdrawn">
            {c.withdrawnAt ? formatDate(c.withdrawnAt) : "—"}
            {c.withdrawnAt && (
              <div className="text-muted text-[12px]">{c.withdrawnByName ?? "—"}</div>
            )}
            {c.withdrawnReason && (
              <div className="text-muted text-[12px] [overflow-wrap:anywhere]">
                {c.withdrawnReason}
              </div>
            )}
          </DetailItem>
        </dl>
      </Card>
      {c.state === "completed" && refund && (
        <RefundPayments caseId={c.id} refund={refund} canRefund={canRefund} />
      )}
      {error && !dialog && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Link href="/cancellations" className={buttonVariants({ variant: "outline" })}>
          Back to Cancellations
        </Link>
        {canAct && c.state === "awaiting_approval" && (
          <Button onClick={() => setDialog("approve")}>Approve</Button>
        )}
        {canAct && c.state === "approved" && (
          <Button
            variant="danger"
            onClick={() => setDialog("execute")}
            disabled={blocked}
            title={
              blocked
                ? "Blocked until the online payment is confirmed, failed or reconciled"
                : undefined
            }
          >
            Cancel &amp; Release
          </Button>
        )}
        {canAct && live && (
          <Button variant="outline" onClick={() => setDialog("withdraw")}>
            Withdraw
          </Button>
        )}
      </div>

      <Dialog
        open={dialog === "approve"}
        onClose={close}
        title="Approve this cancellation?"
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              loading={busy}
              disabled={approveRemarkError(text) !== null}
              onClick={() => run("approve", { remark: text.trim() || null })}
            >
              Confirm approval
            </Button>
          </>
        }
      >
        {error && (
          <Alert tone="error" className="mb-3">
            {error}
          </Alert>
        )}
        <p className="text-muted mb-3 text-[14px]">
          This approves the cancellation and the calculated refund of{" "}
          {c.refundAmount === null ? "—" : formatRupees(c.refundAmount)}.{" "}
          <strong>The booking is not cancelled and the plot is not released by this action.</strong>{" "}
          That happens only when you press Cancel &amp; Release.
        </p>
        <Field
          label="Remark (optional)"
          htmlFor="cd-approve-remark"
          error={fieldErr.remark?.[0] ?? approveRemarkError(text) ?? undefined}
        >
          <Textarea
            id="cd-approve-remark"
            value={text}
            maxLength={CANCEL_LIMITS.approveRemark}
            onChange={(e) => setText(e.target.value)}
            disabled={busy}
          />
        </Field>
      </Dialog>
      <Dialog
        open={dialog === "withdraw"}
        onClose={close}
        title="Withdraw this case?"
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Keep case
            </Button>
            <Button
              variant="danger"
              loading={busy}
              disabled={withdrawReasonError(text) !== null}
              onClick={() => run("withdraw", { reason: text.trim() })}
            >
              Withdraw case
            </Button>
          </>
        }
      >
        {error && (
          <Alert tone="error" className="mb-3">
            {error}
          </Alert>
        )}
        <p className="text-muted mb-3 text-[14px]">
          The case is closed for good. Nothing is cancelled, and a new case can be opened for the
          booking.
        </p>
        <Field
          label="Reason (required)"
          htmlFor="cd-withdraw-reason"
          error={
            fieldErr.reason?.[0] ?? (textTouched ? (withdrawReasonError(text) ?? undefined) : undefined)
          }
        >
          <Textarea
            id="cd-withdraw-reason"
            value={text}
            maxLength={CANCEL_LIMITS.withdrawReason}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => setTextTouched(true)}
            disabled={busy}
          />
        </Field>
      </Dialog>
      <ConfirmDialog
        open={dialog === "execute"}
        onClose={close}
        onConfirm={() => run("execute", {})}
        title="Cancel & Release?"
        confirmLabel="Cancel booking and release plot"
        danger
        loading={busy}
      >
        {error && (
          <Alert tone="error" className="mb-3">
            {error}
          </Alert>
        )}
        <p className="text-[14px]">
          The booking becomes <strong>Cancelled</strong> and the plot becomes{" "}
          <strong>Available</strong> immediately, in one step. This cannot be undone. No refund is
          paid by this action.
        </p>
      </ConfirmDialog>
    </div>
  );
}
