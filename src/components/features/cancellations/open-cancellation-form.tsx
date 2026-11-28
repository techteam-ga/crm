"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  CardHeader,
  Checkbox,
  EmptyState,
  Field,
  Input,
  SearchSelect,
  Select,
  Textarea,
  ValidatedField,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  CANCEL_LIMITS,
  openCaseErrors,
  openCasePayload,
  sanitizeAmount,
  sanitizeRate,
  type FeeRow,
  type OtherRow,
} from "@/lib/cancellation-form";
import type { CancellationBookingContext } from "@/lib/cancellations";
import { formatDate, formatRupees } from "@/lib/format";

/**
 * Open Cancellation (Super Admin). The case is CALCULATED BY THE SERVER from the posted payments and the deductions entered here; if the
 * deductions exceed the amount paid it is put on hold (manual review). Opening a case does NOT cancel the booking or release the plot.
 * GST: the Super Admin types the FINAL deduction (provisional, question Q5): no rate is built in and nothing is calculated.
 * Commission is typed in (manual until the Week-4 module). Opening a case records no refund payment: refund parts are recorded later, on a COMPLETED case (3D-D).
 * Inputs are sanitised as typed and checked with the same rules as the server (lib/cancellation-form); a field's message shows once it is left.
 */
export function OpenCancellationForm({
  bookings,
  context,
  initialRedApprovalId,
}: {
  bookings: { id: string; label: string; title?: string; hint?: string; keywords?: string }[];
  context: CancellationBookingContext | null;
  initialRedApprovalId?: string;
}) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [reason, setReason] = useState("");
  const [commission, setCommission] = useState("0");
  const [commissionReason, setCommissionReason] = useState("");
  const [gstOn, setGstOn] = useState(false);
  const [gstRate, setGstRate] = useState("");
  const [gstBase, setGstBase] = useState("");
  const [gstAmount, setGstAmount] = useState("0");
  const [fees, setFees] = useState<FeeRow[]>([]);
  const [others, setOthers] = useState<OtherRow[]>([]);
  const [redId, setRedId] = useState(
    context?.redApprovals.some((r) => r.id === initialRedApprovalId)
      ? (initialRedApprovalId as string)
      : "",
  );
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const sent = useRef<{ fingerprint: string; key: string } | null>(null);

  if (!context)
    return (
      <Card className="max-w-3xl space-y-4">
        <CardHeader
          title="Choose the booking"
          description="Only reserved or booked bookings can be cancelled."
          className="mb-0"
        />
        {bookings.length === 0 ? (
          <EmptyState
            title="No reserved or booked bookings"
            description="There is nothing to cancel."
          />
        ) : (
          <Field
            label="Booking"
            htmlFor="oc-booking"
            hint={`${bookings.length} booking${bookings.length === 1 ? "" : "s"}. Search by project, plot, customer name or phone.`}
          >
            <SearchSelect
              id="oc-booking"
              data-testid="oc-booking"
              placeholder="Search bookings…"
              emptyText="No booking matches this search"
              disabled={picking}
              options={bookings.map((b) => ({
                value: b.id,
                label: b.title ?? b.label,
                hint: b.hint,
                keywords: b.keywords,
              }))}
              onChange={(id) => {
                if (!id) return;
                setPicking(true);
                router.push(`/cancellations/new?booking=${id}`);
              }}
            />
          </Field>
        )}
      </Card>
    );

  if (context.openCaseId)
    return (
      <Card className="max-w-3xl space-y-3">
        <Alert tone="warning">
          This booking already has an open cancellation case. Open a new one only after that case is
          completed or withdrawn.
        </Alert>
        <div className="flex flex-wrap gap-2">
          <Link href={`/cancellations/${context.openCaseId}`} className={buttonVariants()}>
            View the open case
          </Link>
          <Link href="/cancellations/new" className={buttonVariants({ variant: "outline" })}>
            Choose another booking
          </Link>
        </div>
      </Card>
    );

  const input = {
    reason,
    commission,
    commissionReason,
    gstOn,
    gstRate,
    gstBase,
    gstAmount,
    fees,
    others,
    redId,
  };
  const errors = openCaseErrors(input);
  const valid = Object.keys(errors).length === 0;
  const touch = (k: string) => setTouched((t) => (t.has(k) ? t : new Set(t).add(k)));
  /** Server message first, else the local one once the field has been left. */
  const err = (k: string, serverKey = k) =>
    fields[serverKey]?.[0] ?? (touched.has(k) ? errors[k] : undefined);
  const setFee = (i: number, patch: Partial<FeeRow>) =>
    setFees(fees.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const setOther = (i: number, patch: Partial<OtherRow>) =>
    setOthers(others.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  // Removing a row shifts the indexes: forget the row-level "touched" flags so a message never jumps to another row.
  const untouchRows = (prefix: string) =>
    setTouched((t) => new Set([...t].filter((k) => !k.startsWith(prefix))));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!context || busy) return;
    if (!valid) {
      setTouched(new Set(Object.keys(errors)));
      return;
    }
    setBusy(true);
    setError(null);
    setFields({});
    const payload = openCasePayload(input, context.bookingId);
    const fingerprint = JSON.stringify(payload);
    if (!sent.current || sent.current.fingerprint !== fingerprint)
      sent.current = { fingerprint, key: crypto.randomUUID() };
    try {
      const r = await api<{ id: string }>("/cancellations", {
        body: { ...payload, idempotencyKey: sent.current.key },
      });
      router.push(`/cancellations/${r.id}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else
        setError(
          "Could not reach the server. It is safe to try again: the same details will not open a second case.",
        );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-4xl space-y-4">
      <Card>
        <CardHeader
          title="Booking"
          action={
            <Link
              href="/cancellations/new"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Change booking
            </Link>
          }
        />
        <dl className="grid gap-x-8 gap-y-3 text-[14px] sm:grid-cols-2">
          <div>
            <dt className="text-muted text-[13px]">Booking</dt>
            <dd>
              <Link
                href={`/bookings/${context.bookingId}`}
                className="text-primary hover:underline"
              >
                {[context.projectName, context.plotNo && `Plot ${context.plotNo}`]
                  .filter(Boolean)
                  .join(" · ") || "Booking"}
              </Link>{" "}
              · {context.status === "booked" ? "Booked" : "Reserved"}
            </dd>
          </div>
          <div>
            <dt className="text-muted text-[13px]">Customer</dt>
            <dd>{context.customerName ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-muted text-[13px]">Amount paid so far (posted payments)</dt>
            <dd className="tabular-nums" data-testid="amount-paid">
              {formatRupees(context.amountPaid)}{" "}
              <span className="text-muted text-[12px]">
                ({context.paymentCount} payment{context.paymentCount === 1 ? "" : "s"})
              </span>
            </dd>
          </div>
        </dl>
        <p className="text-muted mt-2 text-[12px]">
          The server recalculates the amount paid when you submit; this figure is for reference.
        </p>
        {context.gateway.inFlight > 0 && (
          <Alert tone="warning" className="mt-3">
            {context.gateway.inFlight} online payment
            {context.gateway.inFlight === 1 ? " is" : "s are"} in progress (created or pending). The
            case can be opened, but Cancel & Release stays blocked until{" "}
            {context.gateway.inFlight === 1 ? "it is" : "they are"} confirmed or failed.
          </Alert>
        )}
        {context.gateway.needsReview > 0 && (
          <Alert tone="warning" className="mt-3">
            {context.gateway.needsReview} online payment
            {context.gateway.needsReview === 1 ? "" : "s"} for this booking need review (reported by
            the gateway but not recorded). This is not resolved by cancelling.
          </Alert>
        )}
      </Card>
      {error && <Alert tone="error">{error}</Alert>}
      <Card className="space-y-4">
        <CardHeader title="Reason" className="mb-0" />
        <Field label="Reason for cancellation (required)" htmlFor="oc-reason" error={err("reason")}>
          <Textarea
            id="oc-reason"
            value={reason}
            maxLength={CANCEL_LIMITS.reason}
            onChange={(e) => setReason(e.target.value)}
            onBlur={() => touch("reason")}
            disabled={busy}
          />
        </Field>
        {context.redApprovals.length > 0 && (
          <Field
            label="Red EMI approval (optional)"
            htmlFor="oc-red"
            error={fields.redApprovalId?.[0]}
            hint="Links this case to an approved Red EMI case. The approval only authorises the cancellation; it does not cancel anything."
          >
            <Select
              id="oc-red"
              value={redId}
              onChange={(e) => setRedId(e.target.value)}
              disabled={busy}
            >
              <option value="">Not from a Red EMI case</option>
              {context.redApprovals.map((r) => (
                <option key={r.id} value={r.id}>
                  {[r.decidedAt ? `Approved ${formatDate(r.decidedAt)}` : "Approved", r.remark]
                    .filter(Boolean)
                    .join(" · ")}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </Card>
      <Card className="space-y-4">
        <CardHeader
          title="Commission deduction"
          description="Entered manually until the Commission module exists. Nothing is looked up."
          className="mb-0"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount (₹)" htmlFor="oc-comm" error={err("commissionAmount")}>
            <Input
              id="oc-comm"
              inputMode="decimal"
              autoComplete="off"
              maxLength={15}
              placeholder="0.00"
              value={commission}
              onChange={(e) => setCommission(sanitizeAmount(e.target.value))}
              onBlur={() => touch("commissionAmount")}
              disabled={busy}
            />
          </Field>
          <Field
            label="Reason (required if the amount is above 0)"
            htmlFor="oc-comm-reason"
            error={err("commissionReason")}
          >
            <Textarea
              id="oc-comm-reason"
              rows={2}
              value={commissionReason}
              maxLength={CANCEL_LIMITS.commissionReason}
              onChange={(e) => setCommissionReason(e.target.value)}
              onBlur={() => touch("commissionReason")}
              disabled={busy}
            />
          </Field>
        </div>
      </Card>
      <Card className="space-y-4">
        <CardHeader
          title="GST deduction"
          description="Where applicable. No rate is built in: type the final amount deducted."
          className="mb-0"
        />
        <label className="flex items-center gap-2 text-[14px]">
          <Checkbox
            id="oc-gst-on"
            checked={gstOn}
            onChange={(e) => setGstOn(e.target.checked)}
            disabled={busy}
          />{" "}
          GST is deducted in this case
        </label>
        {gstOn && (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label="Rate % (optional note)"
              htmlFor="oc-gst-rate"
              error={err("gstRate")}
              hint="0 to 100, up to 4 decimals. Not used in any calculation."
            >
              <Input
                id="oc-gst-rate"
                inputMode="decimal"
                autoComplete="off"
                maxLength={8}
                value={gstRate}
                onChange={(e) => setGstRate(sanitizeRate(e.target.value))}
                onBlur={() => touch("gstRate")}
                disabled={busy}
              />
            </Field>
            <Field
              label="Base amount ₹ (optional note)"
              htmlFor="oc-gst-base"
              error={err("gstBaseAmount")}
            >
              <Input
                id="oc-gst-base"
                inputMode="decimal"
                autoComplete="off"
                maxLength={15}
                placeholder="0.00"
                value={gstBase}
                onChange={(e) => setGstBase(sanitizeAmount(e.target.value))}
                onBlur={() => touch("gstBaseAmount")}
                disabled={busy}
              />
            </Field>
            <Field label="GST deduction ₹ (final)" htmlFor="oc-gst-amount" error={err("gstAmount")}>
              <Input
                id="oc-gst-amount"
                inputMode="decimal"
                autoComplete="off"
                maxLength={15}
                placeholder="0.00"
                value={gstAmount}
                onChange={(e) => setGstAmount(sanitizeAmount(e.target.value))}
                onBlur={() => touch("gstAmount")}
                disabled={busy}
              />
            </Field>
          </div>
        )}
      </Card>
      <Card className="space-y-3">
        <CardHeader
          title="Government fees"
          description="Add each fee separately: amount, description, and a supporting reference where applicable."
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setFees([...fees, { amount: "", description: "", reference: "" }])}
              disabled={busy || fees.length >= CANCEL_LIMITS.rows}
            >
              <Plus className="h-4 w-4" aria-hidden /> Add fee
            </Button>
          }
          className="mb-0"
        />
        {fields.governmentFees?.[0] && <Alert tone="error">{fields.governmentFees[0]}</Alert>}
        {fees.length === 0 && <p className="text-muted text-[13px]">No government fees.</p>}
        {fees.map((f, i) => (
          <div
            key={i}
            className="grid items-start gap-3 sm:grid-cols-[9rem_1fr_1fr_auto]"
            data-testid="fee-row"
          >
            <Field
              label={`Fee ${i + 1} amount (₹)`}
              htmlFor={`oc-fee-a-${i}`}
              error={err(`fee-${i}-amount`)}
            >
              <Input
                id={`oc-fee-a-${i}`}
                inputMode="decimal"
                autoComplete="off"
                maxLength={15}
                placeholder="0.00"
                value={f.amount}
                onChange={(e) => setFee(i, { amount: sanitizeAmount(e.target.value) })}
                onBlur={() => touch(`fee-${i}-amount`)}
                disabled={busy}
              />
            </Field>
            <Field
              label="Description (required)"
              htmlFor={`oc-fee-d-${i}`}
              error={err(`fee-${i}-description`)}
            >
              <Input
                id={`oc-fee-d-${i}`}
                value={f.description}
                maxLength={CANCEL_LIMITS.feeDescription}
                onChange={(e) => setFee(i, { description: e.target.value })}
                onBlur={() => touch(`fee-${i}-description`)}
                disabled={busy}
              />
            </Field>
            <ValidatedField
              kind="bankRef"
              id={`oc-fee-r-${i}`}
              label="Reference (optional)"
              value={f.reference}
              onChange={(reference) => setFee(i, { reference })}
              disabled={busy}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="sm:mt-7"
              aria-label={`Remove fee ${i + 1}`}
              onClick={() => {
                setFees(fees.filter((_, j) => j !== i));
                untouchRows("fee-");
              }}
              disabled={busy}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        ))}
      </Card>
      <Card className="space-y-3">
        <CardHeader
          title="Other deductions"
          description="Each needs an amount and a reason."
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setOthers([...others, { amount: "", reason: "" }])}
              disabled={busy || others.length >= CANCEL_LIMITS.rows}
            >
              <Plus className="h-4 w-4" aria-hidden /> Add deduction
            </Button>
          }
          className="mb-0"
        />
        {fields.otherDeductions?.[0] && <Alert tone="error">{fields.otherDeductions[0]}</Alert>}
        {others.length === 0 && <p className="text-muted text-[13px]">No other deductions.</p>}
        {others.map((o, i) => (
          <div
            key={i}
            className="grid items-start gap-3 sm:grid-cols-[9rem_1fr_auto]"
            data-testid="other-row"
          >
            <Field
              label={`Deduction ${i + 1} amount (₹)`}
              htmlFor={`oc-oth-a-${i}`}
              error={err(`other-${i}-amount`)}
            >
              <Input
                id={`oc-oth-a-${i}`}
                inputMode="decimal"
                autoComplete="off"
                maxLength={15}
                placeholder="0.00"
                value={o.amount}
                onChange={(e) => setOther(i, { amount: sanitizeAmount(e.target.value) })}
                onBlur={() => touch(`other-${i}-amount`)}
                disabled={busy}
              />
            </Field>
            <Field
              label="Reason (required)"
              htmlFor={`oc-oth-r-${i}`}
              error={err(`other-${i}-reason`)}
            >
              <Textarea
                id={`oc-oth-r-${i}`}
                rows={2}
                value={o.reason}
                maxLength={CANCEL_LIMITS.otherReason}
                onChange={(e) => setOther(i, { reason: e.target.value })}
                onBlur={() => touch(`other-${i}-reason`)}
                disabled={busy}
              />
            </Field>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="sm:mt-7"
              aria-label={`Remove deduction ${i + 1}`}
              onClick={() => {
                setOthers(others.filter((_, j) => j !== i));
                untouchRows("other-");
              }}
              disabled={busy}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        ))}
      </Card>
      <div className="flex justify-end gap-2">
        <Link href="/cancellations" className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
        <Button type="submit" loading={busy} disabled={!valid}>
          Calculate and open case
        </Button>
      </div>
    </form>
  );
}
