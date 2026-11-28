"use client";

import { Field, Input } from "@/components/ui";
import { PAYMENT_PLAN_LABEL, PAYMENT_PLANS, type PaymentPlan } from "@/lib/bookings";
import { cn } from "@/lib/cn";

/** Rate / discount: zero or more with at most 2 decimals (units are not defined by the SRS; nothing is calculated from them). */
export const isBookingMoney = (s: string) => {
  const n = s.trim() === "" ? NaN : Number(s);
  return Number.isFinite(n) && n >= 0 && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
};

/**
 * Rate · Discount · Payment plan — shared by the New Booking wizard (step 3) and the Add Associate booking section, so both validate the same
 * way. `idPrefix` keeps element ids unique when both appear on one page.
 */
export function BookingPriceFields({
  idPrefix = "nb",
  rate,
  discount,
  plan,
  onRate,
  onDiscount,
  onPlan,
  fields = {},
}: {
  idPrefix?: string;
  rate: string;
  discount: string;
  plan: PaymentPlan | "";
  onRate: (v: string) => void;
  onDiscount: (v: string) => void;
  onPlan: (v: PaymentPlan) => void;
  fields?: Record<string, string[]>;
}) {
  const bad = "Enter 0 or more, up to 2 decimals.";
  const clean = (v: string) => v.replace(/[^0-9.]/g, "").slice(0, 16);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Rate"
          htmlFor={`${idPrefix}-rate`}
          hint="Prefilled from the plot. Unit to be confirmed with the client."
          error={fields.rate?.[0] ?? (rate !== "" && !isBookingMoney(rate) ? bad : undefined)}
        >
          <Input
            id={`${idPrefix}-rate`}
            inputMode="decimal"
            value={rate}
            onChange={(e) => onRate(clean(e.target.value))}
          />
        </Field>
        <Field
          label="Discount"
          htmlFor={`${idPrefix}-discount`}
          hint="Unit (amount or %) to be confirmed with the client."
          error={
            fields.discount?.[0] ?? (discount !== "" && !isBookingMoney(discount) ? bad : undefined)
          }
        >
          <Input
            id={`${idPrefix}-discount`}
            inputMode="decimal"
            value={discount}
            onChange={(e) => onDiscount(clean(e.target.value))}
          />
        </Field>
      </div>
      <fieldset className="mt-4">
        <legend className="text-label mb-1.5">Payment plan</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {PAYMENT_PLANS.map((p) => (
            <label
              key={p}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-[14px]",
                plan === p ? "border-primary bg-primary-soft" : "border-line",
              )}
            >
              <input
                type="radio"
                name={`${idPrefix}-payment-plan`}
                value={p}
                checked={plan === p}
                onChange={() => onPlan(p)}
                className="accent-primary"
              />
              {PAYMENT_PLAN_LABEL[p]}
            </label>
          ))}
        </div>
        {fields.paymentPlan?.[0] && (
          <p role="alert" className="text-alert-ink mt-1 text-[13px]">
            {fields.paymentPlan[0]}
          </p>
        )}
      </fieldset>
    </>
  );
}
