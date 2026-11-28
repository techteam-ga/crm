"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, CardHeader, Checkbox, Field, Input, Select } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  digitsFor,
  intRangeError,
  PENALTY_GRACE,
  PENALTY_PERCENT_MAX,
  penaltyValueError,
  rangeHint,
  sanitizeInt,
} from "@/lib/form-rules";
import { sanitizeMoney } from "@/lib/validators";
import {
  PENALTY_RULE_LABEL,
  PENALTY_RULES,
  type PenaltyRule,
  type PenaltySettingsView,
} from "@/lib/penalty";

/**
 * Settings > Late Penalty (BRD P39 / FR-ACC-005 / FR-SET-004). Toggle + rule + value + grace days. Every default is a PLACEHOLDER (CD-9) and the penalty is
 * OFF until enabled. The daily EMI check applies it; nothing here touches existing payments or instalments. Without the edit permission the controls
 * are read-only (the API and the database enforce the same rule). `preview` = fixture screens (nothing is sent).
 */
export function PenaltySettings({
  initial,
  canEdit,
  preview = false,
}: {
  initial: PenaltySettingsView;
  canEdit: boolean;
  preview?: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [rule, setRule] = useState<PenaltyRule>(initial.ruleType);
  const [value, setValue] = useState(String(initial.value));
  const [grace, setGrace] = useState(String(initial.graceDays));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState(false);

  const num = Number(value);
  // Same rules as penaltySettingsSchema (percent ≤ 100, above 0 to enable, grace 0-365 whole days).
  const valueErr = penaltyValueError(value, rule, enabled);
  const graceErr = intRangeError(grace, PENALTY_GRACE);
  const valueOk = valueErr === null;
  const graceOk = graceErr === null;
  const dirty =
    enabled !== initial.enabled ||
    rule !== initial.ruleType ||
    num !== initial.value ||
    Number(grace) !== initial.graceDays;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || busy || !valueOk || !graceOk) return;
    setBusy(true);
    setError(null);
    setFields({});
    setSaved(false);
    try {
      if (!preview)
        await api("/settings/penalty", {
          method: "PUT",
          body: { enabled, ruleType: rule, value: num, graceDays: Number(grace) },
        });
      setSaved(true);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="max-w-3xl space-y-4">
      <Alert tone="warning">
        <strong>Placeholder rule – client to confirm (CD-9).</strong> The late-payment penalty is
        optional and OFF by default. When enabled, the daily EMI check charges ONE penalty per late
        instalment (after the grace days) as a debit in the customer ledger.
      </Alert>
      {error && <Alert tone="error">{error}</Alert>}
      {saved && (
        <Alert tone="success" data-testid="penalty-saved">
          Late penalty settings saved{preview ? " (preview: nothing was sent)" : ""}.
        </Alert>
      )}
      {!enabled && (
        <Alert tone="info" data-testid="penalty-off">
          The late penalty is <strong>off</strong>: no penalty is charged.
        </Alert>
      )}
      <Card className="space-y-4">
        <CardHeader
          title="Late penalty"
          description="Applied only by the daily EMI check, and only while enabled."
          className="mb-0"
        />
        <label className="flex items-center gap-3 text-[14px]">
          <Checkbox
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            disabled={!canEdit || busy}
            data-testid="penalty-enabled"
          />
          <span>Enable late payment penalty</span>
        </label>
        <Field label="Rule" htmlFor="pen-rule" error={fields.ruleType?.[0]}>
          <Select
            id="pen-rule"
            value={rule}
            onChange={(e) => setRule(e.target.value as PenaltyRule)}
            disabled={!canEdit || busy}
          >
            {PENALTY_RULES.map((r) => (
              <option key={r} value={r}>
                {PENALTY_RULE_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={
            rule === "flat" ? "Amount per late instalment (₹)" : "Percent of the instalment (%)"
          }
          htmlFor="pen-value"
          hint={
            rule === "flat"
              ? "0 or more, at most 2 decimal places. Must be above 0 to enable."
              : `0 to ${PENALTY_PERCENT_MAX}, at most 2 decimal places. Must be above 0 to enable.`
          }
          error={fields.value?.[0] ?? valueErr ?? undefined}
        >
          <Input
            id="pen-value"
            inputMode="decimal"
            maxLength={rule === "flat" ? 15 : 6}
            placeholder="0.00"
            value={value}
            onChange={(e) =>
              setValue(sanitizeMoney(e.target.value, { maxIntDigits: rule === "flat" ? 12 : 3 }))
            }
            disabled={!canEdit || busy}
          />
        </Field>
        <Field
          label="Grace days"
          htmlFor="pen-grace"
          hint={`Whole days after the due date before an instalment counts as late. ${rangeHint(PENALTY_GRACE)}`}
          error={fields.graceDays?.[0] ?? graceErr ?? undefined}
        >
          <Input
            id="pen-grace"
            inputMode="numeric"
            maxLength={digitsFor(PENALTY_GRACE)}
            value={grace}
            onChange={(e) => setGrace(sanitizeInt(e.target.value, digitsFor(PENALTY_GRACE)))}
            disabled={!canEdit || busy}
          />
        </Field>
        {canEdit ? (
          <div className="flex justify-end">
            <Button
              type="submit"
              loading={busy}
              disabled={!dirty || !valueOk || !graceOk}
              data-testid="penalty-save"
            >
              Save
            </Button>
          </div>
        ) : (
          <p className="text-muted text-[13px]">You can view these settings but not change them.</p>
        )}
      </Card>
    </form>
  );
}
