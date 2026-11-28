"use client";

import { Check, FileCheck2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  DetailItem,
  EmptyState,
  Field,
  SearchInput,
  Select,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { cachedGet, peekCached } from "@/lib/fetch-cache";
import {
  PAYMENT_PLAN_LABEL,
  type BookingView,
  type PaymentPlan,
} from "@/lib/bookings";
import { cn } from "@/lib/cn";
import { BookingPriceFields, isBookingMoney } from "./booking-price-fields";
import type { CustomerListItem } from "@/lib/customers";
import { fmtNumber } from "@/lib/plots";

export type PlotOption = {
  id: string;
  plotNo: string;
  size: string | null;
  area: number | null;
  rate: number | null;
  facing: string | null;
  isCorner: boolean;
  premium: number | null;
};
type Customer = { id: string; name: string };

const STEPS = ["Plot", "Customer", "Price & plan", "Review"] as const;

/**
 * New Booking stepper (P11 / FR-BKG-001, 003, 004): Plot → Customer → Rate · Discount · Payment plan → Review.
 * "Reserve only" and "Confirm Booking" go through the same server endpoints as the Reservations screen: the plot is always
 * reserved first, then (optionally) converted — so a failure after reserving leaves a normal reservation, never a half state.
 * Rate/discount units are NOT defined by the SRS and nothing is calculated from them. Payment is collected in a later release.
 */
export function NewBookingFlow({
  projects,
  project,
  plots,
  initialPlotId,
  reservation,
  canSearchCustomers,
  sellers = null,
  initialSellerId,
  initialCustomer = null,
}: {
  projects: { id: string; name: string; location: string | null }[];
  project: { id: string; name: string } | null;
  plots: PlotOption[];
  initialPlotId?: string;
  reservation: { booking: BookingView; plotRate: number | null } | null;
  canSearchCustomers: boolean;
  /** Staff with full booking access choose the selling associate (optional); an Advisor always sells as himself, so null. */
  sellers?: { id: string; fullName: string; associateCode: string; rankCode: string }[] | null;
  /** Prefill (Retry booking from Add Associate): the selling associate and the customer. */
  initialSellerId?: string;
  initialCustomer?: Customer | null;
}) {
  const router = useRouter();
  const preset = plots.find((p) => p.id === initialPlotId);
  const [step, setStep] = useState(reservation ? 3 : preset ? 2 : 1);
  const [plotId, setPlotId] = useState(reservation?.booking.plotId ?? preset?.id ?? "");
  const [customer, setCustomer] = useState<Customer | null>(
    reservation?.booking.customerName
      ? { id: reservation.booking.customerId, name: reservation.booking.customerName }
      : initialCustomer,
  );
  const [rate, setRate] = useState(
    reservation?.plotRate != null
      ? String(reservation.plotRate)
      : preset?.rate != null
        ? String(preset.rate)
        : "",
  );
  const [discount, setDiscount] = useState("0");
  const [plan, setPlan] = useState<PaymentPlan | "">("");
  const [reservedId, setReservedId] = useState<string | null>(reservation?.booking.id ?? null);
  const [busy, setBusy] = useState<"reserve" | "confirm" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [plotFilter, setPlotFilter] = useState("");
  const [seller, setSeller] = useState(
    initialSellerId && sellers?.some((s) => s.id === initialSellerId) ? initialSellerId : "",
  );

  const plot = plots.find((p) => p.id === plotId);
  const plotLabel = reservation
    ? `${reservation.booking.projectName ? `${reservation.booking.projectName} · ` : ""}Plot ${reservation.booking.plotNo}`
    : plot
      ? `${project?.name ?? ""} · Plot ${plot.plotNo}`
      : "";

  const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
  const pricingOk = isBookingMoney(rate) && isBookingMoney(discount) && plan !== "";

  async function submit(confirmToo: boolean) {
    if (!customer || (!reservedId && !plotId)) return;
    setBusy(confirmToo ? "confirm" : "reserve");
    setError(null);
    setFields({});
    let id = reservedId;
    try {
      if (!id) {
        const r = await api<{ id: string }>("/bookings/reserve", {
          body: { plotId, customerId: customer.id, associateId: seller || null },
        });
        id = r.id;
        setReservedId(id);
      }
      if (confirmToo) {
        await api(`/bookings/${id}/confirm`, {
          body: { rate: num(rate), discount: num(discount), paymentPlan: plan },
        });
      }
      router.push(`/bookings/${id}`);
      router.refresh();
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Request failed.";
      setFields(e instanceof ApiError ? (e.fields ?? {}) : {});
      setError(
        id && !reservation && confirmToo
          ? `${msg} The plot is reserved; fix the problem and try again, or find it under Reservations.`
          : msg,
      );
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <ol aria-label="Booking steps" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const done = n < step;
          return (
            <li
              key={label}
              aria-current={n === step ? "step" : undefined}
              className={cn(
                "rounded-lg border px-2 py-2 text-center text-[12px] font-medium sm:text-[13px]",
                n === step
                  ? "border-primary bg-primary-soft text-primary"
                  : done
                    ? "border-line bg-card text-ink"
                    : "border-line bg-card text-muted",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px]",
                  n === step
                    ? "bg-primary text-white"
                    : done
                      ? "bg-success text-white"
                      : "bg-table-head",
                )}
              >
                {done ? <Check className="h-3 w-3" /> : n}
              </span>
              <span>{label}</span>
            </li>
          );
        })}
      </ol>

      {error && <Alert tone="error">{error}</Alert>}

      {step === 1 && (
        <Card>
          <CardHeader
            title="1. Select an available plot"
            description="Only Available plots can be reserved."
          />
          {projects.length === 0 ? (
            <EmptyState
              title="No projects yet"
              description="Projects and plots must exist before booking."
            />
          ) : (
            <>
              <div className="mb-3 grid gap-3 sm:grid-cols-2">
                <Field label="Project" htmlFor="nb-project">
                  <Select
                    id="nb-project"
                    value={project?.id ?? ""}
                    onChange={(e) => router.push(`/bookings/new?project=${e.target.value}`)}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.location ? ` — ${p.location}` : ""}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="self-end">
                  <SearchInput
                    aria-label="Filter plots by number"
                    placeholder="Filter by plot number"
                    value={plotFilter}
                    onChange={(e) => setPlotFilter(e.target.value)}
                  />
                </div>
              </div>
              {plots.length === 0 ? (
                <EmptyState
                  title="No available plots"
                  description="Every plot in this project is reserved, booked, sold, blocked or cancelled."
                />
              ) : (
                <ul
                  aria-label="Available plots"
                  className="grid max-h-80 grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2 overflow-y-auto"
                >
                  {plots
                    .filter((p) => p.plotNo.toLowerCase().includes(plotFilter.trim().toLowerCase()))
                    .map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          aria-pressed={plotId === p.id}
                          onClick={() => {
                            setPlotId(p.id);
                            setRate(p.rate != null ? String(p.rate) : "");
                          }}
                          className={cn(
                            "w-full rounded-lg border px-2 py-2 text-center transition-colors",
                            plotId === p.id
                              ? "border-primary bg-primary-soft ring-primary ring-1"
                              : "border-plot-available bg-plot-available/10 hover:bg-plot-available/20",
                          )}
                        >
                          <span className="block text-[13px] font-semibold">{p.plotNo}</span>
                          <span className="text-muted block text-[11px]">
                            {[p.size, p.facing].filter(Boolean).join(" · ") || "Available"}
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </>
          )}
          <div className="mt-4 flex justify-end">
            <Button disabled={!plotId} onClick={() => setStep(2)}>
              Next
            </Button>
          </div>
        </Card>
      )}

      {step === 2 && (
        <Card>
          <CardHeader title="2. Choose the customer" description={`Reserving ${plotLabel}`} />
          {canSearchCustomers ? (
            <CustomerPicker value={customer} onChange={setCustomer} />
          ) : (
            <Alert tone="warning">
              Your access does not include viewing customers, so a customer cannot be selected here.
              Ask an administrator.
            </Alert>
          )}
          {sellers && (
            <div className="mt-4 max-w-md">
              <Field
                label="Selling associate (optional)"
                htmlFor="nb-seller"
                hint="Leave empty for a company sale: no commission is generated."
              >
                <Select id="nb-seller" value={seller} onChange={(e) => setSeller(e.target.value)}>
                  <option value="">Company sale (no associate)</option>
                  {sellers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.rankCode} · {s.associateCode})
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          <div className="mt-4 flex justify-between">
            <Button variant="outline" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button disabled={!customer} onClick={() => setStep(3)}>
              Next
            </Button>
          </div>
        </Card>
      )}

      {step === 3 && (
        <Card>
          <CardHeader title="3. Rate, discount and payment plan" description={plotLabel} />
          <BookingPriceFields
            rate={rate}
            discount={discount}
            plan={plan}
            onRate={setRate}
            onDiscount={setDiscount}
            onPlan={setPlan}
            fields={fields}
          />
          <div>
            <p className="text-muted mt-2 text-[13px]">
              Only the choice is recorded now. Payment collection and EMI schedules arrive in a
              later release.
            </p>
          </div>
          <div className="mt-4 flex justify-between">
            {reservation ? (
              <span />
            ) : (
              <Button variant="outline" onClick={() => setStep(2)}>
                Back
              </Button>
            )}
            <Button disabled={!pricingOk} onClick={() => setStep(4)}>
              Review
            </Button>
          </div>
        </Card>
      )}

      {step === 4 && customer && (
        <Card>
          <CardHeader title="4. Review and confirm" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem label="Plot">{plotLabel}</DetailItem>
            <DetailItem label="Customer">{customer.name}</DetailItem>
            <DetailItem label="Payment plan">{plan ? PAYMENT_PLAN_LABEL[plan] : "—"}</DetailItem>
            <DetailItem label="Rate">{fmtNumber(num(rate))}</DetailItem>
            <DetailItem label="Discount">{fmtNumber(num(discount))}</DetailItem>
          </dl>
          <Alert tone="info" className="mt-4">
            Confirming marks the plot <strong>Booked</strong>. No payment is recorded yet.
          </Alert>
          <div className="mt-4 flex flex-wrap justify-between gap-2">
            <Button variant="outline" onClick={() => setStep(3)} disabled={busy !== null}>
              Back
            </Button>
            <div className="flex flex-wrap gap-2">
              {!reservedId && (
                <Button
                  variant="outline"
                  loading={busy === "reserve"}
                  disabled={busy !== null}
                  onClick={() => submit(false)}
                >
                  Reserve only
                </Button>
              )}
              <Button
                variant="gold"
                loading={busy === "confirm"}
                disabled={busy !== null}
                onClick={() => submit(true)}
              >
                Confirm Booking
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

/** Cache key of the picker's unfiltered customer list; invalidate it ("customers:*") after creating a customer. */
const PICKER_ALL_KEY = "customers:picker-all";

export function CustomerPicker({
  value,
  onChange,
}: {
  value: Customer | null;
  onChange: (c: Customer) => void;
}) {
  const [q, setQ] = useState("");
  // the unfiltered first page is cached briefly (30 s) so re-mounting the picker does not refetch it; searches always go to the server
  const [items, setItems] = useState<CustomerListItem[] | null>(
    () => peekCached<{ customers: CustomerListItem[] }>(PICKER_ALL_KEY)?.customers ?? null,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const r = q.trim()
          ? await api<{ customers: CustomerListItem[] }>(`/customers?q=${encodeURIComponent(q.trim())}`)
          : await cachedGet(
              PICKER_ALL_KEY,
              () => api<{ customers: CustomerListItem[] }>("/customers"),
              30_000,
            );
        if (!cancelled) {
          setItems(r.customers);
          setFailed(false);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <div>
      <SearchInput
        aria-label="Search customers"
        placeholder="Search by name, phone or email"
        maxLength={60}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {failed && (
        <Alert tone="error" className="mt-3">
          Could not load customers.
        </Alert>
      )}
      {items && items.length === 0 && (
        <EmptyState
          title="No customers found"
          description="Add the customer first under Customers."
        />
      )}
      {items && items.length > 0 && (
        <ul
          aria-label="Customers"
          className="divide-line border-line mt-3 max-h-72 divide-y overflow-y-auto rounded-lg border"
        >
          {items.map((c) => (
            <li key={c.id}>
              <label
                className={cn(
                  "flex cursor-pointer items-center gap-3 px-3 py-2.5",
                  value?.id === c.id && "bg-primary-soft",
                )}
              >
                <input
                  type="radio"
                  name="customer"
                  className="accent-primary"
                  checked={value?.id === c.id}
                  onChange={() => onChange({ id: c.id, name: c.name })}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-medium [overflow-wrap:anywhere]">
                    {c.name}
                  </span>
                  <span className="text-muted block text-[12px] [overflow-wrap:anywhere]">
                    {[c.phone, c.email].filter(Boolean).join(" · ") || "No contact details"}
                  </span>
                </span>
                <Badge tone={c.documentCount > 0 ? "paid" : "partial"}>
                  <FileCheck2 className="h-3 w-3" aria-hidden />
                  {c.documentCount > 0 ? `${c.documentCount} KYC` : "No KYC"}
                </Badge>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
