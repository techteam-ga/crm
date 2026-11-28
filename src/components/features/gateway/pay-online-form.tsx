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
import { formatRupees } from "@/lib/format";
import { amountError, instalmentOptionLabel } from "@/lib/finance-form-rules";
import { sanitizeMoney } from "@/lib/validators";
import { REVIEW_REASON_LABEL, type CheckoutInfo, type GatewayTransactionView } from "@/lib/gateway";
import { type BookingOption, type PaymentOption } from "@/lib/payments";
import {
  invalidateEmiSchedule,
  useOpenInstalments,
} from "@/components/features/payments/use-open-instalments";

type Phase =
  | { kind: "form" }
  | { kind: "checkout"; co: CheckoutInfo }
  | { kind: "processing"; co: CheckoutInfo }
  | { kind: "result"; co: CheckoutInfo; tx: GatewayTransactionView };

/**
 * Pay Online (FR-PGW-001). TEMPORARY constraints (open decisions, see the 3E plan): started by staff with the same permission as a manual
 * payment; no gateway fee is added (OI-14); no price / outstanding balance exists (CD-2). The browser's checkout response is only a HINT:
 * "Processing" never means paid. Success is shown only after the SERVER reports the transaction as success.
 * With the FAKE gateway (local development) the checkout is simulated by buttons; the real checkout arrives with the real adapter (3E-E).
 */
