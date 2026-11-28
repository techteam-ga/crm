"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Dialog,
  Field,
  Select,
  Textarea,
  ValidatedField,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { invalidateCached } from "@/lib/fetch-cache";
import { CUSTOMER_ADDRESS_MAX, customerFormValid, customerPayload } from "@/lib/customer-form";
import type { FormOption } from "@/lib/customers";

export type CustomerFormValues = {
  id?: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gst: string | null;
  aadhaar?: string | null;
  pan?: string | null;
  sourceId: string | null;
};

/**
 * Add / edit a customer (FR-CRM-001, 003, 005). Only the name and the customer source are required. Phone, email, GSTIN, Aadhaar and PAN are
 * optional, but when entered they must be valid (same rules as the server: src/lib/validators.ts). No duplicate check is made.
 */
export function CustomerFormDialog({
  editing,
  sources,
  onClose,
  onSaved,
}: {
  editing: CustomerFormValues | "new" | null;
  sources: FormOption[];
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const router = useRouter();
  const c = editing && editing !== "new" ? editing : null;
  const [v, setV] = useState({
    name: c?.name ?? "",
    phone: c?.phone ?? "",
    email: c?.email ?? "",
    address: c?.address ?? "",
    gst: c?.gst ?? "",
    aadhaar: c?.aadhaar ?? "",
    pan: c?.pan ?? "",
    sourceId: c?.sourceId ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const set =
    (k: keyof typeof v) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setV((p) => ({ ...p, [k]: e.target.value }));
  const setVal = (k: keyof typeof v) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  // An existing customer created without a source (Add Associate booking section) can be saved without choosing one.
  const sourceRequired = !c || c.sourceId !== null;
  const valid = customerFormValid(v, sourceRequired);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    const body = customerPayload(v);
    try {
      if (c?.id) {
        await api(`/customers/${c.id}`, { method: "PATCH", body });
        onSaved?.(c.id);
      } else {
        const res = await api<{ id: string }>("/customers", { body });
        invalidateCached("customers:*");
        onSaved?.(res.id);
      }
      router.refresh();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={editing !== null}
      onClose={onClose}
      title={c ? "Edit customer" : "Add customer"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="customer-form"
            loading={busy}
            disabled={!valid}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <ValidatedField
          kind="name"
          id="cf-name"
          label="Customer name"
          required
          value={v.name}
          onChange={setVal("name")}
          serverError={fields.name?.[0]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <ValidatedField
            kind="mobile"
            id="cf-phone"
            label="Mobile number"
            value={v.phone}
            onChange={setVal("phone")}
            serverError={fields.phone?.[0]}
          />
          <ValidatedField
            kind="email"
            id="cf-email"
            label="Email"
            value={v.email}
            onChange={setVal("email")}
            serverError={fields.email?.[0]}
          />
        </div>
        <Field label="Address" htmlFor="cf-address" error={fields.address?.[0]}>
          <Textarea
            id="cf-address"
            rows={3}
            maxLength={CUSTOMER_ADDRESS_MAX}
            value={v.address}
            onChange={set("address")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <ValidatedField
            kind="gstin"
            id="cf-gst"
            label="GSTIN (optional)"
            value={v.gst}
            onChange={setVal("gst")}
            serverError={fields.gst?.[0]}
          />
          <Field label="Customer source" htmlFor="cf-source" error={fields.sourceId?.[0]}>
            <Select id="cf-source" required={sourceRequired} value={v.sourceId} onChange={set("sourceId")}>
              <option value="">
                {sources.length === 0 ? "None configured" : "Select a source…"}
              </option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
            {sources.length === 0 && (
              <p className="text-muted text-[13px]" data-testid="cf-source-empty">
                None configured —{" "}
                <Link href="/masters" className="text-primary font-medium underline">
                  add in Masters
                </Link>
                .
              </p>
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <ValidatedField
            kind="aadhaar"
            id="cf-aadhaar"
            label="Aadhaar number (optional)"
            value={v.aadhaar}
            onChange={setVal("aadhaar")}
            serverError={fields.aadhaar?.[0]}
          />
          <ValidatedField
            kind="pan"
            id="cf-pan"
            label="PAN (optional)"
            value={v.pan}
            onChange={setVal("pan")}
            serverError={fields.pan?.[0]}
          />
        </div>
      </form>
    </Dialog>
  );
}
