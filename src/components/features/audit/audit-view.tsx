import Link from "next/link";
import {
  Alert,
  Badge,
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
  StatusBadge,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { DateRangeInput } from "@/components/ui/date-range-input";

export type AuditListItem = {
  id: number;
  occurred_at: string;
  actor_login: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  outcome: string;
  before: unknown;
  after: unknown;
  ip: unknown;
};
export type AuditFilterValues = {
  action?: string;
  actor?: string;
  outcome?: string;
  from?: string;
  to?: string;
  page: number;
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "medium" });
/** Colour an event by its namespace so access, auth and data events are scannable. */
const eventTone = (action: string) =>
  action.startsWith("auth.")
    ? "pending"
    : action.startsWith("user") || action.startsWith("role")
      ? "gold"
      : action.startsWith("customer")
        ? "primary"
        : "neutral";
const json = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v, null, 2));

/** Read-only: no edit/delete affordances exist for audit records (FR-AUT-007). Works without client JS. */
export function AuditView({
  rows,
  total,
  pageSize,
  filters,
  basePath = "/settings/audit-log",
}: {
  rows: AuditListItem[];
  total: number;
  pageSize: number;
  filters: AuditFilterValues;
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const qs = (page: number) => {
    const p = new URLSearchParams();
    for (const k of ["action", "actor", "outcome", "from", "to"] as const)
      if (filters[k]) p.set(k, filters[k]!);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };

  return (
    <>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-44">
          <Field label="Action" htmlFor="af-action">
            <Input
              id="af-action"
              name="action"
              placeholder="e.g. auth.login"
              maxLength={60}
              defaultValue={filters.action}
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="User ID" htmlFor="af-actor">
            <Input
              id="af-actor"
              name="actor"
              maxLength={64}
              autoCapitalize="none"
              defaultValue={filters.actor}
            />
          </Field>
        </div>
        <div className="w-full sm:w-32">
          <Field label="Outcome" htmlFor="af-outcome">
            <Select id="af-outcome" name="outcome" defaultValue={filters.outcome ?? ""}>
              <option value="">Any</option>
              <option value="success">Success</option>
              <option value="failure">Failure</option>
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="From" htmlFor="af-from">
            <DateRangeInput
              id="af-from"
              edge="from"
              pairId="af-to"
              name="from"
              defaultValue={filters.from}
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="To" htmlFor="af-to">
            <DateRangeInput
              id="af-to"
              edge="to"
              pairId="af-from"
              name="to"
              defaultValue={filters.to}
            />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
      </FilterBar>

      <Alert tone="info" className="mb-4">
        Audit records are read-only and cannot be edited or deleted.
      </Alert>

      <Card className="p-0">
        {rows.length === 0 ? (
          <EmptyState title="No audit records" description="Nothing matches these filters." />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Audit log records</caption>
              <THead>
                <tr>
                  <Th>When</Th>
                  <Th className="hidden xl:table-cell">User ID</Th>
                  <Th>Action</Th>
                  <Th className="hidden md:table-cell">Record</Th>
                  <Th>Outcome</Th>
                  <Th className="hidden 2xl:table-cell">IP</Th>
                </tr>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <Tr key={r.id} className="align-top">
                    <Td label="When" className="whitespace-nowrap">
                      {fmt(r.occurred_at)}
                    </Td>
                    <Td label="User ID" className="hidden xl:table-cell">
                      {r.actor_login ?? <span className="text-muted">—</span>}
                    </Td>
                    <Td cardTitle>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={eventTone(r.action)}>{r.action.split(".")[0]}</Badge>
                        <span className="font-medium [overflow-wrap:anywhere]">{r.action}</span>
                      </div>
                      <div className="text-muted text-[12px] max-md:hidden xl:hidden">
                        {r.actor_login ?? "—"}
                      </div>
                      {(json(r.before) || json(r.after)) && (
                        <details className="mt-1">
                          <summary className="text-primary cursor-pointer text-[12px]">
                            Details
                          </summary>
                          <pre className="bg-table-head mt-1 max-w-md overflow-x-auto rounded p-2 text-[11px] whitespace-pre-wrap">
                            {[
                              json(r.before) && `before: ${json(r.before)}`,
                              json(r.after) && `after: ${json(r.after)}`,
                            ]
                              .filter(Boolean)
                              .join("\n")}
                          </pre>
                        </details>
                      )}
                    </Td>
                    <Td label="Record" className="hidden break-all md:table-cell">
                      {r.entity_type
                        ? `${r.entity_type}${r.entity_id ? ` · ${r.entity_id.slice(0, 8)}` : ""}`
                        : "—"}
                    </Td>
                    <Td label="Outcome">
                      <StatusBadge tone={r.outcome === "success" ? "paid" : "overdue"}>
                        {r.outcome}
                      </StatusBadge>
                    </Td>
                    <Td label="IP" className="hidden 2xl:table-cell">
                      {typeof r.ip === "string" ? r.ip : "—"}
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
        page={filters.page}
        pages={pages}
        pageSize={pageSize}
        noun="record"
        href={qs}
      />
    </>
  );
}
