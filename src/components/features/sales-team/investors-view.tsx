"use client";

import { Check, IndianRupee, Link2, ListChecks, Plus, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  Dialog,
  EmptyState,
  Field,
  FilterActions,
  FilterBar,
  Pagination,
  SearchInput,
  Select,
  StatCard,
  StatusBadge,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Textarea,
  Tr,
  ValidatedField,
  allValid,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { formatDate, formatDay, formatRupees } from "@/lib/format";
import type { InvestmentItem, ReferralItem } from "@/lib/sales-team";

const statusBadge = (s: InvestmentItem["paymentStatus"]) => (
  <StatusBadge tone={s === "received_verified" ? "paid" : "pending"}>
    {s === "received_verified" ? "Received & Verified" : "Payment pending"}
  </StatusBadge>
);

type LoginOption = { id: string; loginId: string; fullName: string };
export type InvestorFilterValues = { q?: string; status?: InvestmentItem["paymentStatus"]; page: number };

/** Investor Form (P26), Investor List (P27) and the investor's own investments (P28). Amounts are shown only to those who may see investments. */
export function InvestorsView({
  investments,
  total: count,
  pageSize,
  filters,
  projects,
  canAdd,
  canVerify,
  canLink,
  loginOptions,
  mine,
}: {
  investments: InvestmentItem[];
  total: number;
  pageSize: number;
  filters: InvestorFilterValues;
  projects: { id: string; name: string }[];
  canAdd: boolean;
  canVerify: boolean;
  canLink: boolean;
  loginOptions: LoginOption[];
  /** true on the Investor's own dashboard */
  mine: boolean;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [verifying, setVerifying] = useState<InvestmentItem | null>(null);
  const [linking, setLinking] = useState<InvestmentItem | null>(null);

  const pages = Math.max(1, Math.ceil(count / pageSize));
  const filtered = !!(filters.q || filters.status);
  const href = (p: number) => {
    const q = new URLSearchParams();
    if (filters.q) q.set("q", filters.q);
    if (filters.status) q.set("status", filters.status);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `/investors?${s}` : "/investors";
  };
  const total = investments.reduce((s, i) => s + i.amount, 0);
  const verified = investments
    .filter((i) => i.paymentStatus === "received_verified")
    .reduce((s, i) => s + i.amount, 0);

  return (
    <>
      {mine && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3" data-testid="investor-summary">
          <StatCard
            label="Investments"
            value={count.toLocaleString("en-IN")}
            icon={<ListChecks className="h-5 w-5" />}
          />
          <StatCard
            testId="invested-total"
            label="Amount invested"
            value={formatRupees(total)}
            caption={`Verified ${formatRupees(verified)}`}
            icon={<IndianRupee className="h-5 w-5" />}
            tone="gold"
          />
          <StatCard
            testId="returns-pending"
            label="Returns"
            value={<span className="text-[15px]">To be confirmed</span>}
            icon={<ShieldCheck className="h-5 w-5" />}
            tone="info"
          />
        </div>
      )}
      {!mine && (
        <FilterBar method="get" action="/investors" role="search" aria-label="Filter investors">
          <div className="w-full sm:w-64">
            <Field label="Investor" htmlFor="iv-q">
              <SearchInput
                id="iv-q"
                name="q"
                maxLength={60}
                defaultValue={filters.q}
                placeholder="Name, code or mobile"
              />
            </Field>
          </div>
          <div className="w-full sm:w-48">
            <Field label="Payment" htmlFor="iv-status">
              <Select id="iv-status" name="status" defaultValue={filters.status ?? ""}>
                <option value="">All payments</option>
                <option value="pending">Payment pending</option>
                <option value="received_verified">Received &amp; Verified</option>
              </Select>
            </Field>
          </div>
          <FilterActions>
            <Button type="submit">Filter</Button>
            {filtered && (
              <Link href="/investors" className={buttonVariants({ variant: "outline" })}>
                Reset
              </Link>
            )}
          </FilterActions>
          {canAdd && (
            <Button type="button" className="sm:ml-auto" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Add Investor
            </Button>
          )}
        </FilterBar>
      )}
      <Card className="p-0">
        {investments.length === 0 ? (
          <EmptyState
            title={
              mine
                ? "No investment recorded yet"
                : filtered
                  ? "No investments match these filters"
                  : "No investors yet"
            }
            description={
              filtered
                ? "Change or reset the filters."
                : canAdd
                  ? "Use Add Investor to record an investment."
                  : "Recorded investments appear here."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Investments</caption>
              <THead>
                <tr>
                  {!mine && <Th>Investor</Th>}
                  <Th className="text-right">Amount</Th>
                  <Th className="hidden md:table-cell">Project</Th>
                  <Th className="hidden lg:table-cell">Sponsor</Th>
                  <Th>Payment</Th>
                  <Th>Date</Th>
                  {(canVerify || canLink) && <Th className="text-right">Actions</Th>}
                </tr>
              </THead>
              <TBody>
                {investments.map((i) => (
                  <Tr key={i.id} data-testid="investment-row">
                    {!mine && (
                      <Td cardTitle>
                        <div className="font-medium">{i.investorName}</div>
                        <div className="text-muted font-mono text-[12px]">{i.investorCode}</div>
                      </Td>
                    )}
                    <Td label="Amount" className="text-right tabular-nums">
                      {formatRupees(i.amount)}
                    </Td>
                    <Td label="Project" className="hidden md:table-cell">
                      {i.projectName ?? "—"}
                    </Td>
                    <Td label="Sponsor" className="hidden lg:table-cell">
                      {i.sponsorName ?? "—"}
                    </Td>
                    <Td label="Payment">
                      {statusBadge(i.paymentStatus)}
                      {i.paymentReference && (
                        <div className="text-muted text-[12px]">{i.paymentReference}</div>
                      )}
                    </Td>
                    <Td label="Date" className="whitespace-nowrap">
                      {formatDate(i.createdAt)}
                    </Td>
                    {(canVerify || canLink) && (
                      <Td label="Actions">
                        <div className="flex justify-end gap-2">
                          {canVerify && i.paymentStatus === "pending" && (
                            <Button size="sm" onClick={() => setVerifying(i)}>
                              <Check className="h-4 w-4" /> Verify payment
                            </Button>
                          )}
                          {canLink && !i.hasLogin && (
                            <Button size="sm" variant="outline" onClick={() => setLinking(i)}>
                              <Link2 className="h-4 w-4" /> Link login
                            </Button>
                          )}
                        </div>
                      </Td>
                    )}
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Card>
      {!mine && (
        <Pagination
          className="mt-4"
          total={count}
          page={filters.page}
          pages={pages}
          pageSize={pageSize}
          noun="investment"
          href={href}
        />
      )}
      <InvestorForm
        key={adding ? "o" : "c"}
        open={adding}
        projects={projects}
        onClose={() => setAdding(false)}
        onDone={() => router.refresh()}
      />
      <VerifyDialog
        key={verifying?.id ?? "verify"}
        item={verifying}
        onClose={() => setVerifying(null)}
        onDone={() => router.refresh()}
      />
      <LinkDialog
        key={linking?.id ?? "link"}
        item={linking}
        options={loginOptions}
        onClose={() => setLinking(null)}
        onDone={() => router.refresh()}
      />
    </>
  );
}

function InvestorForm({
  open,
  projects,
  onClose,
  onDone,
}: {
  open: boolean;
  projects: { id: string; name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [v, setV] = useState({
    fullName: "",
    mobile: "",
    email: "",
    amount: "",
    projectId: "",
    sponsorCode: "",
    note: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const sent = useRef<{ fp: string; key: string } | null>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setV((p) => ({ ...p, [k]: e.target.value }));
  const setVal = (k: keyof typeof v) => (val: string) => setV((p) => ({ ...p, [k]: val }));
  const ready = allValid([
    ["name", v.fullName, true],
    ["money", v.amount, true],
    ["mobile", v.mobile],
    ["email", v.email],
    ["sponsorCode", v.sponsorCode],
  ]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    setFields({});
    const fp = JSON.stringify(v);
    if (!sent.current || sent.current.fp !== fp) sent.current = { fp, key: crypto.randomUUID() };
    try {
      await api("/investors", {
        body: {
          fullName: v.fullName,
          mobile: v.mobile.trim() || null,
          email: v.email.trim() || null,
          amount: Number(v.amount),
          projectId: v.projectId || null,
          sponsorCode: v.sponsorCode.trim() || null,
          note: v.note.trim() || null,
          idempotencyKey: sent.current.key,
        },
      });
      onDone();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else
        setError(
          "Could not reach the server. It is safe to try again: the same details will not be recorded twice.",
        );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add investor"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="investor-form" loading={busy} disabled={!ready}>
            Save
          </Button>
        </>
      }
    >
      <form id="investor-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <ValidatedField
          kind="name"
          id="iv-name"
          label="Investor name"
          required
          value={v.fullName}
          onChange={setVal("fullName")}
          serverError={fields.fullName?.[0]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <ValidatedField
            kind="mobile"
            id="iv-mobile"
            label="Mobile number (optional)"
            value={v.mobile}
            onChange={setVal("mobile")}
            serverError={fields.mobile?.[0]}
          />
          <ValidatedField
            kind="email"
            id="iv-email"
            label="Email (optional)"
            value={v.email}
            onChange={setVal("email")}
            serverError={fields.email?.[0]}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <ValidatedField
            kind="money"
            id="iv-amount"
            label="Investment amount (₹)"
            required
            value={v.amount}
            onChange={setVal("amount")}
            serverError={fields.amount?.[0]}
            hint="Up to 2 decimals."
          />
          <Field label="Project (optional)" htmlFor="iv-project">
            <Select id="iv-project" value={v.projectId} onChange={set("projectId")}>
              <option value="">Not linked to a project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <ValidatedField
          kind="sponsorCode"
          id="iv-sponsor"
          label="Sponsor Code (optional)"
          value={v.sponsorCode}
          onChange={setVal("sponsorCode")}
          serverError={fields.sponsorCode?.[0]}
          hint="If the investor was referred, the sponsor earns a commission once the payment is verified."
        />
        <Field label="Note (optional)" htmlFor="iv-note" error={fields.note?.[0]}>
          <Textarea
            id="iv-note"
            maxLength={500}
            value={v.note}
            onChange={(e) => setVal("note")(e.target.value)}
          />
        </Field>
      </form>
    </Dialog>
  );
}

function VerifyDialog({
  item,
  onClose,
  onDone,
}: {
  item: InvestmentItem | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    if (!item || !allValid([["bankRef", ref, true]])) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/investments/${item.id}/verify`, { body: { reference: ref.trim() } });
      setRef("");
      onDone();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={item !== null}
      onClose={onClose}
      title="Mark payment Received & Verified"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!allValid([["bankRef", ref, true]])} onClick={go}>
            Verify payment
          </Button>
        </>
      }
    >
      {item && (
        <div className="space-y-3">
          {error && <Alert tone="error">{error}</Alert>}
          <p className="text-[14px]">
            {item.investorName} · {formatRupees(item.amount)} (
            {formatDay(item.createdAt.slice(0, 10))}).{" "}
            {item.sponsorName
              ? `The sponsor ${item.sponsorName} will receive the sponsor commission.`
              : "No sponsor is linked."}
          </p>
          <ValidatedField
            kind="bankRef"
            id="vr-ref"
            label="Payment reference"
            hint="Bank / UTR / cheque number: 6-30 letters, digits, / or -."
            required
            value={ref}
            onChange={setRef}
          />
        </div>
      )}
    </Dialog>
  );
}

function LinkDialog({
  item,
  options,
  onClose,
  onDone,
}: {
  item: InvestmentItem | null;
  options: LoginOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [userId, setUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    if (!item || !userId) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/investors/${item.investorId}/login-user`, { method: "PUT", body: { userId } });
      onDone();
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={item !== null}
      onClose={onClose}
      title="Link investor login"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={!userId} onClick={go}>
            Link login
          </Button>
        </>
      }
    >
      {error && <Alert tone="error">{error}</Alert>}
      {options.length === 0 ? (
        <p className="text-[14px]">
          No unlinked investor login exists. Create a user with an Investor role under Settings ›
          Users first.
        </p>
      ) : (
        <Field label="Login" htmlFor="lk-user">
          <Select id="lk-user" value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Select a login…</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.fullName} ({o.loginId})
              </option>
            ))}
          </Select>
        </Field>
      )}
    </Dialog>
  );
}

/** "Own referrals" for an associate: who joined with his Sponsor Code and the payment status. NO amounts (Table 9). */
export function ReferralsCard({ referrals }: { referrals: ReferralItem[] }) {
  return (
    <Card data-testid="referrals">
      {referrals.length === 0 ? (
        <EmptyState
          title="No investor referrals"
          description="Investors who invest with your Sponsor Code appear here."
        />
      ) : (
        <ul className="divide-line divide-y">
          {referrals.map((r) => (
            <li
              key={r.investmentId}
              className="flex items-center justify-between gap-3 py-3"
              data-testid="referral-row"
            >
              <div>
                <div className="font-medium">{r.investorName}</div>
                <div className="text-muted text-[12px]">{formatDay(r.investedOn)}</div>
              </div>
              <StatusBadge tone={r.paymentStatus === "received_verified" ? "paid" : "pending"}>
                {r.paymentStatus === "received_verified"
                  ? "Received & Verified"
                  : "Payment pending"}
              </StatusBadge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
