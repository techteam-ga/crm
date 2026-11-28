"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  StatusBadge,
  Textarea,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { formatDate, formatDay } from "@/lib/format";
import type { CareerProgress, PromotionRequestItem } from "@/lib/sales-team";

/** Target Progress (FR-CAR-006): target, achieved, pending and % for the current review window, plus every promotion criterion. */
export function TargetProgress({
  progress: p,
  associateId,
  canProcess,
}: {
  progress: CareerProgress;
  associateId: string;
  canProcess: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  async function process() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ outcome: string }>(`/associates/${associateId}/promote`, { body: {} });
      setMsg({
        tone: "success",
        text:
          r.outcome === "promoted"
            ? "Promoted. The rank history was updated."
            : "Sent to Management for approval.",
      });
      router.refresh();
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Request failed." });
    } finally {
      setBusy(false);
    }
  }
  const pctNum = p.percent ?? 0;
  return (
    <Card data-testid="target-progress">
      <CardHeader
        title={`Target progress — ${p.rank.code}`}
        description={
          p.windowStart && p.windowEnd
            ? `Review period ${formatDay(p.windowStart)} – ${formatDay(p.windowEnd)}`
            : "No review period is set for this rank."
        }
      />
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div>
          <div className="text-muted text-[13px]">Target</div>
          <div className="text-kpi" data-testid="tp-target">
            {p.targetNeeded ?? "—"}
          </div>
        </div>
        <div>
          <div className="text-muted text-[13px]">Achieved</div>
          <div className="text-kpi" data-testid="tp-achieved">
            {p.sales}
          </div>
        </div>
        <div>
          <div className="text-muted text-[13px]">Pending</div>
          <div className="text-kpi" data-testid="tp-pending">
            {p.pending ?? "—"}
          </div>
        </div>
        <div>
          <div className="text-muted text-[13px]">Completed</div>
          <div className="text-kpi" data-testid="tp-percent">
            {p.percent === null ? "—" : `${p.percent}%`}
          </div>
        </div>
      </div>
      {p.percent !== null && (
        <div
          className="bg-page mt-3 h-2 overflow-hidden rounded-full"
          role="progressbar"
          aria-valuenow={pctNum}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="bg-primary h-full" style={{ width: `${Math.min(100, pctNum)}%` }} />
        </div>
      )}

      <div className="mt-5">
        {p.nextRank ? (
          <>
            <h3 className="text-label mb-2">
              Criteria for {p.rank.code} → {p.nextRank.code}
              {p.approvalRequired && (
                <span className="text-muted font-normal"> (needs Management approval)</span>
              )}
            </h3>
            {p.needsRule && (
              <Alert tone="warning" data-testid="needs-rule">
                Needs a rule: the target for this rank is set by the company and has not been
                entered yet, so promotion is not evaluated.
              </Alert>
            )}
            <ul className="divide-line mt-2 divide-y" data-testid="criteria">
              {p.criteria.map((c) => (
                <li
                  key={c.key}
                  className="flex items-center justify-between gap-3 py-2 text-[14px]"
                >
                  <span className="min-w-0">{c.label}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="whitespace-nowrap tabular-nums">
                      {c.actual} / {c.required ?? "—"}
                    </span>
                    {c.evaluable ? (
                      <StatusBadge tone={c.met ? "paid" : "partial"}>
                        {c.met ? "Met" : "Not yet"}
                      </StatusBadge>
                    ) : (
                      <StatusBadge tone="neutral">Needs a rule</StatusBadge>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Badge tone={p.eligible ? "paid" : "neutral"} data-testid="eligible">
                {p.eligible ? "Eligible for promotion" : "Not eligible yet"}
              </Badge>
              {p.pendingRequest && (
                <span className="text-muted text-[13px]">
                  Approval to {p.pendingRequest.toRank} requested{" "}
                  {formatDate(p.pendingRequest.requestedAt)}.
                </span>
              )}
              {canProcess && p.eligible && !p.pendingRequest && (
                <Button loading={busy} onClick={process}>
                  Process promotion to {p.nextRank.code}
                </Button>
              )}
            </div>
          </>
        ) : (
          <p className="text-muted text-[14px]">This is the highest rank.</p>
        )}
      </div>
    </Card>
  );
}

/** Promotion requests waiting for / decided by Management (FR-CAR-007, FR-NOT-005). */
export function PromotionRequests({
  items,
  canDecide,
}: {
  items: PromotionRequestItem[];
  canDecide: boolean;
}) {
  const router = useRouter();
  const [dlg, setDlg] = useState<{ id: string; approve: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function decide() {
    if (!dlg) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/promotions/${dlg.id}/decide`, {
        body: { approve: dlg.approve, note: note.trim() || undefined },
      });
      setDlg(null);
      setNote("");
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card data-testid="promotion-requests">
      <CardHeader
        title="Promotion approvals"
        description="Promotions that need Management approval."
      />
      {items.length === 0 ? (
        <EmptyState title="No promotion requests" description="Nothing is waiting for approval." />
      ) : (
        <ul className="divide-line divide-y">
          {items.map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
              data-testid="promotion-row"
            >
              <div>
                <Link
                  href={`/associates/${r.associateId}`}
                  className="text-primary font-medium hover:underline"
                >
                  {r.associateName}
                </Link>
                <div className="text-muted text-[13px]">
                  {r.fromRank} → {r.toRank} · requested {formatDate(r.requestedAt)}
                  {r.decisionNote ? ` · ${r.decisionNote}` : ""}
                </div>
              </div>
              {r.status === "pending_approval" ? (
                canDecide ? (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setDlg({ id: r.id, approve: true })}>
                      <Check className="h-4 w-4" /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setDlg({ id: r.id, approve: false })}
                    >
                      <X className="h-4 w-4" /> Reject
                    </Button>
                  </div>
                ) : (
                  <StatusBadge tone="pending">Awaiting approval</StatusBadge>
                )
              ) : (
                <StatusBadge tone={r.status === "approved" ? "paid" : "overdue"}>
                  {r.status === "approved" ? "Approved" : "Rejected"}
                </StatusBadge>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={dlg !== null}
        onClose={() => setDlg(null)}
        onConfirm={decide}
        title={dlg?.approve ? "Approve this promotion?" : "Reject this promotion?"}
        confirmLabel={dlg?.approve ? "Approve" : "Reject"}
        danger={dlg ? !dlg.approve : false}
        loading={busy}
        confirmDisabled={!!dlg && !dlg.approve && !note.trim()}
      >
        {error && <Alert tone="error">{error}</Alert>}
        <Field label={dlg?.approve ? "Note (optional)" : "Reason (required)"} htmlFor="pr-note">
          <Textarea
            id="pr-note"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </ConfirmDialog>
    </Card>
  );
}
