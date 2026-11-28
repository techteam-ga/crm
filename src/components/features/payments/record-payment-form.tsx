"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Select,
  ValidatedField,
  allValid,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { amountError, instalmentOptionLabel } from "@/lib/finance-form-rules";
import { isNotFuture, sanitizeMoney } from "@/lib/validators";
import { type BookingOption, type PaymentOption } from "@/lib/payments";
import { invalidateEmiSchedule, useOpenInstalments } from "./use-open-instalments";

/**
 * Record Payment (P15 / FR-ACC-007). One request to POST /payments: the server writes the payment AND its ledger entry in a single
 * database transaction. Duplicate protection does not rely on the button: every submission carries a request key, so a retry of
 * the SAME details (double-click, lost response, reload-and-resubmit of the same form) can never create a second payment. Changing
 * any detail starts a new request. No total price, balance or overpayment check exists (CD-2, CD-10).
 */
export function RecordPaymentForm({
  bookings,
  types,
  modes,
  initialBookingId,
  initialInstalmentId,
  today,
}: {
  bookings: BookingOption[];
  types: PaymentOption[];
  modes: PaymentOption[];
  initialBookingId?: string;
  /** Pre-selects an EMI instalment (link from the booking's EMI section). */
  initialInstalmentId?: string;
  today: string;
}) {
  const router = useRouter();
  const [bookingId, setBookingId] = useState(
    bookings.some((b) => b.id === initialBookingId) ? (initialBookingId as string) : "",
  );
  const [instalmentId, setInstalmentId] = useState(initialInstalmentId ?? "");
  const [typeId, setTypeId] = useState("");
  const [modeId, setModeId] = useState("");
  const [amount, setAmount] = useState("");
  const [amountTouched, setAmountTouched] = useState(false);
  const [txnRef, setTxnRef] = useState("");
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  // One key per distinct set of details: same details => same key (safe retry); different details => new key.
  const sent = useRef<{ fingerprint: string; key: string } | null>(null);

  // Instalments of the chosen booking (only if the viewer may see EMI data; otherwise the payment is simply not an instalment payment).
  const {
    instalments,
    error: instalmentError,
    retry: retryInstalments,
  } = useOpenInstalments(bookingId);
  const instalment = instalments.find((i) => i.id === instalmentId);
  const booking = bookings.find((b) => b.id === bookingId);
  const configured = types.length > 0 && modes.length > 0;
  const amountOk = amount.trim() !== "" && amountError(amount) === null;
  // client hint only (the database is the authority): a payment cannot exceed what the chosen instalment still needs
  const overRemaining = !!instalment && amountOk && Number(amount) > instalment.remainingAmount;
  const utrOk = allValid([["utr", txnRef]]);
  // same rule as pastOrTodayDate on the server: a real date, today (India time) or earlier
  const dateMsg = !date
    ? "Enter the payment date."
    : isNotFuture(date, today)
      ? null
      : "The date cannot be in the future.";
  const ready =
    configured &&
    !!booking &&
    !!typeId &&
    !!modeId &&
    amountOk &&
    dateMsg === null &&
    !overRemaining &&
    utrOk;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || !booking || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    const ref = txnRef.trim() || null;
    const fingerprint = JSON.stringify([
      booking.id,
      instalment?.id ?? null,
      typeId,
      modeId,
      amount.trim(),
      ref,
      date,
    ]);
    if (!sent.current || sent.current.fingerprint !== fingerprint)
      sent.current = { fingerprint, key: crypto.randomUUID() };
    try {
      const r = await api<{ id: string; replayed: boolean }>("/payments", {
        body: {
          bookingId: booking.id,
          customerId: booking.customerId,
          amount: Number(amount.trim()),
          paymentTypeId: typeId,
          paymentModeId: modeId,
          txnRef: ref,
          paymentDate: date,
          idempotencyKey: sent.current.key,
          instalmentId: instalment?.id ?? null,
        },
      });
      invalidateEmiSchedule(booking.id);
      router.push(`/payments/${r.id}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else
        setError(
          "Could not reach the server. It is safe to try again: the same details will not be recorded twice.",
        );
      setBusy(false);
    }
  }

  if (bookings.length === 0)
    return (
      <Card className="p-0">
        <EmptyState
          title="No confirmed bookings"
          description="Payments are recorded against a confirmed (booked) booking. Confirm a reservation first."
        />
      </Card>
    );

  return (
    <form onSubmit={submit} noValidate>
      <Card className="max-w-3xl space-y-4">
        <CardHeader
          title="Payment details"
          description="Manual entry. A ledger entry is created together with the payment."
          className="mb-0"
        />
        {!configured && (
          <Alert tone="warning">
            <strong>Payment types and modes are not configured yet.</strong> Recording is disabled
            until an administrator adds them under Masters.
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Booking" htmlFor="rp-booking" error={fields.bookingId?.[0]}>
          <Select
            id="rp-booking"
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
            htmlFor="rp-instalment"
            hint="Choose an instalment to allocate this payment to it. Nothing is allocated automatically."
            error={
              overRemaining ? "The amount is more than this instalment still needs." : undefined
            }
          >
            <Select
              id="rp-instalment"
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
          <Field label="Payment type" htmlFor="rp-type" error={fields.paymentTypeId?.[0]}>
            <Select
              id="rp-type"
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
          <Field label="Payment mode" htmlFor="rp-mode" error={fields.paymentModeId?.[0]}>
            <Select
              id="rp-mode"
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
          <Field
            label="Amount (₹)"
            htmlFor="rp-amount"
            hint="Above 0, at most 2 decimal places. It is never rounded."
            error={
              fields.amount?.[0] ??
              (amountTouched ? (amountError(amount) ?? undefined) : undefined)
            }
          >
            <Input
              id="rp-amount"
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
          <Field
            label="Payment date"
            htmlFor="rp-date"
            hint="The day the money was received: today or earlier."
            error={fields.paymentDate?.[0] ?? dateMsg ?? undefined}
          >
            <Input
              id="rp-date"
              type="date"
              max={today}
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={busy}
            />
          </Field>
        </div>
        <ValidatedField
          kind="utr"
          id="rp-ref"
          label="UTR / Transaction reference (optional)"
          hint="UPI / IMPS / NEFT / RTGS reference: 12-22 letters or digits, no spaces or symbols."
          value={txnRef}
          onChange={setTxnRef}
          serverError={fields.txnRef?.[0]}
          disabled={busy}
        />
        <div className="flex justify-end">
          <Button type="submit" loading={busy} disabled={!ready}>
            Save Payment
          </Button>
        </div>
      </Card>
    </form>
  );
}
