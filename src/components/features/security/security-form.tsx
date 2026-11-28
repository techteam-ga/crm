"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Badge, Button, Card, CardHeader, Checkbox, Field, Input } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  digitsFor,
  intRangeError,
  rangeHint,
  sanitizeInt,
  SECURITY_BOUNDS,
  type SecurityKey,
} from "@/lib/form-rules";

export type SecurityValues = {
  sessionTimeoutMinutes: number;
  maxFailedLogins: number;
  lockoutMinutes: number;
  passwordMinLength: number;
  lockoutIsPlaceholder: boolean;
};

export function SecurityForm({ initial, canEdit }: { initial: SecurityValues; canEdit: boolean }) {
  const router = useRouter();
  const [v, setV] = useState({
    sessionTimeoutMinutes: String(initial.sessionTimeoutMinutes),
    maxFailedLogins: String(initial.maxFailedLogins),
    lockoutMinutes: String(initial.lockoutMinutes),
    passwordMinLength: String(initial.passwordMinLength),
  });
  const [confirmed, setConfirmed] = useState(false);
  const [placeholder, setPlaceholder] = useState(initial.lockoutIsPlaceholder);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k: SecurityKey) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setV({ ...v, [k]: sanitizeInt(e.target.value, digitsFor(SECURITY_BOUNDS[k])) });
  /** Server error first, else the same range rule the server applies (bounds read from securitySettingsSchema). */
  const errOf = (k: SecurityKey) =>
    fields[k]?.[0] ?? intRangeError(v[k], SECURITY_BOUNDS[k]) ?? undefined;
  const allOk = (Object.keys(SECURITY_BOUNDS) as SecurityKey[]).every(
    (k) => intRangeError(v[k], SECURITY_BOUNDS[k]) === null,
  );
  const inputProps = (k: SecurityKey) => ({
    inputMode: "numeric" as const,
    maxLength: digitsFor(SECURITY_BOUNDS[k]),
    disabled: !canEdit,
    value: v[k],
    onChange: set(k),
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!allOk) return;
    setBusy(true);
    setError(null);
    setFields({});
    setOk(false);
    try {
      const res = await api<SecurityValues>("/settings/security", {
        method: "PUT",
        body: {
          sessionTimeoutMinutes: Number(v.sessionTimeoutMinutes),
          maxFailedLogins: Number(v.maxFailedLogins),
          lockoutMinutes: Number(v.lockoutMinutes),
          passwordMinLength: Number(v.passwordMinLength),
          lockoutConfirmed: confirmed,
        },
      });
      setPlaceholder(res.lockoutIsPlaceholder);
      setConfirmed(false);
      setOk(true);
      router.refresh();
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
    <form onSubmit={submit} noValidate className="max-w-3xl space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      {ok && (
        <Alert tone="success">
          Security settings saved. Changes apply to new requests immediately.
        </Alert>
      )}
      <Card className="space-y-4">
        <CardHeader
          title="Session"
          description="How long an idle session stays signed in."
          className="mb-0"
        />
        <Field
          label="Inactivity timeout (minutes)"
          htmlFor="ss-timeout"
          hint={`Users are signed out after this long without activity. SRS default: 30 (configurable). ${rangeHint(SECURITY_BOUNDS.sessionTimeoutMinutes)}`}
          error={errOf("sessionTimeoutMinutes")}
        >
          <Input id="ss-timeout" {...inputProps("sessionTimeoutMinutes")} />
        </Field>
      </Card>
      <Card className="space-y-4">
        <CardHeader
          title="Sign-in protection"
          description="Temporary lock after repeated failed sign-ins."
          className="mb-0"
        />
        <Field
          label="Failed login attempts before lock"
          htmlFor="ss-attempts"
          hint={`SRS default: 5 (configurable). ${rangeHint(SECURITY_BOUNDS.maxFailedLogins)}`}
          error={errOf("maxFailedLogins")}
        >
          <Input id="ss-attempts" {...inputProps("maxFailedLogins")} />
        </Field>
        <div className="space-y-2">
          <Field
            label="Temporary lockout duration (minutes)"
            htmlFor="ss-lockout"
            hint={rangeHint(SECURITY_BOUNDS.lockoutMinutes)}
            error={errOf("lockoutMinutes")}
          >
            <Input id="ss-lockout" {...inputProps("lockoutMinutes")} />
          </Field>
          {placeholder ? (
            <>
              <Alert tone="warning">
                <Badge tone="partial" className="mr-2">
                  TEMPORARY DEFAULT
                </Badge>
                <strong>Awaiting client confirmation.</strong> The SRS does not specify a lock
                duration (FR-AUT-006); this is a development value, not a confirmed business rule.
              </Alert>
              {canEdit && (
                <label className="flex items-start gap-2 text-[14px]">
                  <Checkbox
                    className="mt-1"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  <span>
                    The client has confirmed this lockout duration (clears the “awaiting
                    confirmation” flag when saved)
                  </span>
                </label>
              )}
            </>
          ) : (
            <Badge tone="paid">Confirmed by client</Badge>
          )}
        </div>
      </Card>
      <Card className="space-y-4">
        <CardHeader
          title="Password policy"
          description="Applies to new and changed passwords."
          className="mb-0"
        />
        <Field
          label="Minimum password length"
          htmlFor="ss-minlen"
          hint={`Passwords must also contain letters and numbers. Cannot be set below the SRS minimum of 8. ${rangeHint(SECURITY_BOUNDS.passwordMinLength)}`}
          error={errOf("passwordMinLength")}
        >
          <Input id="ss-minlen" {...inputProps("passwordMinLength")} />
        </Field>
      </Card>
      {canEdit ? (
        <Button type="submit" loading={busy} disabled={!allOk}>
          Save Settings
        </Button>
      ) : (
        <Alert tone="info">You can view these settings but not change them.</Alert>
      )}
    </form>
  );
}
