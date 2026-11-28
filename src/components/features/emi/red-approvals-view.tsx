"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  StatusBadge,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Textarea,
  Tr,
} from "@/components/ui";
import { REMARK_MAX, remarkError } from "@/lib/finance-form-rules";
import { api, ApiError } from "@/lib/api-client";
import type { RedApprovalView } from "@/lib/emi";
import { formatDate, formatDay } from "@/lib/format";
import Link from "next/link";

const TONE = { pending: "pending", approved: "paid", rejected: "blocked" } as const;
const LABEL = { pending: "Pending", approved: "Approved", rejected: "Rejected" } as const;

/**
 * Red approvals (Table 14 P17). Super Admin decides with a remark (EMI-007). IMPORTANT BOUNDARY: approving only RECORDS the decision.
 * Approving never releases the plot or cancels the booking: that is the separate Cancel & Release step (3D-C). Refund payments are recorded later, on a completed cancellation case (3D-D).
 */
export function RedApprovalsView({
  items,
  canDecide,
  canOpenCase = false,
}: {
  items: RedApprovalView[];
  canDecide: boolean;
  /** Super Admin: may open a cancellation case from an approved request (the approval itself never cancels anything). */
  canOpenCase?: boolean;
}) {
  const router = useRouter();
  const [target, setTarget] = useState<{
    item: RedApprovalView;
    decision: "approved" | "rejected";
  } | null>(null);
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [serverRemarkError, setServerRemarkError] = useState<string | null>(null);
  // same rule as emiRedDecisionSchema (required, at most 500 characters after trimming)
  const remarkMsg = remarkError(remark);

  async function submit() {
    if (!target || remarkMsg) return;
    setBusy(true);
    setError(null);
    setServerRemarkError(null);
    try {
      await api(
        `/emi/red-approvals/${target.item.id}/${target.decision === "approved" ? "approve" : "reject"}`,
        { method: "POST", body: { remark: remark.trim() } },
      );
      setTarget(null);
      setRemark("");
      setTouched(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
      if (e instanceof ApiError) setServerRemarkError(e.fields?.remark?.[0] ?? null);
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    setTarget(null);
    setRemark("");
    setError(null);
    setTouched(false);
    setServerRemarkError(null);
  };

  return (
    <>
      <Alert tone="info" className="mb-4">
        A Red case is a booking with 3 consecutive missed EMIs.{" "}
        <strong>Approving only records the decision and authorises a cancellation.</strong> It does
        not cancel the booking, release the plot or create a refund: the Super Admin does that
        separately by opening a cancellation case and pressing Cancel &amp; Release.
      </Alert>
      <Card className="p-0">
        {items.length === 0 ? (
          <EmptyState
            title="No Red cases"
            description="A case appears here when the daily check finds 3 consecutive missed EMIs."
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Red EMI approval requests</caption>
              <THead>
                <tr>
                  <Th>Booking</Th>
                  <Th className="hidden md:table-cell">Customer</Th>
                  <Th className="hidden sm:table-cell">Requested</Th>
                  <Th>Decision</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {items.map((r) => (
                  <Tr key={r.id}>
                    <Td className="font-medium [overflow-wrap:anywhere]">
                      <Link
                        href={`/bookings/${r.bookingId}`}
                        className="text-primary hover:underline"
                      >
                        {[r.projectName, r.plotNo && `Plot ${r.plotNo}`]
                          .filter(Boolean)
                          .join(" · ") || "Booking"}
                      </Link>
                      {r.remark && (
                        <div className="text-muted mt-0.5 max-w-xs text-[12px] [overflow-wrap:anywhere]">
                          Remark: {r.remark}
                        </div>
                      )}
                    </Td>
                    <Td label="Customer" className="hidden md:table-cell">
                      {r.customerName ?? <span className="text-muted">Not visible</span>}
                    </Td>
                    <Td label="Requested" className="hidden whitespace-nowrap sm:table-cell">
                      {formatDay(r.requestedForDate)}
                      <div className="text-muted text-[12px]">
                        {r.decidedAt ? `Decided ${formatDate(r.decidedAt)}` : "Awaiting decision"}
                      </div>
                    </Td>
                    <Td label="Decision">
                      {r.decision === "pending" && r.bookingStatus === "cancelled" ? (
                        <StatusBadge tone="blocked">Superseded: booking cancelled</StatusBadge>
                      ) : (
                        <StatusBadge tone={TONE[r.decision]}>{LABEL[r.decision]}</StatusBadge>
                      )}
                    </Td>
                    <Td>
                      <div className="flex flex-wrap justify-end gap-1">
                        {r.caseId && (
                          <Link
                            href={`/cancellations/${r.caseId}`}
                            className="text-primary self-center text-[13px] hover:underline"
                          >
                            View cancellation case
                          </Link>
                        )}
                        {!r.caseId &&
                          r.decision === "approved" &&
                          r.bookingStatus === "booked" &&
                          canOpenCase && (
                            <Link
                              href={`/cancellations/new?booking=${r.bookingId}&red=${r.id}`}
                              className="text-primary self-center text-[13px] hover:underline"
                            >
                              Open cancellation case
                            </Link>
                          )}
                        {r.decision === "pending" &&
                          r.bookingStatus !== "cancelled" &&
                          canDecide && (
                            <>
                              <Button
                                size="sm"
                                onClick={() => setTarget({ item: r, decision: "approved" })}
                              >
                                Approve
                                <span className="sr-only">
                                  {" "}
                                  release for {r.plotNo ? `plot ${r.plotNo}` : "this booking"}
                                </span>
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setTarget({ item: r, decision: "rejected" })}
                              >
                                Reject
                                <span className="sr-only">
                                  {" "}
                                  release for {r.plotNo ? `plot ${r.plotNo}` : "this booking"}
                                </span>
                              </Button>
                            </>
                          )}
                      </div>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Card>
      <Dialog
        open={!!target}
        onClose={close}
        title={target ? `${target.decision === "approved" ? "Approve" : "Reject"} release?` : ""}
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button
              variant={target?.decision === "approved" ? "danger" : "primary"}
              loading={busy}
              disabled={!!remarkMsg}
              onClick={submit}
            >
              Confirm {target?.decision === "approved" ? "approval" : "rejection"}
            </Button>
          </>
        }
      >
        {error && (
          <Alert tone="error" className="mb-3">
            {error}
          </Alert>
        )}
        <p className="text-muted mb-3 text-[14px]">
          {target?.decision === "approved"
            ? "This records your approval. The plot is not released and nothing is refunded by this action."
            : "The plot stays with the customer and EMI tracking continues."}
        </p>
        <Field
          label="Remark (required)"
          htmlFor="red-remark"
          hint={`Required, up to ${REMARK_MAX} characters. Kept with the decision.`}
          error={serverRemarkError ?? (touched ? (remarkMsg ?? undefined) : undefined)}
        >
          <Textarea
            id="red-remark"
            maxLength={REMARK_MAX}
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
            onBlur={() => setTouched(true)}
            disabled={busy}
          />
        </Field>
      </Dialog>
    </>
  );
}
