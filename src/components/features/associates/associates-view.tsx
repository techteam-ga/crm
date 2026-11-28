"use client";

import { Eye, LayoutGrid, List, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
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
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import {
  APPROVAL_LABEL,
  type ApprovalStatus,
  type AssociateListItem,
  type AssociateStatus,
  type RankRef,
  type SponsorOption,
} from "@/lib/associates";
import { cn } from "@/lib/cn";
import { formatDay } from "@/lib/format";
import { ShareLinkButton, type ShareTarget } from "../shared/share-link";
import { AssociateFormDialog, type BookingProject } from "./associate-form";
import { AssociateStatusBadge, RankBadge } from "./associate-status";

/**
 * What an associate's Share button sends: the public Join link with their Sponsor Code when they hold one (to bring another associate or a
 * customer in under them), otherwise their profile link (staff only).
 */
export function associateShareTarget(
  a: Pick<
    AssociateListItem,
    "id" | "fullName" | "associateCode" | "sponsorCode" | "approvalStatus"
  >,
  origin: string,
): ShareTarget | null {
  if (a.approvalStatus === "rejected") return null;
  if (a.sponsorCode)
    return {
      title: `Share join link — ${a.fullName}`,
      url: `${origin}/join?code=${encodeURIComponent(a.sponsorCode)}`,
      subject: `Join SIGNATURE with Sponsor Code ${a.sponsorCode}`,
      message: `You are invited to join SIGNATURE in ${a.fullName}'s team. Sponsor Code: ${a.sponsorCode}. Register here:`,
    };
  return {
    title: `Share associate — ${a.fullName}`,
    url: `${origin}/associates/${a.id}`,
    subject: `SIGNATURE associate ${a.fullName}${a.associateCode ? ` (${a.associateCode})` : ""}`,
    message: `Associate profile of ${a.fullName}${a.associateCode ? ` (${a.associateCode})` : ""} in SIGNATURE CRM:`,
  };
}
export const appOrigin = () =>
  typeof window !== "undefined" ? window.location.origin : (process.env.NEXT_PUBLIC_APP_URL ?? "");

export type AssociateFilterValues = {
  q?: string;
  rank?: string;
  status?: AssociateStatus;
  approval?: ApprovalStatus;
  page: number;
  view?: "cards" | "table";
};

/**
 * Associate Directory (P22 / FR-ASC-001, FR-ASC-002): name, Associate Code, rank, SPONSOR (direct upline, when visible to the viewer), joining date,
 * status, approval state of a join request and whether a login is linked. The table drops secondary columns on small screens (shown under the name instead).
 */
export function AssociatesView({
  associates,
  total,
  pageSize,
  filters,
  ranks,
  addRanks,
  sponsors = [],
  canAdd,
  basePath = "/associates",
  projects = [],
  canBook = false,
}: {
  associates: AssociateListItem[];
  total: number;
  pageSize: number;
  filters: AssociateFilterValues;
  /** every rank, for the filter */
  ranks: RankRef[];
  /** active ranks, for Add Associate */
  addRanks: RankRef[];
  /** associates that may sponsor a new associate (SPA and above by default) */
  sponsors?: SponsorOption[];
  canAdd: boolean;
  basePath?: string;
  /** Projects for the optional booking section of Add Associate. */
  projects?: BookingProject[];
  canBook?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  // The Add dialog is part of the URL (?new=1): browser Back closes it instead of leaving the page, and "Add another" from the detail page lands here.
  const adding = canAdd && search.get("new") === "1";
  const view = filters.view ?? "table";
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const query = (page: number, v: "cards" | "table" = view) => {
    const p = new URLSearchParams();
    if (filters.q) p.set("q", filters.q);
    if (filters.rank) p.set("rank", filters.rank);
    if (filters.status) p.set("status", filters.status);
    if (filters.approval) p.set("approval", filters.approval);
    if (page > 1) p.set("page", String(page));
    if (v === "cards") p.set("view", "cards");
    return p.toString();
  };
  const link = (page: number, v: "cards" | "table" = view) => {
    const s = query(page, v);
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(filters.q || filters.rank || filters.status || filters.approval);
  const returnQuery = query(filters.page);
  const openAdd = () => {
    const p = new URLSearchParams(search.toString());
    p.set("new", "1");
    router.push(`${pathname}?${p.toString()}`, { scroll: false });
  };
  const closeAdd = () => {
    const p = new URLSearchParams(search.toString());
    p.delete("new");
    const s = p.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };
  const detailHref = (id: string) =>
    returnQuery ? `/associates/${id}?from=${encodeURIComponent(returnQuery)}` : `/associates/${id}`;

  return (
    <>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-64">
          <Field label="Search" htmlFor="as-q">
            <Input
              id="as-q"
              name="q"
              maxLength={60}
              defaultValue={filters.q}
              placeholder="Name or Associate Code"
            />
          </Field>
        </div>
        <div className="w-full sm:w-48">
          <Field label="Rank" htmlFor="as-rank">
            <Select id="as-rank" name="rank" defaultValue={filters.rank ?? ""}>
              <option value="">All ranks</option>
              {ranks.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Status" htmlFor="as-status">
            <Select id="as-status" name="status" defaultValue={filters.status ?? ""}>
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-44">
          <Field label="Approval" htmlFor="as-approval">
            <Select id="as-approval" name="approval" defaultValue={filters.approval ?? ""}>
              <option value="">All</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending approval</option>
              <option value="rejected">Rejected</option>
            </Select>
          </Field>
        </div>
        {view === "cards" && <input type="hidden" name="view" value="cards" />}
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <div
            role="group"
            aria-label="Layout"
            className="border-line inline-flex overflow-hidden rounded-lg border"
          >
            <Link
              href={link(filters.page, "table")}
              aria-current={view === "table" ? "true" : undefined}
              className={cn(
                "flex items-center gap-1.5 px-3 py-2 text-[13px]",
                view === "table" ? "bg-primary text-white" : "bg-card hover:bg-table-head",
              )}
              data-testid="view-table"
            >
              <List className="h-4 w-4" aria-hidden /> Table
            </Link>
            <Link
              href={link(filters.page, "cards")}
              aria-current={view === "cards" ? "true" : undefined}
              className={cn(
                "flex items-center gap-1.5 px-3 py-2 text-[13px]",
                view === "cards" ? "bg-primary text-white" : "bg-card hover:bg-table-head",
              )}
              data-testid="view-cards"
            >
              <LayoutGrid className="h-4 w-4" aria-hidden /> Cards
            </Link>
          </div>
          {canAdd && (
            <Button type="button" onClick={openAdd} data-testid="add-associate">
              <Plus className="h-4 w-4" /> Add Associate
            </Button>
          )}
        </div>
      </FilterBar>

      <Card className="p-0">
        {associates.length === 0 ? (
          <EmptyState
            title={filtered ? "No associates match these filters" : "No associates yet"}
            description={
              filtered
                ? "Try a different search, rank or status."
                : canAdd
                  ? "Add the first associate to get started."
                  : "Associates you are allowed to see will appear here."
            }
            action={
              !filtered && canAdd ? (
                <Button variant="outline" onClick={openAdd}>
                  <Plus className="h-4 w-4" /> Add Associate
                </Button>
              ) : undefined
            }
          />
        ) : view === "cards" ? (
          <ul
            className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3"
            aria-label="Associates"
            data-testid="associate-cards"
          >
            {associates.map((a) => (
              <li
                key={a.id}
                className="border-line bg-card flex flex-col gap-3 rounded-lg border p-4"
                data-testid="associate-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={detailHref(a.id)}
                      className="text-primary text-card-title block [overflow-wrap:anywhere] hover:underline"
                    >
                      {a.fullName}
                    </Link>
                    <span className="text-muted font-mono text-[12px]">
                      {a.associateCode ?? APPROVAL_LABEL[a.approvalStatus]}
                    </span>
                  </div>
                  <RankBadge rank={a.rank} />
                </div>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
                  <dt className="text-muted">Profession</dt>
                  <dd>{a.profession ?? "—"}</dd>
                  <dt className="text-muted">Mobile</dt>
                  <dd>{a.mobile ?? "—"}</dd>
                  <dt className="text-muted">Joined</dt>
                  <dd>{formatDay(a.joiningDate)}</dd>
                  <dt className="text-muted">Sponsor</dt>
                  <dd className="[overflow-wrap:anywhere]">{a.sponsor?.fullName ?? "—"}</dd>
                </dl>
                <div className="mt-auto flex items-center justify-between gap-2">
                  <AssociateStatusBadge status={a.status} approval={a.approvalStatus} />
                  <div className="flex gap-2">
                    <ShareLinkButton
                      target={associateShareTarget(a, appOrigin())}
                      disabledReason={
                        a.approvalStatus === "rejected"
                          ? "A rejected request cannot be shared."
                          : undefined
                      }
                      testId="share-associate"
                    />
                    <Link
                      href={detailHref(a.id)}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      <Eye className="h-4 w-4" /> View
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Associates</caption>
              <THead>
                <tr>
                  <Th>Associate</Th>
                  <Th className="hidden whitespace-nowrap md:table-cell">Associate Code</Th>
                  <Th>Rank</Th>
                  <Th className="hidden lg:table-cell">Sponsor</Th>
                  <Th className="whitespace-nowrap">Joining date</Th>
                  <Th className="hidden sm:table-cell">Status</Th>
                  <Th className="hidden xl:table-cell">Login</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {associates.map((a) => (
                  <Tr key={a.id} data-testid="associate-row">
                    <Td>
                      <Link
                        href={detailHref(a.id)}
                        className="text-primary font-medium [overflow-wrap:anywhere] hover:underline"
                      >
                        {a.fullName}
                      </Link>
                      <div className="text-muted text-[12px] max-md:hidden md:hidden">
                        {a.associateCode ?? APPROVAL_LABEL[a.approvalStatus]}
                      </div>
                      <div className="mt-1 max-md:hidden sm:hidden">
                        <AssociateStatusBadge status={a.status} approval={a.approvalStatus} />
                      </div>
                    </Td>
                    <Td
                      label="Associate Code"
                      className="hidden font-mono text-[13px] whitespace-nowrap md:table-cell"
                    >
                      {a.associateCode ?? (
                        <span className="text-muted font-sans">
                          {APPROVAL_LABEL[a.approvalStatus]}
                        </span>
                      )}
                    </Td>
                    <Td label="Rank">
                      <RankBadge rank={a.rank} />
                    </Td>
                    <Td
                      label="Sponsor"
                      className="hidden lg:table-cell"
                      data-testid="associate-sponsor"
                    >
                      {a.sponsor ? (
                        <Link
                          href={`/associates/${a.sponsor.id}`}
                          className="text-primary hover:underline"
                        >
                          {a.sponsor.fullName}
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                    <Td label="Joining date" className="whitespace-nowrap">
                      {formatDay(a.joiningDate)}
                    </Td>
                    <Td label="Status" className="hidden sm:table-cell">
                      <AssociateStatusBadge status={a.status} approval={a.approvalStatus} />
                    </Td>
                    <Td label="Login" className="hidden whitespace-nowrap xl:table-cell">
                      {a.hasLogin ? "Linked" : "No login"}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-2">
                        <ShareLinkButton
                          target={associateShareTarget(a, appOrigin())}
                          disabledReason={
                            a.approvalStatus === "rejected"
                              ? "A rejected request cannot be shared."
                              : undefined
                          }
                          iconOnly
                          label={`Share ${a.fullName}`}
                          testId="share-associate"
                        />
                        <Link
                          href={detailHref(a.id)}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          <Eye className="h-4 w-4" />{" "}
                          <span className="sr-only xl:not-sr-only">
                            View<span className="sr-only"> {a.fullName}</span>
                          </span>
                        </Link>
                      </div>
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
        noun="associate"
        href={link}
      />

      <AssociateFormDialog
        key={adding ? "new" : "closed"}
        editing={adding ? "new" : null}
        ranks={addRanks}
        sponsors={sponsors}
        projects={projects}
        canBook={canBook}
        returnQuery={returnQuery}
        onClose={closeAdd}
      />
    </>
  );
}
