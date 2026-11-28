import Link from "next/link";
import { Alert, buttonVariants, Card, CardHeader, DetailItem } from "@/components/ui";
import { PAYMENT_PLAN_LABEL, type BookingView } from "@/lib/bookings";
import { fmtNumber } from "@/lib/plots";
import { PlotStatusBadge } from "../plots/status";
import type { PlotStatus } from "@/lib/plots";
import type { BookingPaymentSummary, PaymentView } from "@/lib/payments";
import type { EmiAmountsView, EmiHealthView, InstalmentView } from "@/lib/emi";
import { BookingEmi } from "../emi/booking-emi";
import { BookingPayments } from "../payments/booking-payments";
import type { SponsorOption } from "@/lib/associates";
import type { OutstandingRow } from "@/lib/outstanding";
import { formatDay, formatRupees } from "@/lib/format";
import { BookingActions } from "./booking-actions";
import { CompleteBookingButton } from "./complete-booking-button";
import { BookingSeller } from "./booking-seller";
import { BookingStatusBadge } from "./status";

const fmtWhen = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Kolkata",
      })
    : "—";

/** Booking summary: plot, customer, pricing (as captured), dates. No payment data exists yet (Week 3). */
export function BookingDetail({
  booking: b,
  canAdd,
  canEdit,
  canViewCustomer,
  payments = null,
  canRecordPayment = false,
  emi = null,
  canCreateEmiSchedule = false,
  canCancel = false,
  cancellationCases = [],
  sellers = null,
  outstanding = null,
  canComplete = false,
  preview = false,
}: {
  booking: BookingView;
  canAdd: boolean;
  canEdit: boolean;
  canViewCustomer: boolean;
  /** null = the viewer has no accounts access (section hidden). */
  payments?: { payments: PaymentView[]; summary: BookingPaymentSummary } | null;
  canRecordPayment?: boolean;
  /** null = the viewer has no EMI access (section hidden). Only shown for EMI-plan bookings. */
  emi?: {
    instalments: InstalmentView[];
    health: EmiHealthView | null;
    amounts?: EmiAmountsView | null;
  } | null;
  canCreateEmiSchedule?: boolean;
  /** Super Admin and the booking is reserved or booked with no open case: may open a cancellation. */
  canCancel?: boolean;
  /** Cancellation cases of this booking (newest first), visible to those who may view them. */
  cancellationCases?: { id: string; state: string }[];
  /** Staff with full booking access get the associates list to (re)assign the seller; null = not allowed. */
  sellers?: SponsorOption[] | null;
  /** Derived money summary (accounts.view only; null = hidden). PLACEHOLDER price basis (CD-2). */
  outstanding?: OutstandingRow | null;
  /** Holds bookings.edit with the all scope and the booking is booked: may Mark Registration Complete. */
  canComplete?: boolean;
  preview?: boolean;
}) {
  const blocked =
    outstanding && (outstanding.outstanding === null || outstanding.outstanding > 0)
      ? outstanding.outstanding === null
        ? "The booking price is not set, so the outstanding amount is unknown."
        : "The outstanding amount must be 0 first."
      : null;
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <BookingStatusBadge status={b.displayStatus} />
          {b.displayStatus === "expired" && (
            <span className="text-muted text-[13px]">
              Expired on {fmtWhen(b.reservedUntil)}. An authorised user can release the plot.
            </span>
          )}
          {b.displayStatus === "reserved" && (
            <span className="text-muted text-[13px]">
              Holds the plot until {fmtWhen(b.reservedUntil)}.
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BookingActions booking={b} canAdd={canAdd} canEdit={canEdit} />
          {canComplete && b.status === "booked" && (
            <CompleteBookingButton bookingId={b.id} blockedReason={blocked} preview={preview} />
          )}
          {canCancel && (
            <Link
              href={`/cancellations/new?booking=${b.id}`}
              className={buttonVariants({ variant: "outline" })}
            >
              Cancel booking
            </Link>
          )}
        </div>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Plot" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Project">{b.projectName ?? "—"}</DetailItem>
            <DetailItem label="Plot No.">
              <Link
                href={`/plots/${b.plotId}`}
                className="text-primary font-medium hover:underline"
              >
                {b.plotNo}
              </Link>
            </DetailItem>
            <DetailItem label="Plot status">
              {b.plotStatus ? <PlotStatusBadge status={b.plotStatus as PlotStatus} /> : "—"}
            </DetailItem>
          </dl>
        </Card>
        <Card>
          <CardHeader title="Customer" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Name">
              {b.customerName ? (
                canViewCustomer ? (
                  <Link
                    href={`/customers/${b.customerId}`}
                    className="text-primary font-medium hover:underline"
                  >
                    {b.customerName}
                  </Link>
                ) : (
                  b.customerName
                )
              ) : (
                <span className="text-muted">Not visible with your access</span>
              )}
            </DetailItem>
          </dl>
        </Card>
        <BookingSeller
          booking={b}
          sellers={b.status === "reserved" || b.status === "booked" ? sellers : null}
        />
        <Card>
          <CardHeader title="Pricing and plan" description="As captured at booking" />
          {b.status === "booked" || b.status === "completed" ? (
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-3">
              <DetailItem label="Rate">{fmtNumber(b.rate)}</DetailItem>
              <DetailItem label="Discount">{fmtNumber(b.discount)}</DetailItem>
              <DetailItem label="Payment plan">
                {b.paymentPlan ? PAYMENT_PLAN_LABEL[b.paymentPlan] : "—"}
              </DetailItem>
            </dl>
          ) : (
            <p className="text-muted text-[14px]">
              Rate, discount and payment plan are captured when the reservation is converted to a
              booking.
            </p>
          )}
        </Card>
        {outstanding && (
          <Card data-testid="booking-money">
            <CardHeader
              title="Money"
              description="Derived from the booking, its payments and penalties (price basis is a placeholder, CD-2)"
            />
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              <DetailItem label="Total price">
                {outstanding.totalPrice === null ? (
                  <span className="text-muted">Price not set</span>
                ) : (
                  formatRupees(outstanding.totalPrice)
                )}
              </DetailItem>
              <DetailItem label="Paid (net of reversals)">{formatRupees(outstanding.totalPaid)}</DetailItem>
              <DetailItem label="Late penalties">{formatRupees(outstanding.penaltyTotal)}</DetailItem>
              <DetailItem label="Outstanding">
                <span data-testid="booking-outstanding" className="font-semibold">
                  {outstanding.outstanding === null ? "—" : formatRupees(outstanding.outstanding)}
                </span>
              </DetailItem>
              <DetailItem label="Next due">
                {outstanding.nextDueDate ? formatDay(outstanding.nextDueDate) : "—"}
                {outstanding.isOverdue && <span className="text-alert ml-2 text-[12px]">Overdue</span>}
              </DetailItem>
            </dl>
          </Card>
        )}
        <Card>
          <CardHeader title="Dates" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Reserved on">{fmtWhen(b.reservedAt)}</DetailItem>
            <DetailItem label="Reserved until">{fmtWhen(b.reservedUntil)}</DetailItem>
            <DetailItem label="Booked on">{fmtWhen(b.bookedAt)}</DetailItem>
            <DetailItem label="Released on">{fmtWhen(b.releasedAt)}</DetailItem>
            {b.status === "cancelled" && (
              <DetailItem label="Cancelled on">{fmtWhen(b.cancelledAt)}</DetailItem>
            )}
            {b.status === "completed" && (
              <DetailItem label="Completed on">{fmtWhen(b.completedAt ?? null)}</DetailItem>
            )}
          </dl>
        </Card>
      </div>
      {payments && (
        <BookingPayments
          bookingId={b.id}
          payments={payments.payments}
          summary={payments.summary}
          canRecord={canRecordPayment}
        />
      )}
      {cancellationCases.length > 0 && (
        <Card>
          <CardHeader title="Cancellation" />
          <ul className="space-y-1 text-[14px]">
            {cancellationCases.map((c) => (
              <li key={c.id}>
                <Link href={`/cancellations/${c.id}`} className="text-primary hover:underline">
                  Cancellation case ({c.state.replace("_", " ")})
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {emi && b.paymentPlan === "emi" && (b.status === "booked" || b.status === "cancelled" || b.status === "completed") && (
        <BookingEmi
          bookingId={b.id}
          instalments={emi.instalments}
          health={emi.health}
          amounts={emi.amounts ?? null}
          canCreate={canCreateEmiSchedule}
          canRecordPayment={canRecordPayment}
        />
      )}
      <Alert tone="info">
        Cancellation, refunds and online payment are added in a later release.
      </Alert>
    </div>
  );
}
