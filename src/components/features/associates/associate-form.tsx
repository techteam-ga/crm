"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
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
import { invalidateCached } from "@/lib/fetch-cache";
import { PROFESSIONS, type RankRef, type SponsorOption } from "@/lib/associates";
import type { PaymentPlan } from "@/lib/bookings";
import { cn } from "@/lib/cn";
import { todayIst } from "@/lib/payments";
import { MIN_DOB, pastDateError } from "@/lib/validators";
import { BookingPriceFields, isBookingMoney } from "../bookings/booking-price-fields";
import { CustomerPicker, type PlotOption } from "../bookings/new-booking-flow";

export type AssociateFormValues = {
  id: string;
  fullName: string;
  joiningDate: string;
  gst: string | null;
  mobile?: string | null;
  email?: string | null;
  profession?: string | null;
  aadhaar?: string | null;
  pan?: string | null;
};

export type BookingProject = { id: string; name: string; location: string | null };

type Customer = { id: string; name: string };
type Progress = { associateId?: string; customerId?: string; bookingId?: string };

/**
 * Add Associate (name, rank, joining date, profession, contact, GSTIN / Aadhaar / PAN, sponsor, and an OPTIONAL booking: project → available plot →
 * existing or new customer → rate / discount / payment plan) or Edit Associate (profile fields only). Every identity / contact field is validated in
 * the browser with the same rules as the server (src/lib/validators.ts). A customer created here has NO Customer Source (UAT request) and is
 * introduced by the new associate.
 *
 * Saving is a sequence of idempotent calls (associate → customer → reserve → confirm). If a later step fails, the steps already done are remembered,
 * the associate fields are locked, and Save again continues from the failed step (nothing is created twice). "Skip booking" opens the associate.
 */
