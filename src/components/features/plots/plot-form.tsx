"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Checkbox, Dialog, Field, Input, Select } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  FACING_MAX,
  FACING_OPTIONS,
  FACING_OTHER,
  facingFromState,
  facingToState,
  PLOT_MONEY_LIMITS,
  plotMoneyError,
} from "@/lib/plot-facing";
import type { PlotView } from "@/lib/plots";
import {
  isValidPlotNo,
  isValidPlotSize,
  sanitizeMoney,
  sanitizePlotNo,
  sanitizePlotSize,
} from "@/lib/validators";

/**
 * Add / edit a plot (FR-PLT-001). Fields are exactly the SRS list: Plot No., Size, Area, Rate, Facing, Corner Plot,
 * Premium Charges. Units and rate basis are NOT defined by the SRS, so none are assumed here. Facing is picked from the
 * eight compass directions or "Other" (free text, still stored as text; see src/lib/plot-facing.ts).
 * Status is deliberately absent: it is changed only through Block / Unblock.
 */
export function PlotFormDialog({
  projectId,
  editing,
  onClose,
  onSaved,
}: {
  projectId: string;
  editing: PlotView | "new" | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const router = useRouter();
  const plot = editing && editing !== "new" ? editing : null;
  const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const [v, setV] = useState({
    plotNo: plot?.plotNo ?? "",
    size: plot?.size ?? "",
    area: str(plot?.area),
    rate: str(plot?.rate),
    isCorner: plot?.isCorner ?? false,
    premium: str(plot?.premium),
  });
  const [facing, setFacing] = useState(() => facingToState(plot?.facing));
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: "plotNo" | "size") => (e: React.ChangeEvent<HTMLInputElement>) =>
    setV((p) => ({
      ...p,
      [k]: k === "plotNo" ? sanitizePlotNo(e.target.value) : sanitizePlotSize(e.target.value),
    }));
  /** Shared money sanitiser: digits and one dot, at most 2 decimals, integer digits capped to what the server column holds. */
  const setNum = (k: "area" | "rate" | "premium") => (e: React.ChangeEvent<HTMLInputElement>) =>
    setV((p) => ({ ...p, [k]: sanitizeMoney(e.target.value, PLOT_MONEY_LIMITS[k]) }));
  const blur = (k: string) => () => setTouched((t) => ({ ...t, [k]: true }));
  const moneyErr = {
    area: plotMoneyError("area", v.area),
    rate: plotMoneyError("rate", v.rate),
    premium: plotMoneyError("premium", v.premium),
  };
  const facingErr =
    facing.choice === FACING_OTHER && !facing.other.trim()
      ? "Enter the facing, or pick a direction."
      : null;
  const plotNoErr = !v.plotNo.trim()
    ? "Required"
    : isValidPlotNo(v.plotNo)
      ? null
      : "Use letters, numbers, space, dot, slash or hyphen only.";
  const sizeErr =
    v.size.trim() && !isValidPlotSize(v.size) ? "Use letters, numbers and x * . / - only." : null;
  const valid =
    !plotNoErr && !sizeErr && !moneyErr.area && !moneyErr.rate && !moneyErr.premium && !facingErr;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setError(null);
    const num = (key: "area" | "rate" | "premium") =>
      v[key].trim() === "" ? null : Number(v[key]);
    const body = {
      plotNo: v.plotNo.trim(),
      size: v.size.trim() || null,
      area: num("area"),
      rate: num("rate"),
      facing: facingFromState(facing),
      isCorner: v.isCorner,
      premium: num("premium"),
    };
    setFields({});
    setBusy(true);
    try {
      if (plot) await api(`/plots/${plot.id}`, { method: "PATCH", body });
      else await api(`/projects/${projectId}/plots`, { body });
      onSaved?.();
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
      title={plot ? `Edit plot ${plot.plotNo}` : "Add plot"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="plot-form" loading={busy} disabled={!valid}>
            Save
          </Button>
        </>
      }
    >
      <form id="plot-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field
          label="Plot No."
          htmlFor="pl-no"
          error={fields.plotNo?.[0] ?? (touched.plotNo ? (plotNoErr ?? undefined) : undefined)}
        >
          <Input
            id="pl-no"
            required
            maxLength={30}
            placeholder="e.g. A-12"
            value={v.plotNo}
            onChange={set("plotNo")}
            onBlur={blur("plotNo")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Size"
            htmlFor="pl-size"
            error={fields.size?.[0] ?? (touched.size ? (sizeErr ?? undefined) : undefined)}
          >
            <Input
              id="pl-size"
              maxLength={40}
              placeholder="e.g. 30x40 ft"
              value={v.size}
              onChange={set("size")}
              onBlur={blur("size")}
            />
          </Field>
          <Field
            label="Area"
            htmlFor="pl-area"
            error={fields.area?.[0] ?? (touched.area ? (moneyErr.area ?? undefined) : undefined)}
          >
            <Input
              id="pl-area"
              inputMode="decimal"
              placeholder="0.00"
              value={v.area}
              onChange={setNum("area")}
              onBlur={blur("area")}
            />
          </Field>
          <Field
            label="Rate"
            htmlFor="pl-rate"
            error={fields.rate?.[0] ?? (touched.rate ? (moneyErr.rate ?? undefined) : undefined)}
          >
            <Input
              id="pl-rate"
              inputMode="decimal"
              placeholder="0.00"
              value={v.rate}
              onChange={setNum("rate")}
              onBlur={blur("rate")}
            />
          </Field>
          <Field label="Facing" htmlFor="pl-facing" error={fields.facing?.[0]}>
            <Select
              id="pl-facing"
              value={facing.choice}
              onChange={(e) => setFacing((f) => ({ ...f, choice: e.target.value }))}
            >
              <option value="">Select facing…</option>
              {FACING_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
              <option value={FACING_OTHER}>Other</option>
            </Select>
          </Field>
          <Field
            label="Premium Charges"
            htmlFor="pl-prem"
            error={
              fields.premium?.[0] ?? (touched.premium ? (moneyErr.premium ?? undefined) : undefined)
            }
          >
            <Input
              id="pl-prem"
              inputMode="decimal"
              placeholder="0.00"
              value={v.premium}
              onChange={setNum("premium")}
              onBlur={blur("premium")}
            />
          </Field>
          {facing.choice === FACING_OTHER && (
            <Field
              label="Other facing"
              htmlFor="pl-facing-other"
              error={touched.facingOther ? (facingErr ?? undefined) : undefined}
            >
              <Input
                id="pl-facing-other"
                maxLength={FACING_MAX}
                placeholder="e.g. Park facing"
                value={facing.other}
                onChange={(e) => setFacing((f) => ({ ...f, other: e.target.value }))}
                onBlur={blur("facingOther")}
              />
            </Field>
          )}
        </div>
        <label className="flex items-center gap-2 text-[14px]">
          <Checkbox
            checked={v.isCorner}
            onChange={(e) => setV({ ...v, isCorner: e.target.checked })}
          />{" "}
          Corner plot
        </label>
        {!plot && <p className="text-muted text-[13px]">New plots start as Available.</p>}
      </form>
    </Dialog>
  );
}

/** Block / Unblock confirmation (FR-PLT-006). The server re-validates the transition. */
export function BlockDialog({ plot, onClose }: { plot: PlotView | null; onClose: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocking = plot?.status === "available";
  async function run() {
    if (!plot) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/plots/${plot.id}`, {
        method: "PATCH",
        body: { status: blocking ? "blocked" : "available" },
      });
      router.refresh();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={!!plot}
      onClose={onClose}
      title={plot ? `${blocking ? "Block" : "Unblock"} plot ${plot.plotNo}?` : ""}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={blocking ? "danger" : "primary"} loading={busy} onClick={run}>
            {blocking ? "Block plot" : "Unblock plot"}
          </Button>
        </>
      }
    >
      {error && (
        <Alert tone="error" className="mb-3">
          {error}
        </Alert>
      )}
      <p className="text-muted">
        {blocking
          ? "A blocked plot is not available for sale."
          : "The plot will become Available for sale again."}
      </p>
    </Dialog>
  );
}
