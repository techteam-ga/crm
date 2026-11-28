"use client";

import { CheckCircle2, Circle, CircleDot, LogOut, Upload, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  Field,
  FormSection,
  Input,
  Select,
  ValidatedField,
  allValid,
} from "@/components/ui";
import { PROFESSIONS } from "@/lib/associates";
import { api, apiUpload, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { applicationSteps, type ApplicationView } from "@/lib/onboarding";
import {
  MIN_DOB,
  dobError,
  latestAdultDob,
  pastDateError,
  sanitize,
  todayIst,
} from "@/lib/validators";

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      })
    : "";

/** Self-registered associate: application status, then Complete Profile (KYC, bank, nominee, documents, joining fee) → activation. */
export function ApplicationPanel({
  application: app,
  userName,
}: {
  application: ApplicationView;
  userName: string;
}) {
  const router = useRouter();
  async function signOut() {
    await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }).catch(
      () => null,
    );
    router.replace("/login");
    router.refresh();
  }
  const steps = applicationSteps(app.status);
  return (
    <div className="space-y-5" data-testid="application-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-primary text-eyebrow">Associate registration</p>
          <h1 className="text-page-heading">Welcome, {userName}</h1>
          <p className="text-muted mt-1 text-[14px]">
            Application submitted on {fmtDate(app.submittedAt)}
            {app.sponsorName ? ` · Sponsor: ${app.sponsorName}` : ""}
          </p>
        </div>
        <Button variant="outline" onClick={signOut}>
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
      </div>

      <Card>
        <CardHeader title="Application status" />
        <ol className="space-y-3" data-testid="application-steps">
          {steps.map((s) => (
            <li key={s.key} className="flex items-center gap-3 text-[14px]" data-state={s.state}>
              {s.state === "done" ? (
                <CheckCircle2 className="text-success h-5 w-5 shrink-0" aria-hidden />
              ) : s.state === "current" ? (
                <CircleDot className="text-pending h-5 w-5 shrink-0" aria-hidden />
              ) : s.state === "failed" ? (
                <XCircle className="text-alert h-5 w-5 shrink-0" aria-hidden />
              ) : (
                <Circle className="text-muted h-5 w-5 shrink-0" aria-hidden />
              )}
              <span className={cn(s.state === "todo" ? "text-muted" : "text-ink")}>{s.label}</span>
            </li>
          ))}
        </ol>
      </Card>

      {app.status === "awaiting_approval" && (
        <Alert tone="info" data-testid="application-waiting">
          Your application is waiting for approval by your sponsor or a senior in the team. Check
          back here any time. Once approved, you will be asked to complete your profile.
        </Alert>
      )}
      {app.status === "rejected" && (
        <Alert tone="error" data-testid="application-rejected">
          Your application was not approved.
          {app.rejectReason ? ` Reason: ${app.rejectReason}` : ""} Please contact your sponsor.
        </Alert>
      )}
      {app.status === "profile_pending" && <CompleteProfile app={app} />}
    </div>
  );
}

