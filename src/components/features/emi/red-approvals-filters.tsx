import Link from "next/link";
import {
  Button,
  buttonVariants,
  Field,
  FilterActions,
  FilterBar,
  Input,
  Pagination,
  Select,
} from "@/components/ui";
import { DateRangeInput } from "@/components/ui/date-range-input";

export type RedFilterValues = {
  decision?: string;
  q?: string;
  project?: string;
  from?: string;
  to?: string;
  page: number;
};

const params = (f: RedFilterValues) => ({
  decision: f.decision,
  q: f.q,
  project: f.project,
  from: f.from,
  to: f.to,
});

/** Filters (decision, customer, project, requested-for date) and Excel / PDF export above the Red approvals list. Plain GET form: no client state. */
export function RedApprovalsFilters({
  filters,
  projects,
  basePath = "/emi/red-approvals",
}: {
  filters: RedFilterValues;
  projects: { id: string; name: string }[];
  basePath?: string;
}) {
  return (
    <>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-44">
          <Field label="Decision" htmlFor="rf-decision">
            <Select id="rf-decision" name="decision" defaultValue={filters.decision ?? ""}>
              <option value="">Any</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Project" htmlFor="rf-project">
            <Select id="rf-project" name="project" defaultValue={filters.project ?? ""}>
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
          <Field label="Customer" htmlFor="rf-q">
            <Input
              id="rf-q"
              name="q"
              maxLength={60}
              defaultValue={filters.q}
              placeholder="Customer name"
            />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Requested from" htmlFor="rf-from">
            <DateRangeInput id="rf-from" edge="from" pairId="rf-to" name="from" defaultValue={filters.from} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Requested to" htmlFor="rf-to">
            <DateRangeInput id="rf-to" edge="to" pairId="rf-from" name="to" defaultValue={filters.to} />
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
      </FilterBar>
    </>
  );
}

export function RedApprovalsPager({
  filters,
  total,
  pageSize,
  basePath = "/emi/red-approvals",
}: {
  filters: RedFilterValues;
  total: number;
  pageSize: number;
  basePath?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(params(filters))) if (v) p.set(k, v);
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  return (
    <Pagination
      className="mt-4"
      total={total}
      page={filters.page}
      pages={pages}
      pageSize={pageSize}
      noun="request"
      href={link}
    />
  );
}