export function AssociateFormDialog({
  editing,
  ranks,
  sponsors = [],
  projects = [],
  canBook = false,
  returnQuery = "",
  onClose,
}: {
  editing: AssociateFormValues | "new" | null;
  ranks: RankRef[];
  sponsors?: SponsorOption[];
  /** Projects for the optional booking section (empty = section hidden). */
  projects?: BookingProject[];
  /** The caller may add bookings and see customers (full scope). */
  canBook?: boolean;
  /** The directory query string to come back to from the detail page ("q=..&page=2"). */
  returnQuery?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const a = editing && editing !== "new" ? editing : null;
  const [v, setV] = useState({
    fullName: a?.fullName ?? "",
    rankId: "",
    joiningDate: a?.joiningDate ?? todayIst(),
    gst: a?.gst ?? "",
    sponsorId: "",
    mobile: a?.mobile ?? "",
    email: a?.email ?? "",
    profession: a?.profession ?? "",
    aadhaar: a?.aadhaar ?? "",
    pan: a?.pan ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const sent = useRef<{ fingerprint: string; key: string } | null>(null);
  const [progress, setProgress] = useState<Progress>({});
  // The message sits at the top of a long form while Save is at the bottom: bring it into view when it changes.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [error]);

  // ---- optional booking section ----
  const bookingAvailable = !a && canBook && projects.length > 0;
  const [bookOpen, setBookOpen] = useState(false);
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

  useEffect(() => {
    if (!bookOpen || !projectId) return;
    let cancelled = false;
    // The list is reset to "loading" by the handlers that change the project (no setState in the effect body).
    api<{ plots: PlotOption[] }>(`/bookings/available-plots?project=${projectId}`)
      .then((r) => {
        if (cancelled) return;
        setPlots(r.plots);
        setPlotsFailed(false);
      })
      .catch(() => !cancelled && setPlotsFailed(true));
    return () => {
      cancelled = true;
    };
  }, [bookOpen, projectId]);

  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV((p) => ({ ...p, [k]: e.target.value }));
  const setVal = (k: keyof typeof v) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  const setNcVal = (k: keyof typeof nc) => (val: string) => setNc((p) => ({ ...p, [k]: val }));

  const associateLocked = !!progress.associateId;
  const joiningMsg = pastDateError(v.joiningDate);
  const associateOk =
    !!v.joiningDate &&
    !joiningMsg &&
    (a !== null || !!v.rankId) &&
    allValid([
      ["name", v.fullName, true],
      ["mobile", v.mobile],
      ["email", v.email],
      ["gstin", v.gst],
      ["aadhaar", v.aadhaar],
      ["pan", v.pan],
    ]);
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
  const bookingOk =
    !bookOpen ||
    (!!plotId && customerOk && isBookingMoney(rate) && isBookingMoney(discount) && plan !== "");
  const ready = associateOk && bookingOk;
  const n = (s: string) => s.trim() || null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    const contact = { mobile: n(v.mobile), email: n(v.email) };
    const identity = { profession: v.profession || null, aadhaar: n(v.aadhaar), pan: n(v.pan) };
    const done: Progress = { ...progress };
    let stage: "associate" | "customer" | "reserve" | "confirm" = "associate";
    try {
      if (a) {
        await api(`/associates/${a.id}`, {
          method: "PATCH",
          body: {
            fullName: v.fullName,
            joiningDate: v.joiningDate,
            gst: n(v.gst),
            ...contact,
            ...identity,
          },
        });
        router.refresh();
        onClose();
        return;
      }
      if (!done.associateId) {
        const fingerprint = JSON.stringify([
          v.fullName.trim(),
          v.rankId,
          v.joiningDate,
          n(v.gst),
          v.sponsorId,
          contact,
          identity,
        ]);
        if (!sent.current || sent.current.fingerprint !== fingerprint)
          sent.current = { fingerprint, key: crypto.randomUUID() };
        const r = await api<{ id: string }>("/associates", {
          body: {
            fullName: v.fullName,
            rankId: v.rankId,
            joiningDate: v.joiningDate,
            gst: n(v.gst),
            sponsorId: v.sponsorId || null,
            ...contact,
            ...identity,
            idempotencyKey: sent.current.key,
          },
        });
        done.associateId = r.id;
        setProgress({ ...done });
      }
      if (bookOpen) {
        stage = "customer";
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
                associateId: done.associateId,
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
            body: { plotId, customerId: done.customerId, associateId: done.associateId },
          });
          done.bookingId = b.id;
          setProgress({ ...done });
        }
        stage = "confirm";
        await api(`/bookings/${done.bookingId}/confirm`, {
          body: { rate: Number(rate), discount: Number(discount), paymentPlan: plan },
        });
      }
      openDetail(done, true);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Could not reach the server. It is safe to try again: nothing will be recorded twice.";
      if (err instanceof ApiError) {
        const f = err.fields ?? {};
        // Customer field errors come back with the customer's own names: show them on the new-customer inputs.
        setFields(
          stage === "customer"
            ? Object.fromEntries(Object.entries(f).map(([k, m]) => [`nc_${k}`, m]))
            : f,
        );
      }
      setError(
        done.associateId && stage !== "associate"
          ? `The associate was saved, but the booking was not completed: ${msg} Correct it and press Save again (nothing is created twice), or choose "Skip booking".`
          : msg,
      );
    } finally {
      setBusy(false);
    }
  }

  function openDetail(done: Progress, booked: boolean) {
    const qs = new URLSearchParams({ created: "1" });
    if (booked && done.bookingId) qs.set("booking", done.bookingId);
    if (returnQuery) qs.set("from", returnQuery);
    router.push(`/associates/${done.associateId}?${qs.toString()}`);
    router.refresh();
    onClose();
  }

  const visiblePlots = (plots ?? []).filter((p) =>
    p.plotNo.toLowerCase().includes(plotFilter.trim().toLowerCase()),
  );

  return (
    <Dialog
      open={editing !== null}
      onClose={onClose}
      size="lg"
      title={a ? "Edit associate" : "Add associate"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {progress.associateId && !a && (
            <Button
              variant="outline"
              onClick={() => openDetail(progress, false)}
              data-testid="skip-booking"
            >
              Skip booking
            </Button>
          )}
          <Button type="submit" form="associate-form" loading={busy} disabled={!ready}>
            Save
          </Button>
        </>
      }
    >
      <form id="associate-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <div ref={errorRef}>
            <Alert tone="error">{error}</Alert>
          </div>
        )}
        {associateLocked && (
          <Alert tone="success">The associate is saved. Only the booking is left.</Alert>
        )}
        <fieldset disabled={associateLocked} className="space-y-4">
          <ValidatedField
            kind="name"
            id="af-name"
            label="Full name"
            required
            value={v.fullName}
            onChange={setVal("fullName")}
            serverError={fields.fullName?.[0]}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            {!a && (
              <Field
                label="Rank"
                htmlFor="af-rank"
                error={fields.rankId?.[0]}
                hint={
                  ranks.length === 0
                    ? "No active ranks are configured. Ask an administrator to add one."
                    : "The starting rank. It cannot be changed here later."
                }
              >
                <Select id="af-rank" required value={v.rankId} onChange={set("rankId")}>
                  <option value="">Select a rank…</option>
                  {ranks.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Profession" htmlFor="af-profession" error={fields.profession?.[0]}>
              <Select id="af-profession" value={v.profession} onChange={set("profession")}>
                <option value="">Select a profession…</option>
                {PROFESSIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Joining date"
              htmlFor="af-date"
              error={fields.joiningDate?.[0] ?? joiningMsg ?? undefined}
            >
              <Input
                id="af-date"
                type="date"
                required
                min={MIN_DOB}
                max={todayIst()}
                value={v.joiningDate}
                onChange={set("joiningDate")}
              />
            </Field>
            <ValidatedField
              kind="gstin"
              id="af-gst"
              label="GSTIN (optional)"
              value={v.gst}
              onChange={setVal("gst")}
              serverError={fields.gst?.[0]}
            />
          </div>
          {!a && (
            <Field
              label="Sponsor (direct upline, optional)"
              htmlFor="af-sponsor"
              error={fields.sponsorId?.[0]}
              hint="Leave empty to create a top-level associate. Only associates at SPA rank or above can sponsor. It cannot be changed later."
            >
              <Select id="af-sponsor" value={v.sponsorId} onChange={set("sponsorId")}>
                <option value="">No sponsor (top level)</option>
                {sponsors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.rankCode} · {s.associateCode})
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <ValidatedField
              kind="mobile"
              id="af-mobile"
              label="Mobile number (optional)"
              value={v.mobile}
              onChange={setVal("mobile")}
              serverError={fields.mobile?.[0]}
            />
            <ValidatedField
              kind="email"
              id="af-email"
              label="Email (optional)"
              value={v.email}
              onChange={setVal("email")}
              serverError={fields.email?.[0]}
            />
            <ValidatedField
              kind="aadhaar"
              id="af-aadhaar"
              label="Aadhaar number (optional)"
              value={v.aadhaar}
              onChange={setVal("aadhaar")}
              serverError={fields.aadhaar?.[0]}
            />
            <ValidatedField
              kind="pan"
              id="af-pan"
              label="PAN (optional)"
              value={v.pan}
              onChange={setVal("pan")}
              serverError={fields.pan?.[0]}
            />
          </div>
        </fieldset>

        {bookingAvailable && (
          <section className="border-line rounded-lg border" aria-label="Booking details">
            <button
              type="button"
              className="flex w-full items-center justify-between px-4 py-3 text-left"
              aria-expanded={bookOpen}
              aria-controls="af-booking"
              onClick={() => setBookOpen((o) => !o)}
              disabled={!!progress.bookingId}
              data-testid="toggle-booking"
            >
              <span>
                <span className="text-card-title block">Booking details (optional)</span>
                <span className="text-muted text-[13px]">
                  Book a plot for a customer with this associate as the selling associate.
                </span>
              </span>
              {bookOpen ? (
                <ChevronUp className="h-5 w-5" aria-hidden />
              ) : (
                <ChevronDown className="h-5 w-5" aria-hidden />
              )}
            </button>
            {bookOpen && (
              <div id="af-booking" className="border-line space-y-4 border-t px-4 py-4">
                <fieldset disabled={!!progress.bookingId} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Project" htmlFor="af-project">
                      <Select
                        id="af-project"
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

                <fieldset disabled={progress.customerId !== undefined} className="space-y-3">
                  <legend className="text-label mb-1.5">Customer</legend>
                  <div className="flex gap-4 text-[14px]">
                    {(["new", "existing"] as const).map((m) => (
                      <label key={m} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="af-customer-mode"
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
                          id="af-c-name"
                          label="Customer name"
                          required
                          value={nc.name}
                          onChange={setNcVal("name")}
                          serverError={fields.nc_name?.[0]}
                        />
                      </div>
                      <ValidatedField
                        kind="mobile"
                        id="af-c-phone"
                        label="Customer mobile (optional)"
                        value={nc.phone}
                        onChange={setNcVal("phone")}
                        serverError={fields.nc_phone?.[0]}
                      />
                      <ValidatedField
                        kind="email"
                        id="af-c-email"
                        label="Customer email (optional)"
                        value={nc.email}
                        onChange={setNcVal("email")}
                        serverError={fields.nc_email?.[0]}
                      />
                      <ValidatedField
                        kind="aadhaar"
                        id="af-c-aadhaar"
                        label="Customer Aadhaar (optional)"
                        value={nc.aadhaar}
                        onChange={setNcVal("aadhaar")}
                        serverError={fields.nc_aadhaar?.[0]}
                      />
                      <ValidatedField
                        kind="pan"
                        id="af-c-pan"
                        label="Customer PAN (optional)"
                        value={nc.pan}
                        onChange={setNcVal("pan")}
                        serverError={fields.nc_pan?.[0]}
                      />
                    </div>
                  )}
                </fieldset>

                <BookingPriceFields
                  idPrefix="af"
                  rate={rate}
                  discount={discount}
                  plan={plan}
                  onRate={setRate}
                  onDiscount={setDiscount}
                  onPlan={setPlan}
                  fields={fields}
                />
                <p className="text-muted text-[13px]">
                  Saving reserves the plot and confirms the booking (plot becomes{" "}
                  <strong>Booked</strong>). Payments are recorded later under Payments.
                </p>
              </div>
            )}
          </section>
        )}

        {!a && (
          <p className="text-muted text-[13px]">
            The Associate Code is generated automatically when you save.
          </p>
        )}
      </form>
    </Dialog>
  );
}