function CompleteProfile({ app }: { app: ApplicationView }) {
  const router = useRouter();
  const [v, setV] = useState({
    dateOfBirth: app.dateOfBirth ?? "",
    addressLine: "",
    city: app.city ?? "",
    state: app.state ?? "",
    pincode: "",
    pan: "",
    aadhaar: "",
    profession: "",
    // pre-filled from the application; trimmed to the characters the name rule allows
    bankAccountHolder: sanitize("name", app.fullName),
    bankAccountNumber: "",
    bankIfsc: "",
    bankName: "",
    nomineeName: "",
    nomineeRelationship: "",
    nomineePhone: "",
    feeMode: app.feeModes[0] ?? "",
    feeReference: "",
    feePaidOn: "",
  });
  const [docs, setDocs] = useState(app.documents);
  const [uploading, setUploading] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const setVal = (k: keyof typeof v) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setVal(k)(e.target.value);

  const uploaded = (typeId: string) => docs.find((d) => d.documentTypeId === typeId);
  const docsOk = app.documentTypes.every((t) => !t.required || uploaded(t.id));
  const dobMsg = dobError(v.dateOfBirth);
  const paidOnMsg = pastDateError(v.feePaidOn);
  const feeOk =
    app.joiningFee <= 0 ||
    (!!v.feeMode && !!v.feePaidOn && !paidOnMsg && allValid([["bankRef", v.feeReference, true]]));
  const ready =
    !!v.addressLine.trim() &&
    !dobMsg &&
    allValid([
      ["place", v.city, true],
      ["place", v.state, true],
      ["pincode", v.pincode, true],
      ["pan", v.pan, true],
      ["aadhaar", v.aadhaar, true],
      ["name", v.bankAccountHolder, true],
      ["bankAccount", v.bankAccountNumber, true],
      ["ifsc", v.bankIfsc, true],
      ["name", v.nomineeName, true],
      ["mobile", v.nomineePhone],
    ]) &&
    docsOk &&
    feeOk;

  async function upload(typeId: string, file: File | undefined) {
    if (!file) return;
    setUploading(typeId);
    setDocError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("documentTypeId", typeId);
      const r = await apiUpload<{ document: { id: string; filename: string } }>(
        "/me/application/documents",
        form,
      );
      setDocs((d) => [
        {
          id: r.document.id,
          documentTypeId: typeId,
          filename: r.document.filename,
          uploadedAt: new Date().toISOString(),
        },
        ...d,
      ]);
    } catch (err) {
      setDocError(err instanceof ApiError ? err.message : "Upload failed. Please try again.");
    } finally {
      setUploading(null);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await api("/me/application/complete", {
        body: {
          dateOfBirth: v.dateOfBirth || null,
          addressLine: v.addressLine,
          city: v.city,
          state: v.state,
          pincode: v.pincode,
          pan: v.pan,
          aadhaar: v.aadhaar.replace(/\s/g, ""), // the input shows it grouped ("2341 2341 2346")
          profession: v.profession || null,
          bankAccountHolder: v.bankAccountHolder,
          bankAccountNumber: v.bankAccountNumber.replace(/\s/g, ""),
          bankIfsc: v.bankIfsc,
          bankName: v.bankName.trim() || null,
          nomineeName: v.nomineeName,
          nomineeRelationship: v.nomineeRelationship.trim() || null,
          nomineePhone: v.nomineePhone || null,
          feeMode: app.joiningFee > 0 ? v.feeMode : null,
          feeReference: app.joiningFee > 0 ? v.feeReference : null,
          feePaidOn: app.joiningFee > 0 ? v.feePaidOn : null,
        },
      });
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Could not reach the server. Please try again.");
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Complete your profile"
        description={`You have been approved${app.associateCode ? ` (Associate Code ${app.associateCode})` : ""}. Fill in the details below and submit to activate your account.`}
      />
      <form onSubmit={submit} className="space-y-4" noValidate data-testid="complete-profile">
        {error && <Alert tone="error">{error}</Alert>}

        <FormSection title="Address & identity">
          <div className="sm:col-span-2">
            <Field label="Address" htmlFor="cp-addr" error={fields.addressLine?.[0]}>
              <Input
                id="cp-addr"
                maxLength={300}
                value={v.addressLine}
                onChange={set("addressLine")}
                autoComplete="street-address"
              />
            </Field>
          </div>
          <ValidatedField
            kind="place"
            id="cp-city"
            label="City"
            required
            value={v.city}
            onChange={setVal("city")}
            serverError={fields.city?.[0]}
          />
          <ValidatedField
            kind="place"
            id="cp-state"
            label="State"
            required
            value={v.state}
            onChange={setVal("state")}
            serverError={fields.state?.[0]}
          />
          <ValidatedField
            kind="pincode"
            id="cp-pin"
            label="PIN code"
            required
            value={v.pincode}
            onChange={setVal("pincode")}
            serverError={fields.pincode?.[0]}
          />
          <Field
            label="Date of birth (optional)"
            htmlFor="cp-dob"
            error={fields.dateOfBirth?.[0] ?? dobMsg ?? undefined}
          >
            <Input
              id="cp-dob"
              type="date"
              min={MIN_DOB}
              max={latestAdultDob()}
              value={v.dateOfBirth}
              onChange={set("dateOfBirth")}
            />
          </Field>
          <ValidatedField
            kind="pan"
            id="cp-pan"
            label="PAN"
            required
            value={v.pan}
            onChange={setVal("pan")}
            serverError={fields.pan?.[0]}
          />
          <ValidatedField
            kind="aadhaar"
            id="cp-aadhaar"
            label="Aadhaar number"
            required
            value={v.aadhaar}
            onChange={setVal("aadhaar")}
            serverError={fields.aadhaar?.[0]}
          />
          <Field label="Profession (optional)" htmlFor="cp-prof" error={fields.profession?.[0]}>
            <Select id="cp-prof" value={v.profession} onChange={set("profession")}>
              <option value="">Select…</option>
              {PROFESSIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </Field>
        </FormSection>

        <FormSection
          title="Bank details for payouts"
          description="Commission payouts are paid to this account."
        >
          <ValidatedField
            kind="name"
            id="cp-holder"
            label="Account holder name"
            required
            value={v.bankAccountHolder}
            onChange={setVal("bankAccountHolder")}
            serverError={fields.bankAccountHolder?.[0]}
          />
          <ValidatedField
            kind="bankAccount"
            id="cp-acct"
            label="Account number"
            required
            value={v.bankAccountNumber}
            onChange={setVal("bankAccountNumber")}
            serverError={fields.bankAccountNumber?.[0]}
            hint="6-20 digits"
          />
          <ValidatedField
            kind="ifsc"
            id="cp-ifsc"
            label="IFSC"
            required
            value={v.bankIfsc}
            onChange={setVal("bankIfsc")}
            serverError={fields.bankIfsc?.[0]}
            hint="e.g. HDFC0001234"
          />
          <Field label="Bank name (optional)" htmlFor="cp-bank" error={fields.bankName?.[0]}>
            <Input id="cp-bank" maxLength={120} value={v.bankName} onChange={set("bankName")} />
          </Field>
        </FormSection>

        <FormSection title="Nominee">
          <ValidatedField
            kind="name"
            id="cp-nname"
            label="Nominee name"
            required
            value={v.nomineeName}
            onChange={setVal("nomineeName")}
            serverError={fields.nomineeName?.[0]}
          />
          <Field
            label="Relationship (optional)"
            htmlFor="cp-nrel"
            error={fields.nomineeRelationship?.[0]}
          >
            <Input
              id="cp-nrel"
              maxLength={60}
              value={v.nomineeRelationship}
              onChange={set("nomineeRelationship")}
            />
          </Field>
          <ValidatedField
            kind="mobile"
            id="cp-nphone"
            label="Nominee mobile (optional)"
            value={v.nomineePhone}
            onChange={setVal("nomineePhone")}
            serverError={fields.nomineePhone?.[0]}
          />
        </FormSection>

        <FormSection title="Documents" description="PDF, JPEG or PNG, up to 5 MB each.">
          {docError && (
            <div className="sm:col-span-2">
              <Alert tone="error">{docError}</Alert>
            </div>
          )}
          {app.documentTypes.map((t) => {
            const d = uploaded(t.id);
            return (
              <div key={t.id} className="border-line rounded-lg border p-3" data-testid="doc-slot">
                <p className="text-label text-ink">
                  {t.label} {t.required && <span className="text-alert">*</span>}
                </p>
                <p className="text-muted mt-0.5 truncate text-[13px]">
                  {d ? `Uploaded: ${d.filename}` : "Not uploaded yet"}
                </p>
                <label className="text-primary mt-2 inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold">
                  <Upload className="h-4 w-4" aria-hidden />
                  {uploading === t.id ? "Uploading…" : d ? "Replace" : "Upload"}
                  <input
                    type="file"
                    className="sr-only"
                    accept="application/pdf,image/jpeg,image/png"
                    disabled={uploading !== null}
                    aria-label={`Upload ${t.label}`}
                    onChange={(e) => {
                      void upload(t.id, e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            );
          })}
        </FormSection>

        {app.joiningFee > 0 && (
          <FormSection
            title="Joining fee"
            description={`Joining fee: ₹${app.joiningFee.toLocaleString("en-IN")}. Enter the payment you made; Accounts will verify it.`}
          >
            <Field label="Payment mode" htmlFor="cp-fmode" error={fields.feeMode?.[0]}>
              <Select id="cp-fmode" value={v.feeMode} onChange={set("feeMode")}>
                <option value="">Select a payment mode…</option>
                {app.feeModes.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            <ValidatedField
              kind="bankRef"
              id="cp-fref"
              label="Payment reference / UTR"
              required
              value={v.feeReference}
              onChange={setVal("feeReference")}
              serverError={fields.feeReference?.[0]}
            />
            <Field
              label="Paid on"
              htmlFor="cp-fdate"
              error={fields.feePaidOn?.[0] ?? paidOnMsg ?? undefined}
            >
              <Input
                id="cp-fdate"
                type="date"
                max={todayIst()}
                value={v.feePaidOn}
                onChange={set("feePaidOn")}
              />
            </Field>
          </FormSection>
        )}

        {!docsOk && (
          <p className="text-muted text-[13px]">Upload every document marked * to submit.</p>
        )}
        <Button type="submit" loading={busy} disabled={!ready} className="w-full sm:w-auto">
          Submit and activate my account
        </Button>
      </form>
    </Card>
  );
}
