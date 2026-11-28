"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, CardHeader, EmptyState, Field, Input, Select } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { MAX_INSTALMENTS, type ScheduleBookingOption } from "@/lib/emi";
import { scheduleReady, scheduleRowErrors } from "@/lib/finance-form-rules";
import { sanitizeMoney } from "@/lib/validators";

type Row = { dueDate: string; amount: string };

/**
 * Create EMI schedule. The user types EVERY instalment (due date and amount); the instalment NUMBER is just the row's position.
 * Nothing is generated, defaulted or checked against a price (CD-2, CD-6). A schedule cannot be changed afterwards (the SRS defines no
 * amendment), so the form says so before saving.
 */
export function ScheduleForm({
  bookings,
  initialBookingId,
}: {
  bookings: ScheduleBookingOption[];
  initialBookingId?: string;
}) {
  const router = useRouter();
  const [bookingId, setBookingId] = useState(
    bookings.some((b) => b.id === initialBookingId) ? (initialBookingId as string) : "",
  );
  const [rows, setRows] = useState<Row[]>([{ dueDate: "", amount: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const booking = bookings.find((b) => b.id === bookingId);
  // same rules as emiScheduleSchema: real dates, strictly increasing, amounts above 0 with at most 2 decimals
  const ready = !!booking && scheduleReady(rows);
  const errors = rows.map((r, i) => scheduleRowErrors(r, i > 0 ? rows[i - 1]!.dueDate : null));
  const set = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || !booking || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api("/emi/schedules", {
        body: {
          bookingId: booking.id,
          customerId: booking.customerId,
          instalments: rows.map((r, i) => ({
            seq: i + 1,
            dueDate: r.dueDate,
            amount: Number(r.amount.trim()),
          })),
        },
      });
      router.push(`/bookings/${booking.id}`);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not reach the server. It is safe to try again.",
      );
      setBusy(false);
    }
  }

  if (bookings.length === 0)
    return (
      <Card className="p-0">
        <EmptyState
          title="No booking needs a schedule"
          description="A schedule can be created for a confirmed booking with the EMI payment plan that has none yet."
        />
      </Card>
    );

  return (
    <form onSubmit={submit} noValidate>
      <Card className="max-w-3xl space-y-4">
        <CardHeader
          title="Instalments"
          description="Enter each instalment yourself. Nothing is calculated or suggested."
          className="mb-0"
        />
        <Alert tone="info">
          A schedule is saved once and cannot be edited afterwards. Instalment amounts are not
          checked against any price.
        </Alert>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Booking" htmlFor="es-booking">
          <Select
            id="es-booking"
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
        <ol className="space-y-3" aria-label="Instalments">
          {rows.map((r, i) => (
            <li
              key={i}
              className="border-line grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-[auto_1fr_1fr_auto]"
            >
              <span className="text-label pb-2 sm:pb-2.5">No. {i + 1}</span>
              <Field
                label="Due date"
                htmlFor={`es-due-${i}`}
                error={errors[i]?.dueDate ?? undefined}
              >
                <Input
                  id={`es-due-${i}`}
                  type="date"
                  min={i > 0 && rows[i - 1]!.dueDate ? rows[i - 1]!.dueDate : undefined}
                  value={r.dueDate}
                  onChange={(e) => set(i, { dueDate: e.target.value })}
                  disabled={busy}
                />
              </Field>
              <Field
                label="Amount (₹)"
                htmlFor={`es-amt-${i}`}
                error={errors[i]?.amount ?? undefined}
              >
                <Input
                  id={`es-amt-${i}`}
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={15}
                  placeholder="0.00"
                  value={r.amount}
                  onChange={(e) => set(i, { amount: sanitizeMoney(e.target.value) })}
                  disabled={busy}
                />
              </Field>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={`Remove instalment ${i + 1}`}
                disabled={busy || rows.length === 1}
                onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={busy || rows.length >= MAX_INSTALMENTS}
            onClick={() => setRows((rs) => [...rs, { dueDate: "", amount: "" }])}
          >
            <Plus className="h-4 w-4" aria-hidden /> Add instalment
          </Button>
          <Button type="submit" loading={busy} disabled={!ready}>
            Save Schedule
          </Button>
        </div>
      </Card>
    </form>
  );
}