export function PayOnlineForm({
  bookings,
  types,
  modes,
  initialBookingId,
}: {
  bookings: BookingOption[];
  types: PaymentOption[];
  modes: PaymentOption[];
  initialBookingId?: string;
}) {
  const [bookingId, setBookingId] = useState(
    bookings.some((b) => b.id === initialBookingId) ? (initialBookingId as string) : "",
  );
  const [instalmentId, setInstalmentId] = useState("");
  const [typeId, setTypeId] = useState("");
  const [modeId, setModeId] = useState("");
  const [amount, setAmount] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [deliverWebhook, setDeliverWebhook] = useState(true);
  // One key per distinct set of details (safe retry of the same submission; a changed detail starts a new order).
  const sent = useRef<{ fingerprint: string; key: string } | null>(null);

  const {
    instalments,
    error: instalmentError,
    retry: retryInstalments,
  } = useOpenInstalments(bookingId);

  const instalment = instalments.find((i) => i.id === instalmentId);
  const booking = bookings.find((b) => b.id === bookingId);
  const configured = types.length > 0 && modes.length > 0;
  const amountOk = amount.trim() !== "" && amountError(amount) === null;
  const overRemaining = !!instalment && amountOk && Number(amount) > instalment.remainingAmount;
  const ready = configured && !!booking && !!typeId && !!modeId && amountOk && !overRemaining;

  async function start(e: FormEvent) {
    e.preventDefault();
    if (!ready || !booking || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    const fingerprint = JSON.stringify([
      booking.id,
      instalment?.id ?? null,
      typeId,
      modeId,
      amount.trim(),
    ]);
    if (!sent.current || sent.current.fingerprint !== fingerprint)
      sent.current = { fingerprint, key: crypto.randomUUID() };
    try {
      const co = await api<CheckoutInfo>("/pg/orders", {
        body: {
          bookingId: booking.id,
          customerId: booking.customerId,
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

  async function readStatus(co: CheckoutInfo) {
    // a gateway outcome may have posted a payment against an instalment: the cached schedule is stale
    if (bookingId) invalidateEmiSchedule(bookingId);
    return api<GatewayTransactionView>(`/pg/transactions/${co.transactionId}`);
  }

  /** The FAKE checkout: the payer does something, the browser hands the response to the server (informational), the server decides. */
  async function drive(co: CheckoutInfo, scenario: "pay" | "authorize" | "fail") {
    setPhase({ kind: "processing", co });
    setError(null);
    try {
      const r = await api<{ orderId: string; paymentId: string; signature: string }>(
        "/pg/dev/fake",
        {
          body: {
            orderId: co.orderId,
            scenario,
            deliverWebhook: deliverWebhook && scenario !== "authorize",
          },
        },
      );
      await api("/pg/callback", {
        body: { orderId: r.orderId, paymentId: r.paymentId, signature: r.signature },
      });
      setPhase({ kind: "result", co, tx: await readStatus(co) });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not reach the server.");
      try {
        setPhase({ kind: "result", co, tx: await readStatus(co) });
      } catch {
        setPhase({ kind: "checkout", co });
      }
    }
  }

  if (bookings.length === 0)
    return (
      <Card className="p-0">
        <EmptyState
          title="No confirmed bookings"
          description="Online payments are made against a confirmed (booked) booking."
        />
      </Card>
    );

  if (phase.kind === "form")
    return (
      <form onSubmit={start} noValidate>
        <Card className="max-w-3xl space-y-4">
          <CardHeader
            title="Online payment details"
            description="Test mode. No payment exists until the server has confirmed it with the gateway."
            className="mb-0"
          />
          {!configured && (
            <Alert tone="warning">
              <strong>Payment types and modes are not configured yet.</strong> Starting an online
              payment is disabled until an administrator adds them under Masters.
            </Alert>
          )}
          {error && <Alert tone="error">{error}</Alert>}
          <Field label="Booking" htmlFor="po-booking" error={fields.bookingId?.[0]}>
            <Select
              id="po-booking"
              value={bookingId}
              onChange={(e) => setBookingId(e.target.value)}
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
          {instalmentError && (
            <Alert tone="warning">
              {instalmentError}{" "}
              <Button type="button" size="sm" variant="outline" onClick={retryInstalments}>
                Retry
              </Button>
            </Alert>
          )}
          {instalments.length > 0 && (
            <Field
              label="Apply to EMI instalment (optional)"
              htmlFor="po-instalment"
              hint="Choose an instalment to allocate the payment to it. Nothing is allocated automatically."
              error={
                overRemaining ? "The amount is more than this instalment still needs." : undefined
              }
            >
              <Select
                id="po-instalment"
                value={instalmentId}
                onChange={(e) => setInstalmentId(e.target.value)}
                disabled={busy}
              >
                <option value="">Not an instalment payment</option>
                {instalments.map((i) => (
                  <option key={i.id} value={i.id}>
                    {instalmentOptionLabel(i)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Payment type" htmlFor="po-type" error={fields.paymentTypeId?.[0]}>
              <Select
                id="po-type"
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
            <Field label="Payment mode" htmlFor="po-mode" error={fields.paymentModeId?.[0]}>
              <Select
                id="po-mode"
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
            htmlFor="po-amount"
            hint="Above 0, at most 2 decimal places. No gateway fee is added to this amount."
            error={
              fields.amount?.[0] ??
              (amountTouched ? (amountError(amount) ?? undefined) : undefined)
            }
          >
            <Input
              id="po-amount"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              maxLength={15}
              placeholder="0.00"
              onChange={(e) => setAmount(sanitizeMoney(e.target.value))}
              onBlur={() => setAmountTouched(true)}
              disabled={busy}
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" loading={busy} disabled={!ready}>
              Continue to checkout
            </Button>
          </div>
        </Card>
      </form>
    );

  const co = phase.co;
  if (phase.kind === "checkout")
    return (
      <Card className="max-w-3xl space-y-4" data-testid="checkout">
        <CardHeader
          title="Checkout"
          description={`Order for ${formatRupees(co.amountPaise / 100)}`}
          className="mb-0"
        />
        {error && <Alert tone="error">{error}</Alert>}
        {co.fake ? (
          <>
            <Alert tone="info">
              <strong>Fake gateway (local development).</strong> No real payment and no network
              call. Choose what the payer does:
            </Alert>
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={deliverWebhook}
                onChange={(e) => setDeliverWebhook(e.target.checked)}
              />
              Also deliver the gateway&apos;s signed webhook
            </label>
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
      <Card className="max-w-3xl" data-testid="processing" role="status" aria-live="polite">
        <CardHeader
          title="Processing"
          description="Waiting for the server to confirm the payment with the gateway. This is not a payment yet."
          className="mb-0"
        />
      </Card>
    );

  const tx = phase.tx;
  return (
    <Card className="max-w-3xl space-y-4" data-testid="result">
      {tx.status === "success" && (
        <Alert tone="success">
          <strong>Payment recorded.</strong> {formatRupees(tx.amount)} was confirmed by the server
          and recorded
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
          No payment was recorded. How this is settled has not been decided yet.
        </Alert>
      )}
      {tx.status === "created" && (
        <Alert tone="info">The order exists but no payment has been reported yet.</Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Link href={`/online-payments/${tx.id}`} className={buttonVariants()}>
          View online payment
        </Link>
        {tx.paymentId && (
          <Link
            href={`/payments/${tx.paymentId}`}
            className={buttonVariants({ variant: "outline" })}
          >
            View payment
          </Link>
        )}
        {(tx.status === "failed" || tx.status === "pending" || tx.status === "created") && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setPhase({ kind: "checkout", co })}
          >
            Try again
          </Button>
        )}
        {tx.status === "pending" && (
          <Button
            type="button"
            variant="outline"
            onClick={async () => setPhase({ kind: "result", co, tx: await readStatus(co) })}
          >
            Check again
          </Button>
        )}
      </div>
    </Card>
  );
}
