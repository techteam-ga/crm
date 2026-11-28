"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Badge, Button, Card, CardHeader, Input } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  RULE_LIMITS,
  SETTING_LIMIT,
  SETTING_META,
  isCommissionSettingKey,
  maxLengthOf,
  ruleError,
  sanitizeLimited,
  settingValueError,
} from "@/lib/rank-rules-form";
import type { RankRule, SettingItem } from "@/lib/sales-team";

type Draft = Record<
  keyof Omit<RankRule, "rankId" | "code" | "name" | "level" | "approvalRequired">,
  string
>;
const COMMISSION_FIELDS: { key: keyof Draft; label: string; unit?: string }[] = [
  { key: "directPct", label: "Direct", unit: "%" },
  { key: "leadershipPct", label: "Leadership", unit: "%" },
  { key: "reviewMonths", label: "Review period", unit: "months" },
];
const PROMOTION_FIELDS: { key: keyof Draft; label: string; unit?: string }[] = [
  { key: "salesTarget", label: "Sales target", unit: "plots" },
  { key: "achievePercent", label: "Achieve", unit: "%" },
  { key: "teamRequired", label: "Juniors" },
  { key: "activeRequired", label: "Active juniors" },
  { key: "eligibleRequired", label: "Eligible juniors" },
];
const FIELDS = [...COMMISSION_FIELDS, ...PROMOTION_FIELDS];
const toDraft = (r: RankRule): Draft =>
  Object.fromEntries(FIELDS.map((f) => [f.key, r[f.key] === null ? "" : String(r[f.key])])) as Draft;
const num = (s: string) => (s.trim() === "" ? null : Number(s));
const sameDraft = (a: Draft, b: Draft) => FIELDS.every((f) => num(a[f.key]) === num(b[f.key]));
const hint = (key: keyof Draft) => {
  const l = RULE_LIMITS[key];
  return `${l.min}–${l.max}${l.decimals ? ", up to 2 decimals" : ""}`;
};

/**
 * Commission Rules (P37) and Promotion Targets (P38): every value is data in the database. Empty = "Needs a rule" (not decided by the client), and nothing
 * is calculated from it. Saved per rank, validated here, by the server and by the database, and audited. Table on wide screens, one card per rank below.
 */
