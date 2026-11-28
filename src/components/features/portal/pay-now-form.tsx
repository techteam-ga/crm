"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Select,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { formatDay, formatRupees } from "@/lib/format";
import {
  REVIEW_REASON_LABEL,
  type CheckoutInfo,
  type GatewayTransactionView,
} from "@/lib/gateway";
import { isValidMoneyText } from "@/lib/payments";
import type { PayBookingOption, PayOption } from "@/lib/portal";

type Phase =
  | { kind: "form" }
  | { kind: "checkout"; co: CheckoutInfo }
  | { kind: "processing"; co: CheckoutInfo }
  | { kind: "result"; co: CheckoutInfo; tx: GatewayTransactionView };

/**
 * Customer Pay Now (FR-PGW-002, BRD 8.3). The customer is derived by the server from the login: this form never sends a customer id. Test mode with the
 * FAKE gateway only (no Razorpay call). "Processing" never means paid: success is shown only after the SERVER reports the transaction as success.
 */
export function PayNowForm({
  bookings,
  types,
  modes,
  initialBookingId,
  initialInstalmentId,
}: {
  bookings: PayBookingOption[];
  types: PayOption[];
  modes: PayOption[];
  initialBookingId?: string;
  initialInstalmentId?: string;
}) {
  const startBooking = bookings.find((b) => b.id === initialBookingId);
  const startInstalment = startBooking?.instalments.find((i) => i.id === initialInstalmentId);
  const [bookingId, setBookingId] = useState(startBooking?.id ?? "");
  const [instalmentId, setInstalmentId] = useState(startInstalment?.id ?? "");
  const [typeId, setTypeId] = useState(types.length === 1 ? types[0].id : "");
  const [modeId, setModeId] = useState(modes.length === 1 ? modes[0].id : "");
  const [amount, setAmount] = useState(
    startInstalment ? String(startInstalment.remainingAmount) : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const sent = useRef<{ fingerprint: string; key: string } | null>(null);

  const booking = bookings.find((b) => b.id === bookingId);
  const instalment = booking?.instalments.find((i) => i.id === instalmentId);
  const configured = types.length > 0 && modes.length > 0;
  const amountOk = isValidMoneyText(amount.trim()) && Number(amount) > 0;
  const over = !!instalment && amountOk && Number(amount) > instalment.remainingAmount;
  const ready = configured && !!booking && !!typeId && !!modeId && amountOk && !over;

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!ready || !booking || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    const fingerprint = JSON.stringify([booking.id, instalment?.id ?? null, typeId, modeId, amount.trim()]);
    if (!sent.current || sent.current.fingerprint !== fingerprint)
      sent.current = { fingerprint, key: crypto.randomUUID() };
    try {
      const co = await api<CheckoutInfo>("/me/pay/orders", {
        body: {
          bookingId: booking.id,
          amount: Number(amount.trim()),
          paymentTypeId: typeId,
          paymentModeId: modeId,
          instalmentId: instalment?.id ?? null,
          idempotencyKey: sent.current.key,
        },
      });
      setPhase({ kind: "checkout", co });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else
        setError(
          "Could not reach the server. It is safe to try again: the same details will not create a second order.",
        );
    } finally {
      setBusy(false);
    }
  }

  async function drive(co: CheckoutInfo, scenario: "pay" | "authorize" | "fail") {
    setPhase({ kind: "processing", co });
    setError(null);
    try {
      const tx = await api<GatewayTransactionView>("/me/pay/checkout", {
        body: { orderId: co.orderId, scenario },
      });
      setPhase({ kind: "result", co, tx });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach the server.");
      try {
        setPhase({
          kind: "result",
          co,
          tx: await api<GatewayTransactionView>(`/me/pay/transactions/${co.transactionId}`),
        });
      } catch {
        setPhase({ kind: "checkout", co });
      }
    }
  }

  if (bookings.length === 0)
    return (
      <Card className="p-0">
        <EmptyState
          title="Nothing to pay online"
          description="Online payments are made against a confirmed booking."
        />
      </Card>
    );

  if (phase.kind === "form")
    return (
      <form onSubmit={start} noValidate data-testid="pay-now-form">
        <Card className="max-w-2xl space-y-4">
          <CardHeader
            title="Pay online"
            description="Test mode. A payment is recorded only after the server has confirmed it with the gateway."
            className="mb-0"
          />
          {!configured && (
            <Alert tone="warning">
              <strong>Online payment is not ready yet.</strong> Payment types and modes have not
              been set up. Please contact the office.
            </Alert>
          )}
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Booking" htmlFor="pn-booking" error={fields.bookingId?.[0]}>
            <Select
              id="pn-booking"
              value={bookingId}
              onChange={(e) => {
                setBookingId(e.target.value);
                setInstalmentId("");
              }}
              disabled={busy}
            >
              <option value="">Select a booking…</option>
              {bookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </Select>
          </Field>
          {booking && booking.instalments.length > 0 && (
            <Field
              label="EMI instalment (optional)"
              htmlFor="pn-instalment"
              hint="Pick an instalment to apply the payment to it."
              error={over ? "The amount is more than this instalment still needs." : undefined}
            >
              <Select
                id="pn-instalment"
                value={instalmentId}
                onChange={(e) => {
                  setInstalmentId(e.target.value);
                  const i = booking.instalments.find((x) => x.id === e.target.value);
                  if (i) setAmount(String(i.remainingAmount));
                }}
                disabled={busy}
              >
                <option value="">Not an instalment payment</option>
                {booking.instalments.map((i) => (
                  <option key={i.id} value={i.id}>
                    {`No. ${i.seq} · due ${formatDay(i.dueDate)} · ${formatRupees(i.remainingAmount)} due`}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Payment type" htmlFor="pn-type" error={fields.paymentTypeId?.[0]}>
              <Select
                id="pn-type"
                value={typeId}
                onChange={(e) => setTypeId(e.target.value)}
                disabled={!configured || busy}
              >
                <option value="">{configured ? "Select a type…" : "None configured"}</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Payment mode" htmlFor="pn-mode" error={fields.paymentModeId?.[0]}>
              <Select
                id="pn-mode"
                value={modeId}
                onChange={(e) => setModeId(e.target.value)}
                disabled={!configured || busy}
              >
                <option value="">{configured ? "Select a mode…" : "None configured"}</option>
                {modes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field
            label="Amount (₹)"
            htmlFor="pn-amount"
            hint="Above 0, at most 2 decimal places. No gateway fee is added."
            error={
              fields.amount?.[0] ??
              (amount !== "" && !amountOk
                ? "Enter an amount above 0 with at most 2 decimal places."
                : undefined)
            }
          >
            <Input
              id="pn-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={busy}
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" variant="gold" loading={busy} disabled={!ready}>
              Continue to checkout
            </Button>
          </div>
        </Card>
      </form>
    );

  const co = phase.co;
  if (phase.kind === "checkout")
    return (
      <Card className="max-w-2xl space-y-4" data-testid="checkout">
        <CardHeader
          title="Checkout"
          description={`Order for ${formatRupees(co.amountPaise / 100)}`}
          className="mb-0"
        />
        {error && <Alert tone="error">{error}</Alert>}
        {co.fake ? (
          <>
            <Alert tone="info">
              <strong>Test gateway.</strong> No real money moves and no real gateway is called.
              Choose what happens:
            </Alert>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => drive(co, "pay")}>
                Pay successfully
              </Button>
              <Button type="button" variant="outline" onClick={() => drive(co, "authorize")}>
                Leave pending
              </Button>
              <Button type="button" variant="outline" onClick={() => drive(co, "fail")}>
                Fail the payment
              </Button>
            </div>
          </>
        ) : (
          <Alert tone="warning">The real checkout is not available in this build.</Alert>
        )}
      </Card>
    );

  if (phase.kind === "processing")
    return (
      <Card className="max-w-2xl" data-testid="processing" role="status" aria-live="polite">
        <CardHeader
          title="Processing"
          description="Waiting for the server to confirm the payment. This is not a payment yet."
          className="mb-0"
        />
      </Card>
    );

  const tx = phase.tx;
  return (
    <Card className="max-w-2xl space-y-4" data-testid="result">
      {tx.status === "success" && (
        <Alert tone="success">
          <strong>Payment recorded.</strong> {formatRupees(tx.amount)} was confirmed
          {tx.receiptNo ? ` with receipt ${tx.receiptNo}` : ""}.
        </Alert>
      )}
      {tx.status === "pending" && (
        <Alert tone="info">
          <strong>Pending.</strong> The gateway has not confirmed the payment yet.{" "}
          <strong>Nothing is recorded</strong> until it does.
        </Alert>
      )}
      {tx.status === "failed" && (
        <Alert tone="error">
          <strong>Payment failed.</strong> No payment was recorded.
        </Alert>
      )}
      {tx.status === "needs_review" && (
        <Alert tone="warning">
          <strong>Needs review.</strong>{" "}
          {tx.reviewReason
            ? REVIEW_REASON_LABEL[tx.reviewReason]
            : "The payment could not be recorded."}{" "}
          No payment was recorded. The office will look into it.
        </Alert>
      )}
      {tx.status === "created" && (
        <Alert tone="info">The order exists but no payment has been reported yet.</Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        {tx.status === "success" && (
          <Link href="/my/receipts" className={buttonVariants()}>
            My receipts
          </Link>
        )}
        <Link href="/my/emi" className={buttonVariants({ variant: "outline" })}>
          My EMI status
        </Link>
        {(tx.status === "failed" || tx.status === "pending" || tx.status === "created") && (
          <Button type="button" variant="outline" onClick={() => setPhase({ kind: "checkout", co })}>
            Try again
          </Button>
        )}
        {tx.status === "pending" && (
          <Button
            type="button"
            variant="outline"
            onClick={async () =>
              setPhase({
                kind: "result",
                co,
                tx: await api<GatewayTransactionView>(`/me/pay/transactions/${co.transactionId}`),
              })
            }
          >
            Check again
          </Button>
        )}
      </div>
    </Card>
  );
}
