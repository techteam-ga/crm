"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  buttonVariants,
  Dialog,
  EmptyState,
  Field,
  Input,
  SearchInput,
  Select,
  ValidatedField,
  allValid,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import type { PaymentPlan } from "@/lib/bookings";
import { cn } from "@/lib/cn";
import { cachedGet, invalidateCached } from "@/lib/fetch-cache";
import type { BookingProjectOption } from "@/lib/onboarding";
import { BookingPriceFields, isBookingMoney } from "../bookings/booking-price-fields";
import { CustomerPicker, type PlotOption } from "../bookings/new-booking-flow";

type Customer = { id: string; name: string };
type Progress = { customerId?: string; bookingId?: string };

/**
 * After a join request is APPROVED: an optional pop-up to assign the first booking — project → available plot → new or existing customer →
 * rate / discount / payment plan — with the newly approved associate as the selling associate. Same building blocks, APIs and idempotent
 * sequence as the booking section of Add Associate (customer → reserve → confirm; a failed step can be retried without creating anything twice).
 * Only staff with full booking + customer access get it (the database lets only them choose the selling associate). "Skip for now" closes it.
 */
export function AssignBookingDialog({
  open,
  associate,
  projects,
  onClose,
}: {
  open: boolean;
  associate: { id: string; fullName: string } | null;
  projects: BookingProjectOption[];
  onClose: (bookingId?: string) => void;
}) {
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [plots, setPlots] = useState<PlotOption[] | null>(null);
  const [plotsFailed, setPlotsFailed] = useState(false);
  const [plotFilter, setPlotFilter] = useState("");
  const [plotId, setPlotId] = useState("");
  const [custMode, setCustMode] = useState<"new" | "existing">("new");
  const [existing, setExisting] = useState<Customer | null>(null);
  const [nc, setNc] = useState({ name: "", phone: "", email: "", aadhaar: "", pan: "" });
  const [rate, setRate] = useState("");
  const [discount, setDiscount] = useState("0");
  const [plan, setPlan] = useState<PaymentPlan | "">("");
  const [progress, setProgress] = useState<Progress>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [doneId, setDoneId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !projectId) return;
    let cancelled = false;
    // availability changes as bookings are made: a short-lived (30 s) per-project cache, dropped after this dialog books a plot
    cachedGet(
      `available-plots:${projectId}`,
      () => api<{ plots: PlotOption[] }>(`/bookings/available-plots?project=${projectId}`),
      30_000,
    )
      .then((r) => {
        if (cancelled) return;
        setPlots(r.plots);
        setPlotsFailed(false);
      })
      .catch(() => !cancelled && setPlotsFailed(true));
    return () => {
      cancelled = true;
    };
  }, [open, projectId]);

  const setNcVal = (k: keyof typeof nc) => (val: string) => setNc((p) => ({ ...p, [k]: val }));
  const n = (s: string) => s.trim() || null;
  const customerOk =
    progress.customerId !== undefined ||
    (custMode === "existing"
      ? !!existing
      : allValid([
          ["name", nc.name, true],
          ["mobile", nc.phone],
          ["email", nc.email],
          ["aadhaar", nc.aadhaar],
          ["pan", nc.pan],
        ]));
  const ready =
    !!associate &&
    !!plotId &&
    customerOk &&
    isBookingMoney(rate) &&
    isBookingMoney(discount) &&
    plan !== "";
  const visiblePlots = (plots ?? []).filter((p) =>
    p.plotNo.toLowerCase().includes(plotFilter.trim().toLowerCase()),
  );

  async function save() {
    if (!ready || busy || !associate) return;
    setBusy(true);
    setError(null);
    setFields({});
    const done: Progress = { ...progress };
    let stage: "customer" | "reserve" | "confirm" = "customer";
    try {
      if (!done.customerId) {
        if (custMode === "existing" && existing) done.customerId = existing.id;
        else {
          const c = await api<{ id: string }>("/customers", {
            body: {
              name: nc.name,
              phone: n(nc.phone),
              email: n(nc.email),
              aadhaar: n(nc.aadhaar),
              pan: n(nc.pan),
              origin: "associate_booking",
              associateId: associate.id,
            },
          });
          invalidateCached("customers:*");
          done.customerId = c.id;
        }
        setProgress({ ...done });
      }
      stage = "reserve";
      if (!done.bookingId) {
        const b = await api<{ id: string }>("/bookings/reserve", {
          body: { plotId, customerId: done.customerId, associateId: associate.id },
        });
        done.bookingId = b.id;
        setProgress({ ...done });
      }
      stage = "confirm";
      await api(`/bookings/${done.bookingId}/confirm`, {
        body: { rate: Number(rate), discount: Number(discount), paymentPlan: plan },
      });
      invalidateCached("available-plots:*");
      setDoneId(done.bookingId!);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Could not reach the server. It is safe to try again: nothing will be recorded twice.";
      if (err instanceof ApiError) {
        const f = err.fields ?? {};
        setFields(
          stage === "customer"
            ? Object.fromEntries(Object.entries(f).map(([k, m]) => [`nc_${k}`, m]))
            : f,
        );
      }
      setError(
        stage === "customer"
          ? msg
          : `${msg} Correct it and press Save booking again (nothing is created twice).`,
      );
    } finally {
      setBusy(false);
    }
  }

  const title = associate ? `Assign a booking to ${associate.fullName}` : "Assign a booking";
  if (doneId)
    return (
      <Dialog
        open={open}
        onClose={() => onClose(doneId)}
        title="Booking assigned"
        footer={
          <>
            <Link
              href={`/bookings/${doneId}`}
              className={buttonVariants({ variant: "outline" })}
              data-testid="assign-open-booking"
            >
              Open booking
            </Link>
            <Button onClick={() => onClose(doneId)}>Done</Button>
          </>
        }
      >
        <Alert tone="success" data-testid="assign-booking-done">
          The plot is booked with {associate?.fullName} as the selling associate. Commission for the
          associate and the uplines follows the normal rules.
        </Alert>
      </Dialog>
    );

  return (
    <Dialog
      open={open}
      onClose={() => onClose(progress.bookingId)}
      title={title}
      size="lg"
      footer={
        <>
          <Button
            variant="outline"
            onClick={() => onClose(progress.bookingId)}
            disabled={busy}
            data-testid="assign-skip"
          >
            Skip for now
          </Button>
          <Button onClick={save} loading={busy} disabled={!ready} data-testid="assign-save">
            Save booking
          </Button>
        </>
      }
    >
      <div className="space-y-4" data-testid="assign-booking-dialog">
        <Alert tone="success">
          Approved. Optionally book a plot for a customer now, with this associate as the selling
          associate. You can also do it later from New Booking.
        </Alert>
        {error && <Alert tone="error">{error}</Alert>}

        {projects.length === 0 ? (
          <EmptyState title="No projects yet" description="Add a project and plots first." />
        ) : (
          <fieldset disabled={!!progress.bookingId} className="space-y-3">
            <legend className="text-label mb-1.5">Plot</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Project" htmlFor="ab-project">
                <Select
                  id="ab-project"
                  value={projectId}
                  onChange={(e) => {
                    setProjectId(e.target.value);
                    setPlotId("");
                    setPlots(null);
                    setPlotsFailed(false);
                  }}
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
            {plotsFailed && <Alert tone="error">Could not load the available plots.</Alert>}
            {plots === null && !plotsFailed && (
              <p className="text-muted text-[13px]">Loading available plots…</p>
            )}
            {plots && plots.length === 0 && (
              <EmptyState
                title="No available plots"
                description="Every plot in this project is reserved, booked, sold or blocked."
              />
            )}
            {plots && plots.length > 0 && (
              <ul
                aria-label="Available plots"
                className="grid max-h-48 grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2 overflow-y-auto"
              >
                {visiblePlots.map((p) => (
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
          </fieldset>
        )}

        <fieldset disabled={progress.customerId !== undefined} className="space-y-3">
          <legend className="text-label mb-1.5">Customer</legend>
          <div className="flex gap-4 text-[14px]">
            {(["new", "existing"] as const).map((m) => (
              <label key={m} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="ab-customer-mode"
                  className="accent-primary"
                  checked={custMode === m}
                  onChange={() => setCustMode(m)}
                />
                {m === "new" ? "New customer" : "Existing customer"}
              </label>
            ))}
          </div>
          {custMode === "existing" ? (
            <CustomerPicker value={existing} onChange={setExisting} />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <ValidatedField
                  kind="name"
                  id="ab-c-name"
                  label="Customer name"
                  required
                  value={nc.name}
                  onChange={setNcVal("name")}
                  serverError={fields.nc_name?.[0]}
                />
              </div>
              <ValidatedField
                kind="mobile"
                id="ab-c-phone"
                label="Customer mobile (optional)"
                value={nc.phone}
                onChange={setNcVal("phone")}
                serverError={fields.nc_phone?.[0]}
              />
              <ValidatedField
                kind="email"
                id="ab-c-email"
                label="Customer email (optional)"
                value={nc.email}
                onChange={setNcVal("email")}
                serverError={fields.nc_email?.[0]}
              />
              <ValidatedField
                kind="aadhaar"
                id="ab-c-aadhaar"
                label="Customer Aadhaar (optional)"
                value={nc.aadhaar}
                onChange={setNcVal("aadhaar")}
                serverError={fields.nc_aadhaar?.[0]}
              />
              <ValidatedField
                kind="pan"
                id="ab-c-pan"
                label="Customer PAN (optional)"
                value={nc.pan}
                onChange={setNcVal("pan")}
                serverError={fields.nc_pan?.[0]}
              />
            </div>
          )}
        </fieldset>

        <BookingPriceFields
          idPrefix="ab"
          rate={rate}
          discount={discount}
          plan={plan}
          onRate={setRate}
          onDiscount={setDiscount}
          onPlan={setPlan}
          fields={fields}
        />
      </div>
    </Dialog>
  );
}
