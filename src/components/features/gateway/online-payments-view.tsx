import { Eye, Plus, ShieldCheck } from "lucide-react";
import Link from "next/link";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  EmptyState,
  Field,
  FilterActions,
  FilterBar,
  Input,
  Pagination,
  Select,
  StatCard,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { DateRangeInput } from "@/components/ui/date-range-input";
import { formatDate, formatRupees } from "@/lib/format";
import {
  GATEWAY_STATUS_LABEL,
  GATEWAY_STATUSES,
  type GatewayConfigView,
  type GatewayTransactionView,
} from "@/lib/gateway";
import { GatewayStatusBadge } from "./gateway-status";

/** Online Payments (Table 14 P18): gateway transactions with their status, for reconciliation. No fee, no price, no balance. */
export function OnlinePaymentsView({
  transactions,
  total,
  pageSize,
  page,
  status,
  project,
  q: term,
  from,
  to,
  projects = [],
  config,
  canStart,
  basePath = "/online-payments",
}: {
  transactions: GatewayTransactionView[];
  total: number;
  pageSize: number;
  page: number;
  status?: string;
  project?: string;
  q?: string;
  from?: string;
  to?: string;
  projects?: { id: string; name: string }[];
  config: GatewayConfigView;
  /** May start an online payment (temporary constraint: the manual-payment gate; see the 3E plan). */
  canStart: boolean;
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const active = { status, project, q: term, from, to };
  const filtered = Object.values(active).some(Boolean);
  const link = (p: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(active)) if (v) q.set(k, v);
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const startable = canStart && config.enabled && config.configured;
  return (
    <>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard
          label={filtered ? "Transactions matching filters" : "Online transactions"}
          value={total}
          icon={<ShieldCheck className="h-5 w-5" />}
        />
      </div>
      <Card className="mb-4" aria-label="Gateway configuration">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
          <span className="font-semibold">Payment gateway</span>
          <span>
            Status:{" "}
            <strong data-testid="gw-enabled">{config.enabled ? "Enabled" : "Disabled"}</strong>
          </span>
          <span>
            Mode:{" "}
            <strong data-testid="gw-mode">{config.mode === "test" ? "Test" : config.mode}</strong>
          </span>
          <span>
            Server configuration:{" "}
            <strong data-testid="gw-configured">
              {config.configured ? `Configured (${config.adapter})` : "Not configured"}
            </strong>
          </span>
        </div>
        <p className="text-muted mt-2 text-[12px]">
          Keys and secrets are never shown here: they are held only in the server environment.
        </p>
      </Card>
      {!config.configured && (
        <Alert tone="warning" className="mb-4">
          <strong>Online payments are not configured on the server.</strong> Nothing can be started
          until the gateway is set up.
        </Alert>
      )}
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-52">
          <Field label="Status" htmlFor="gf-status">
            <Select id="gf-status" name="status" defaultValue={status ?? ""}>
              <option value="">All statuses</option>
              {GATEWAY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {GATEWAY_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="gf-project">
            <Select id="gf-project" name="project" defaultValue={project ?? ""}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-52">
          <Field label="Customer" htmlFor="gf-q">
            <Input
              id="gf-q"
              name="q"
              maxLength={60}
              defaultValue={term}
              placeholder="Customer name"
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Created from" htmlFor="gf-from">
            <DateRangeInput id="gf-from" edge="from" pairId="gf-to" name="from" defaultValue={from} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Created to" htmlFor="gf-to">
            <DateRangeInput id="gf-to" edge="to" pairId="gf-from" name="to" defaultValue={to} />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        {startable && (
          <Link href="/online-payments/new" className={buttonVariants() + " sm:ml-auto"}>
            <Plus className="h-4 w-4" aria-hidden /> Pay Online
          </Link>
        )}
      </FilterBar>

      <Card className="p-0">
        {transactions.length === 0 ? (
          <EmptyState
            title={
              filtered ? "No online transactions match these filters" : "No online payments yet"
            }
            description={
              filtered
                ? "Try different filters."
                : "Online payment attempts and their status will appear here."
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Online payments</caption>
              <THead>
                <tr>
                  <Th>Created</Th>
                  <Th>Customer</Th>
                  <Th className="hidden lg:table-cell">Booking</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Amount</Th>
                  <Th className="text-right">
                    <span className="sr-only md:not-sr-only">Details</span>
                  </Th>
                </tr>
              </THead>
              <TBody>
                {transactions.map((t) => (
                  <Tr key={t.id}>
                    <Td label="Created" className="sm:whitespace-nowrap">
                      {formatDate(t.createdAt)}
                    </Td>
                    <Td cardTitle>
                      <div className="[overflow-wrap:anywhere]">
                        {t.customerName ?? <span className="text-muted">Not visible</span>}
                      </div>
                      {t.instalmentSeq !== null && (
                        <div className="text-muted text-[12px]">
                          Instalment No. {t.instalmentSeq}
                        </div>
                      )}
                    </Td>
                    <Td label="Booking" className="hidden lg:table-cell">
                      <Link
                        href={`/bookings/${t.bookingId}`}
                        className="text-primary hover:underline"
                      >
                        {[t.projectName, t.plotNo && `Plot ${t.plotNo}`]
                          .filter(Boolean)
                          .join(" · ") || "Booking"}
                      </Link>
                    </Td>
                    <Td label="Status">
                      <GatewayStatusBadge status={t.status} />
                    </Td>
                    <Td
                      label="Amount"
                      className="text-right font-medium whitespace-nowrap tabular-nums"
                    >
                      {formatRupees(t.amount)}
                    </Td>
                    <Td className="text-right">
                      <Link
                        href={`/online-payments/${t.id}`}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Eye className="h-4 w-4" aria-hidden />
                        <span className="sr-only md:not-sr-only">View</span>
                        <span className="sr-only"> online payment of {formatRupees(t.amount)}</span>
                      </Link>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableContainer>
        )}
      </Card>
      <Pagination
        className="mt-4"
        total={total}
        page={page}
        pages={pages}
        pageSize={pageSize}
        noun="transaction"
        href={link}
      />
    </>
  );
}
