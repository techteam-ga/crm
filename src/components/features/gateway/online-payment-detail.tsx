"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, buttonVariants, Card, CardHeader, DetailItem, Field, Input } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { formatDate, formatRupees } from "@/lib/format";
import { REVIEW_REASON_LABEL, type GatewayTransactionView } from "@/lib/gateway";
import { GatewayStatusBadge } from "./gateway-status";

/**
 * One gateway transaction (reconciliation view). Shows ONLY identifiers and status: never a key, secret, signature or raw payload.
 * "Needs review" explains why a captured payment could not be recorded; the SRS defines no resolution, so none is offered here.
 */
export function OnlinePaymentDetail({
  t,
  canRecheck,
  reconciliation = null,
}: {
  t: GatewayTransactionView;
  /** Holds the existing special action payment.reconcile. */
  canRecheck: boolean;
  /** FR-PGW-005: the note Accounts recorded after comparing this payment with the gateway settlement. */
  reconciliation?: { note: string; reconciledAt: string; reconciledByName: string | null; statusAtTime: string } | null;
}) {
  const [note, setNote] = useState("");
  const [reconBusy, setReconBusy] = useState(false);
  const [reconError, setReconError] = useState<string | null>(null);
  async function reconcile() {
    setReconBusy(true);
    setReconError(null);
    try {
      await api(`/pg/transactions/${t.id}/reconcile`, { body: { note } });
      router.refresh();
    } catch (e) {
      setReconError(e instanceof ApiError ? e.message : "Could not reach the server.");
    } finally {
      setReconBusy(false);
    }
  }
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const open = t.status === "created" || t.status === "pending" || t.status === "failed";

  async function recheck() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ status: string; changed: boolean }>(
        `/pg/transactions/${t.id}/recheck`,
        { body: {} },
      );
      setMsg({
        tone: "info",
        text: r.changed
          ? `Status updated to ${r.status.replace("_", " ")}.`
          : "No change: the gateway reports nothing new.",
      });
      router.refresh();
    } catch (e) {
      setMsg({
        tone: "error",
        text: e instanceof ApiError ? e.message : "Could not reach the server.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-muted text-[13px]">Amount of the order</div>
          <div className="text-kpi tabular-nums">{formatRupees(t.amount)}</div>
        </div>
        <GatewayStatusBadge status={t.status} />
      </Card>
      {t.status === "needs_review" && (
        <Alert tone="warning">
          <strong>Needs review.</strong>{" "}
          {t.reviewReason
            ? REVIEW_REASON_LABEL[t.reviewReason]
            : "The payment could not be recorded."}{" "}
          No payment, ledger entry, receipt or allocation was created. How such a case is settled
          has not been decided yet.
        </Alert>
      )}
      {t.status === "pending" && (
        <Alert tone="info">
          Waiting for the gateway to confirm. This is <strong>not yet a payment</strong>: nothing is
          recorded until the payment is confirmed by the server.
        </Alert>
      )}
      {t.status === "failed" && (
        <Alert tone="error">
          The gateway reported a failed attempt{t.failureCode ? ` (${t.failureCode})` : ""}. No
          payment was recorded.
        </Alert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Online payment" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Customer">{t.customerName ?? "—"}</DetailItem>
            <DetailItem label="Booking">
              <Link href={`/bookings/${t.bookingId}`} className="text-primary hover:underline">
                {[t.projectName, t.plotNo && `Plot ${t.plotNo}`].filter(Boolean).join(" · ") ||
                  "Booking"}
              </Link>
            </DetailItem>
            <DetailItem label="Applies to">
              {t.instalmentSeq !== null
                ? `EMI instalment No. ${t.instalmentSeq}`
                : "Booking payment (no instalment)"}
            </DetailItem>
            <DetailItem label="Created">{formatDate(t.createdAt)}</DetailItem>
            <DetailItem label="Mode">{t.mode === "test" ? "Test" : "Live"}</DetailItem>
            <DetailItem label="Confirmed by">
              {t.verifiedVia === "webhook"
                ? "Gateway webhook"
                : t.verifiedVia === "server_fetch"
                  ? "Server check"
                  : "—"}
            </DetailItem>
          </dl>
        </Card>
        <Card>
          <CardHeader
            title="Gateway references"
            description="Identifiers only. No keys, signatures or payloads are stored or shown."
          />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Gateway order">{t.gatewayOrderId ?? "—"}</DetailItem>
            <DetailItem label="Gateway payment">{t.gatewayPaymentId ?? "—"}</DetailItem>
            <DetailItem label="Recorded payment">
              {t.paymentId ? (
                <Link href={`/payments/${t.paymentId}`} className="text-primary hover:underline">
                  View payment
                </Link>
              ) : (
                "None"
              )}
            </DetailItem>
            <DetailItem label="Receipt">
              {t.receiptId ? (
                <Link href={`/receipts/${t.receiptId}`} className="text-primary hover:underline">
                  {t.receiptNo}
                </Link>
              ) : (
                "None"
              )}
            </DetailItem>
          </dl>
        </Card>
      </div>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {t.status !== "created" && (
        <Card className="space-y-3" data-testid="reconcile-card">
          <CardHeader
            title="Reconciliation"
            description="Record that this payment was compared with the gateway settlement. It changes no status and posts no money."
            className="mb-0"
          />
          {reconciliation ? (
            <Alert tone="success" data-testid="reconciled-note">
              <strong>Reconciled</strong> on {formatDate(reconciliation.reconciledAt)}
              {reconciliation.reconciledByName ? ` by ${reconciliation.reconciledByName}` : ""} (status then:{" "}
              {reconciliation.statusAtTime.replace("_", " ")}). Note: {reconciliation.note}
            </Alert>
          ) : canRecheck ? (
            <div className="space-y-2">
              {reconError && <Alert tone="error">{reconError}</Alert>}
              <Field label="Reconciliation note" htmlFor="recon-note">
                <Input
                  id="recon-note"
                  value={note}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Matches settlement of 12 Oct"
                />
              </Field>
              <Button
                type="button"
                onClick={reconcile}
                loading={reconBusy}
                disabled={note.trim().length < 3}
                data-testid="reconcile-submit"
              >
                Mark reconciled
              </Button>
            </div>
          ) : (
            <p className="text-muted text-[13px]">Not reconciled yet.</p>
          )}
        </Card>
      )}
      <div className="flex flex-wrap gap-2">
        <Link href="/online-payments" className={buttonVariants({ variant: "outline" })}>
          Back to Online Payments
        </Link>
        {canRecheck && open && t.gatewayOrderId && (
          <Button type="button" onClick={recheck} loading={busy}>
            Re-check Status
          </Button>
        )}
      </div>
    </div>
  );
}