export function RankRulesEditor({ ranks, settings }: { ranks: RankRule[]; settings: SettingItem[] }) {
  const router = useRouter();
  const [saved, setSaved] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(ranks.map((r) => [r.rankId, toDraft(r)])),
  );
  const [drafts, setDrafts] = useState<Record<string, Draft>>(saved);
  const [savedSets, setSavedSets] = useState<Record<string, string>>(() =>
    Object.fromEntries(settings.map((s) => [s.key, String(s.value)])),
  );
  const [sets, setSets] = useState<Record<string, string>>(savedSets);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const setCell = (rankId: string, key: keyof Draft, raw: string) =>
    setDrafts((d) => ({
      ...d,
      [rankId]: { ...d[rankId], [key]: sanitizeLimited(raw, RULE_LIMITS[key]) },
    }));

  async function saveRank(r: RankRule) {
    const d = drafts[r.rankId];
    for (const f of FIELDS) {
      const msg = ruleError(f.key, d[f.key]);
      if (msg) return setNote({ tone: "error", text: `${r.code} · ${f.label}: ${msg}` });
    }
    setBusy(r.rankId);
    setNote(null);
    try {
      await api(`/settings/commission/ranks/${r.rankId}`, {
        method: "PUT",
        body: Object.fromEntries(FIELDS.map((f) => [f.key, num(d[f.key])])),
      });
      setSaved((s) => ({ ...s, [r.rankId]: d }));
      setNote({ tone: "success", text: `${r.code} ${r.name} saved.` });
      router.refresh();
    } catch (e) {
      setNote({
        tone: "error",
        text: `${r.code}: ${e instanceof ApiError ? e.message : "Request failed. Please try again."}`,
      });
    } finally {
      setBusy(null);
    }
  }

  async function saveSetting(s: SettingItem) {
    const msg = settingValueError(s.key, sets[s.key]);
    const label = isCommissionSettingKey(s.key) ? SETTING_META[s.key].label : s.key;
    if (msg) return setNote({ tone: "error", text: `${label}: ${msg}` });
    setBusy(s.key);
    setNote(null);
    try {
      await api("/settings/commission/setting", {
        method: "PUT",
        body: { key: s.key, value: Number(sets[s.key]) },
      });
      setSavedSets((v) => ({ ...v, [s.key]: sets[s.key] }));
      setNote({ tone: "success", text: `${label} saved.` });
      router.refresh();
    } catch (e) {
      setNote({
        tone: "error",
        text: `${label}: ${e instanceof ApiError ? e.message : "Request failed. Please try again."}`,
      });
    } finally {
      setBusy(null);
    }
  }

  const cell = (r: RankRule, f: { key: keyof Draft; label: string; unit?: string }, wide = false) => {
    const lim = RULE_LIMITS[f.key];
    const v = drafts[r.rankId][f.key];
    const err = ruleError(f.key, v);
    const id = `rr-${r.code}-${f.key}${wide ? "-m" : ""}`;
    return (
      <div className={wide ? "min-w-0" : undefined}>
        {wide && (
          <label htmlFor={id} className="text-muted mb-1 block text-[12px] font-medium">
            {f.label}
            {f.unit && <span className="font-normal"> ({f.unit})</span>}
          </label>
        )}
        <Input
          id={id}
          aria-label={`${r.code} ${f.label}`}
          aria-describedby={err ? `${id}-err` : undefined}
          invalid={!!err}
          title={err ?? hint(f.key)}
          inputMode={lim.decimals ? "decimal" : "numeric"}
          maxLength={maxLengthOf(lim)}
          className={wide ? "w-full" : "h-9 w-[5.5rem]"}
          placeholder="Not set"
          value={v}
          onChange={(e) => setCell(r.rankId, f.key, e.target.value)}
        />
        {err && (
          <p id={`${id}-err`} className="text-alert-ink mt-0.5 text-[11px]" role="alert">
            {err}
          </p>
        )}
      </div>
    );
  };

  const rowState = (r: RankRule) => {
    const ok = FIELDS.every((f) => !ruleError(f.key, drafts[r.rankId][f.key]));
    const dirty = !sameDraft(drafts[r.rankId], saved[r.rankId]);
    return { ok, dirty };
  };
  const saveButton = (r: RankRule, full = false) => {
    const { ok, dirty } = rowState(r);
    return (
      <Button
        size="sm"
        className={full ? "w-full sm:w-auto" : undefined}
        loading={busy === r.rankId}
        disabled={!ok || !dirty || (busy !== null && busy !== r.rankId)}
        onClick={() => saveRank(r)}
        data-testid="rule-save"
      >
        Save
      </Button>
    );
  };
  const rankTitle = (r: RankRule) => (
    <>
      <span className="font-semibold">{r.code}</span>{" "}
      <span className="text-muted font-normal">{r.name}</span>
      {rowState(r).dirty && (
        <Badge tone="pending" className="ml-2" data-testid="rule-dirty">
          Unsaved
        </Badge>
      )}
    </>
  );

  return (
    <div className="space-y-4">
      {note && (
        <Alert tone={note.tone} data-testid="rules-note">
          {note.text}
        </Alert>
      )}
      <p className="text-muted text-[13px]">
        An empty value means &ldquo;Needs a rule&rdquo;: nothing is calculated from it. A rank&apos;s
        promotion criteria are what it needs to reach the next rank.
      </p>

      {/* wide screens (>= 1536 px): one row per rank */}
      <Card className="hidden p-0 2xl:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]" data-testid="rules-table">
            <caption className="sr-only">Commission rules and promotion targets by rank</caption>
            <thead className="bg-table-head border-line border-b">
              <tr className="text-muted text-[12px]">
                <th scope="col" rowSpan={2} className="px-3 py-2 text-left font-medium">
                  Rank
                </th>
                <th scope="colgroup" colSpan={3} className="border-line border-l px-2 pt-2 text-left font-semibold">
                  Commission
                </th>
                <th scope="colgroup" colSpan={5} className="border-line border-l px-2 pt-2 text-left font-semibold">
                  Promotion criteria
                </th>
                <th rowSpan={2} className="px-3 py-2">
                  <span className="sr-only">Save</span>
                </th>
              </tr>
              <tr className="text-muted text-[12px]">
                {FIELDS.map((f, i) => (
                  <th
                    key={f.key}
                    scope="col"
                    className={`px-2 pb-2 text-left font-medium ${i === 0 || i === 3 ? "border-line border-l" : ""}`}
                  >
                    {f.label}
                    {f.unit && <span className="font-normal"> ({f.unit})</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ranks.map((r) => (
                <tr key={r.rankId} className="border-line border-b last:border-b-0" data-testid="rule-row">
                  <th scope="row" className="px-3 py-2 text-left align-top font-normal">
                    <div className="whitespace-nowrap">{rankTitle(r)}</div>
                    {r.approvalRequired && (
                      <div className="text-gold-ink mt-0.5 text-[12px]">Promotion needs approval</div>
                    )}
                  </th>
                  {FIELDS.map((f, i) => (
                    <td
                      key={f.key}
                      className={`px-2 py-1.5 align-top ${i === 0 || i === 3 ? "border-line border-l" : ""}`}
                    >
                      {cell(r, f)}
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right align-top">{saveButton(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* phones / tablets: one card per rank */}
      <div className="grid gap-3 md:grid-cols-2 2xl:hidden" data-testid="rules-cards">
        {ranks.map((r) => (
          <Card key={r.rankId} data-testid="rule-card">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-[15px]">{rankTitle(r)}</div>
                {r.approvalRequired && (
                  <div className="text-gold-ink text-[12px]">Promotion needs approval</div>
                )}
              </div>
            </div>
            <div className="text-muted mb-1.5 text-[12px] font-semibold tracking-wide uppercase">
              Commission
            </div>
            <div className="mb-3 grid grid-cols-3 gap-2">{COMMISSION_FIELDS.map((f) => <div key={f.key}>{cell(r, f, true)}</div>)}</div>
            <div className="text-muted mb-1.5 text-[12px] font-semibold tracking-wide uppercase">
              Promotion criteria
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {PROMOTION_FIELDS.map((f) => (
                <div key={f.key}>{cell(r, f, true)}</div>
              ))}
            </div>
            {saveButton(r, true)}
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Incentive, sponsor and career settings" />
        <ul className="divide-line divide-y">
          {settings.map((s) => {
            const meta = isCommissionSettingKey(s.key) ? SETTING_META[s.key] : null;
            const lim = meta?.limit ?? SETTING_LIMIT;
            const err = settingValueError(s.key, sets[s.key]);
            const dirty = Number(sets[s.key]) !== Number(savedSets[s.key]) || sets[s.key].trim() === "";
            const id = `cs-${s.key.replace(/\W/g, "-")}`;
            return (
              <li
                key={s.key}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
                data-testid="setting-row"
              >
                <div className="min-w-0 flex-1 basis-60">
                  <label htmlFor={id} className="text-[14px] font-medium">
                    {meta?.label ?? s.key}
                  </label>
                  {s.description && <div className="text-muted text-[12px]">{s.description}</div>}
                  {s.isPlaceholder && (
                    <Badge tone="pending" className="mt-1">
                      Placeholder – client to confirm
                    </Badge>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1 max-sm:w-full max-sm:items-stretch">
                  <div className="flex items-center gap-2">
                    {meta?.unit === "₹" && <span className="text-muted text-[13px]">₹</span>}
                    <Input
                      id={id}
                      aria-describedby={err ? `${id}-err` : undefined}
                      invalid={!!err}
                      title={err ?? `${lim.min}–${lim.max}`}
                      inputMode={lim.decimals ? "decimal" : "numeric"}
                      maxLength={maxLengthOf(lim)}
                      className="h-9 w-28 max-sm:flex-1"
                      value={sets[s.key]}
                      onChange={(e) => setSets({ ...sets, [s.key]: sanitizeLimited(e.target.value, lim) })}
                    />
                    {meta && meta.unit !== "₹" && <span className="text-muted w-10 text-[13px]">{meta.unit}</span>}
                    <Button
                      size="sm"
                      variant="outline"
                      loading={busy === s.key}
                      disabled={!!err || !dirty || (busy !== null && busy !== s.key)}
                      onClick={() => saveSetting(s)}
                      data-testid="setting-save"
                    >
                      Save
                    </Button>
                  </div>
                  {err && (
                    <p id={`${id}-err`} className="text-alert-ink text-[11px]" role="alert">
                      {err}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
