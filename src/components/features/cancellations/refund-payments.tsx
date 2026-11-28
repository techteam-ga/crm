"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  DetailItem,
  Dialog,
  Field,
  Input,
  StatusBadge,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
  ValidatedField,
  allValid,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { refundAmountError, refundDateError, sanitizeAmount } from "@/lib/cancellation-form";
import { REFUND_STATUS_LABEL, type RefundStatus, type RefundView } from "@/lib/cancellations";
import { formatDate, formatDay, formatRupees } from "@/lib/format";
import { todayIst } from "@/lib/validators";

const TONE = { not_started: "pending", partially_paid: "partial", paid: "paid" } as const;

/**
 * Refund (3D-D; client decisions Q2 / Q3). Shown for a COMPLETED case only. The refund is paid manually, in parts, after Cancel & Release; each part is
 * recorded once (append-only) and appears in the customer ledger as a Debit. The control is offered to the Super Admin and to roles holding the explicit
 * action (Accounts by default) while a remaining amount exists; the server and the database enforce the same rules. A refund of 0.00 is already satisfied.
 * No gateway refund, no receipt, no payment mode.
 */
export function RefundPayments({
  caseId,
  refund,
  canRefund,
}: {
  caseId: string;
  refund: RefundView;
  canRefund: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(todayIst);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  // One key per distinct submission: a retry of the SAME entry (double click, network retry) can never record a second part.
  const sent = useRef<{ fingerprint: string; key: string } | null>(null);

  const [touched, setTouched] = useState({ amount: false, paidOn: false });
  const none = refund.approved === 0;
  const amt = amount.trim();
  const today = todayIst();
  const amountErr = refundAmountError(amt, refund.remaining);
  const dateErr = refundDateError(paidOn, today);
  const canSubmit = !amountErr && !dateErr && allValid([["bankRef", reference]]) && !busy;
  const close = () => {
    setOpen(false);
    setError(null);
    setFields({});
    setTouched({ amount: false, paidOn: false });
  };

  async function submit() {
    setBusy(true);
    setError(null);
    setFields({});
    const payload = { amount: Number(amt), paidOn, reference: reference.trim() || null };
    const fingerprint = JSON.stringify(payload);
    if (!sent.current || sent.current.fingerprint !== fingerprint)
      sent.current = { fingerprint, key: crypto.randomUUID() };
    try {
      await api(`/cancellations/${caseId}/refunds`, {
        body: { ...payload, idempotencyKey: sent.current.key },
      });
      sent.current = null;
      setAmount("");
      setReference("");
      close();
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message);
        setFields(e.fields ?? {});
      } else setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Refund"
        description="Paid manually, in parts, after Cancel & Release. Each part is recorded once and cannot be changed."
        action={
          canRefund && refund.remaining > 0 ? (
            <Button size="sm" onClick={() => setOpen(true)}>
              Record refund payment
            </Button>
          ) : undefined
        }
      />
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <DetailItem label="Approved refund">
          <span data-testid="refund-approved" className="tabular-nums">
            {formatRupees(refund.approved)}
          </span>
        </DetailItem>
        <DetailItem label="Refunded">
          <span data-testid="refund-refunded" className="tabular-nums">
            {formatRupees(refund.refunded)}
          </span>
        </DetailItem>
        <DetailItem label="Remaining">
          <span data-testid="refund-remaining" className="tabular-nums">
            {formatRupees(refund.remaining)}
          </span>
        </DetailItem>
        <DetailItem label="Refund status">
          <span data-testid="refund-status">
            <StatusBadge tone={TONE[refund.status]}>
              {none ? "No refund due" : REFUND_STATUS_LABEL[refund.status as RefundStatus]}
            </StatusBadge>
          </span>
        </DetailItem>
      </dl>
      {none && (
        <Alert tone="info" className="mt-3" data-testid="refund-zero">
          The approved refund is ₹0.00, so the refund is already fully satisfied. There is nothing
          to pay and no payment can be recorded.
        </Alert>
      )}
      {!none && !canRefund && refund.remaining > 0 && (
        <p className="text-muted mt-3 text-[13px]" data-testid="refund-no-control">
          Only the Super Admin and roles allowed to record refunds can record a refund payment.
        </p>
      )}
      {!none && (
        <div className="mt-4">
          <h3 className="mb-1 text-[14px] font-semibold">Refund payment history</h3>
          {refund.payments.length === 0 ? (
            <p className="text-muted text-[13px]" data-testid="refund-empty">
              No refund payment has been recorded yet.
            </p>
          ) : (
            <TableContainer>
              <Table cards>
                <caption className="sr-only">Refund payment history</caption>
                <THead>
                  <tr>
                    <Th>Paid on</Th>
                    <Th className="text-right">Amount</Th>
                    <Th className="hidden sm:table-cell">Reference</Th>
                    <Th className="hidden md:table-cell">Recorded by</Th>
                    <Th>Recorded</Th>
                  </tr>
                </THead>
                <TBody>
                  {refund.payments.map((p) => (
                    <Tr key={p.id}>
                      <Td label="Paid on" className="whitespace-nowrap">
                        {formatDay(p.paidOn)}
                      </Td>
                      <Td label="Amount" className="text-right whitespace-nowrap tabular-nums">
                        {formatRupees(p.amount)}
                      </Td>
                      <Td
                        label="Reference"
                        className="hidden [overflow-wrap:anywhere] sm:table-cell"
                      >
                        {p.reference ?? "—"}
                      </Td>
                      <Td label="Recorded by" className="hidden md:table-cell">
                        {p.recordedByName ?? "—"}
                      </Td>
                      <Td label="Recorded" className="whitespace-nowrap">
                        {formatDate(p.recordedAt)}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </TableContainer>
          )}
        </div>
      )}

      <Dialog
        open={open}
        onClose={close}
        title="Record refund payment"
        footer={
          <>
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button loading={busy} disabled={!canSubmit} onClick={submit}>
              Record payment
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
          Remaining refund: <strong>{formatRupees(refund.remaining)}</strong>. The payment is added
          to this case, shown as a Debit in the customer ledger, and cannot be edited or deleted.
        </p>
        <div className="space-y-3">
          <Field
            label="Amount (₹)"
            htmlFor="rf-amount"
            hint={`Up to ${formatRupees(refund.remaining)}.`}
            error={fields.amount?.[0] ?? (touched.amount && amountErr ? amountErr : undefined)}
          >
            <Input
              id="rf-amount"
              inputMode="decimal"
              autoComplete="off"
              maxLength={15}
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(sanitizeAmount(e.target.value))}
              onBlur={() => setTouched((t) => ({ ...t, amount: true }))}
            />
          </Field>
          <Field
            label="Paid on"
            htmlFor="rf-date"
            error={fields.paidOn?.[0] ?? (touched.paidOn && dateErr ? dateErr : undefined)}
          >
            <Input
              id="rf-date"
              type="date"
              max={today}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, paidOn: true }))}
            />
          </Field>
          <ValidatedField
            kind="bankRef"
            id="rf-ref"
            label="Reference (optional)"
            hint="Bank transfer / UTR / cheque number: 6-30 letters, digits, / or -."
            value={reference}
            onChange={setReference}
            serverError={fields.reference?.[0]}
          />
        </div>
      </Dialog>
    </Card>
  );
}
