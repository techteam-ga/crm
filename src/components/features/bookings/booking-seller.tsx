"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button, Card, CardHeader, DetailItem, Field, Select } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import type { SponsorOption } from "@/lib/associates";
import type { BookingView } from "@/lib/bookings";

/** Selling associate of a booking (Table 20: bookings → associate). Staff with full booking access can (re)assign it while the booking is live. */
export function BookingSeller({
  booking: b,
  sellers,
}: {
  booking: BookingView;
  sellers: SponsorOption[] | null;
}) {
  const router = useRouter();
  const [seller, setSeller] = useState(b.associateId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(`/bookings/${b.id}/associate`, {
        method: "PUT",
        body: { associateId: seller || null },
      });
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-testid="booking-seller">
      <CardHeader
        title="Selling associate"
        description="The associate credited with this sale. No associate = company sale (no commission)."
      />
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <DetailItem label="Associate">
          {b.associateName
            ? `${b.associateName}${b.associateCode ? ` (${b.associateCode})` : ""}`
            : "Company sale"}
        </DetailItem>
      </dl>
      {sellers && (
        <div className="mt-4 space-y-3">
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap items-end gap-3 max-sm:*:w-full">
            <div className="w-full sm:w-80">
              <Field label="Change selling associate" htmlFor="bk-seller">
                <Select id="bk-seller" value={seller} onChange={(e) => setSeller(e.target.value)}>
                  <option value="">Company sale (no associate)</option>
                  {sellers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.rankCode} · {s.associateCode})
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Button
              variant="outline"
              loading={busy}
              disabled={seller === (b.associateId ?? "")}
              onClick={save}
            >
              Save associate
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
