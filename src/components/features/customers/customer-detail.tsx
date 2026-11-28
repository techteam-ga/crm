"use client";

import { BookOpenText, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  CardHeader,
  DetailItem,
  Dialog,
  EmptyState,
  Field,
  Input,
  StatusBadge,
  ValidatedField,
  allValid,
} from "@/components/ui";
import { maskAadhaar, normalizeName } from "@/lib/validators";
import { api, ApiError } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import type { CustomerDetailView, FormOption, NomineeView } from "@/lib/customers";
import { CustomerFormDialog } from "./customer-form";
import { KycSection } from "./kyc-section";

export function CustomerDetail({
  customer,
  sources,
  documentTypes,
  canEdit,
  canUpload,
  canViewLedger = false,
  initialEdit = false,
}: {
  customer: CustomerDetailView;
  sources: FormOption[];
  documentTypes: FormOption[];
  canEdit: boolean;
  canUpload: boolean;
  /** Holds accounts.view: links to the customer ledger. */
  canViewLedger?: boolean;
  initialEdit?: boolean;
}) {
  const [editing, setEditing] = useState(initialEdit && canEdit);
  const [nominee, setNominee] = useState<NomineeView | "new" | null>(null);
  const dash = (v: string | null) => v ?? "—";
  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center gap-4">
        <span
          aria-hidden
          className="bg-primary flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-[22px] font-semibold text-white"
        >
          {customer.name.trim().charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-muted text-[13px]">
            Customer since {formatDate(customer.createdAt)}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{customer.sourceLabel}</Badge>
            {customer.documentCount > 0 ? (
              <StatusBadge tone="paid">
                KYC: {customer.documentCount} document{customer.documentCount === 1 ? "" : "s"}
              </StatusBadge>
            ) : (
              <StatusBadge tone="partial">KYC: no documents</StatusBadge>
            )}
            {customer.hasLogin && <Badge tone="primary">Portal login linked</Badge>}
          </div>
        </div>
        <div className="flex gap-2">
          {canViewLedger && (
            <Link
              href={`/customers/${customer.id}/ledger`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <BookOpenText className="h-4 w-4" aria-hidden /> Ledger
            </Link>
          )}
          {canEdit && (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              <Pencil className="h-4 w-4" /> Edit
            </Button>
          )}
        </div>
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title="Contact information" />
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              <DetailItem label="Phone">{dash(customer.phone)}</DetailItem>
              <DetailItem label="Email">{dash(customer.email)}</DetailItem>
              <div className="sm:col-span-2">
                <DetailItem label="Address">
                  <span className="whitespace-pre-line [overflow-wrap:anywhere]">
                    {dash(customer.address)}
                  </span>
                </DetailItem>
              </div>
              <DetailItem label="GST">{dash(customer.gst)}</DetailItem>
              <DetailItem label="Aadhaar">{dash(maskAadhaar(customer.aadhaar))}</DetailItem>
              <DetailItem label="PAN">{dash(customer.pan)}</DetailItem>
              <DetailItem label="Customer source">{customer.sourceLabel}</DetailItem>
              <DetailItem label="Login linked">{customer.hasLogin ? "Yes" : "No"}</DetailItem>
            </dl>
          </Card>
          <KycSection
            customerId={customer.id}
            documents={customer.documents}
            documentTypes={documentTypes}
            canUpload={canUpload}
          />
        </div>

        <Card>
          <CardHeader
            title={`Nominees · ${customer.nominees.length}`}
            action={
              canEdit && (
                <Button size="sm" variant="outline" onClick={() => setNominee("new")}>
                  <Plus className="h-4 w-4" /> Add nominee
                </Button>
              )
            }
          />
          {customer.nominees.length === 0 ? (
            <EmptyState
              title="No nominee recorded"
              description={canEdit ? "Add a nominee if the customer has named one." : undefined}
            />
          ) : (
            <ul className="divide-line divide-y">
              {customer.nominees.map((n) => (
                <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <div className="font-medium [overflow-wrap:anywhere]">{n.name}</div>
                    <div className="text-muted text-[13px] [overflow-wrap:anywhere]">
                      {[n.relationship, n.phone].filter(Boolean).join(" · ") ||
                        "No further details"}
                    </div>
                  </div>
                  {canEdit && (
                    <Button size="sm" variant="outline" onClick={() => setNominee(n)}>
                      <Pencil className="h-4 w-4" />{" "}
                      <span className="sr-only md:not-sr-only">
                        Edit<span className="sr-only"> {n.name}</span>
                      </span>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <CustomerFormDialog
        key={editing ? "customer-edit" : "customer-closed"}
        editing={
          editing
            ? {
                id: customer.id,
                name: customer.name,
                phone: customer.phone,
                email: customer.email,
                address: customer.address,
                gst: customer.gst,
                aadhaar: customer.aadhaar,
                pan: customer.pan,
                sourceId: customer.sourceId,
              }
            : null
        }
        sources={sources}
        onClose={() => setEditing(false)}
      />
      <NomineeDialog
        key={nominee === null ? "nominee-closed" : nominee === "new" ? "nominee-new" : nominee.id}
        customerId={customer.id}
        editing={nominee}
        onClose={() => setNominee(null)}
      />
    </div>
  );
}

function NomineeDialog({
  customerId,
  editing,
  onClose,
}: {
  customerId: string;
  editing: NomineeView | "new" | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const n = editing && editing !== "new" ? editing : null;
  const [v, setV] = useState({
    name: n?.name ?? "",
    relationship: n?.relationship ?? "",
    phone: n?.phone ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    const body = {
      name: normalizeName(v.name),
      relationship: v.relationship.trim() || null,
      phone: v.phone.trim() || null,
    };
    try {
      if (n) await api(`/customers/${customerId}/nominees/${n.id}`, { method: "PATCH", body });
      else await api(`/customers/${customerId}/nominees`, { body });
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
      title={n ? "Edit nominee" : "Add nominee"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="nominee-form"
            loading={busy}
            disabled={
              !allValid([
                ["name", v.name, true],
                ["mobile", v.phone],
              ])
            }
          >
            Save
          </Button>
        </>
      }
    >
      <form id="nominee-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <ValidatedField
          kind="name"
          id="nm-name"
          label="Nominee name"
          required
          value={v.name}
          onChange={(name) => setV((p) => ({ ...p, name }))}
          serverError={fields.name?.[0]}
        />
        <Field label="Relationship (optional)" htmlFor="nm-rel" error={fields.relationship?.[0]}>
          <Input
            id="nm-rel"
            maxLength={60}
            value={v.relationship}
            onChange={(e) => setV({ ...v, relationship: e.target.value })}
          />
        </Field>
        <ValidatedField
          kind="mobile"
          id="nm-phone"
          label="Mobile number (optional)"
          value={v.phone}
          onChange={(phone) => setV((p) => ({ ...p, phone }))}
          serverError={fields.phone?.[0]}
        />
      </form>
    </Dialog>
  );
}
