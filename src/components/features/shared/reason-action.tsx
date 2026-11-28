"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Alert, Button, Dialog, Field, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { REASON_MAX, REASON_MIN, reasonError } from "@/lib/finance-form-rules";

/**
 * One consequential action that needs a written reason (void an expense, reverse a payment). The button is a convenience: the API route and the
 * database function re-check permission, state and the reason. In preview mode (`previewDone`) nothing is sent: used by the fixture screens.
 */
export function ReasonAction({
  label,
  title,
  endpoint,
  confirmLabel,
  testId,
  children,
  variant = "danger",
  previewDone,
}: {
  label: string;
  title: string;
  /** API path without /api/v1, e.g. "/expenses/<id>/void". */
  endpoint: string;
  confirmLabel: string;
  testId: string;
  children: ReactNode;
  variant?: "danger" | "outline";
  previewDone?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  // same rule as reasonSchema on the server (3-500 characters after trimming)
  const localError = reasonError(reason);
  const ok = localError === null;

  async function submit() {
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    setFieldError(null);
    try {
      if (previewDone) {
        setDone(previewDone);
        setOpen(false);
      } else {
        await api(endpoint, { method: "POST", body: { reason: reason.trim() } });
        setOpen(false);
        router.refresh();
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
      if (e instanceof ApiError) setFieldError(e.fields?.reason?.[0] ?? null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} data-testid={testId}>
        {label}
      </Button>
      {done && (
        <p role="status" className="text-success text-[13px]" data-testid={`${testId}-done`}>
          {done}
        </p>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant={variant === "danger" ? "danger" : "primary"}
              loading={busy}
              disabled={!ok}
              onClick={submit}
              data-testid={`${testId}-confirm`}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {error && <Alert tone="error">{error}</Alert>}
          <div className="text-muted text-[13px]">{children}</div>
          <Field
            label="Reason"
            htmlFor={`${testId}-reason`}
            hint={`Required, ${REASON_MIN} to ${REASON_MAX} characters. Kept in the audit log.`}
            error={fieldError ?? (touched ? (localError ?? undefined) : undefined)}
          >
            <Textarea
              id={`${testId}-reason`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onBlur={() => setTouched(true)}
              rows={3}
              maxLength={REASON_MAX}
              disabled={busy}
            />
          </Field>
        </div>
      </Dialog>
    </>
  );
}
