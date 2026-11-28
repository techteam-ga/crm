"use client";

import { Ban, CheckCircle2, Eye, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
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
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { fmtNumber, PLOT_STATUSES, PLOT_STATUS_LABEL, type PlotView } from "@/lib/plots";
import { BlockDialog, PlotFormDialog } from "./plot-form";
import { PlotStatusBadge } from "./status";

export type ProjectOption = { id: string; name: string; location: string | null };

/** Switches the project of the current plots page (keeps the other query params off; they belong to one project). */
export function ProjectPicker({
  projects,
  value,
  basePath,
}: {
  projects: ProjectOption[];
  value: string;
  basePath: string;
}) {
  const router = useRouter();
  return (
    <div className="mb-4 max-w-md">
      <Field label="Project" htmlFor="project-picker">
        <Select
          id="project-picker"
          value={value}
          onChange={(e) => router.push(`${basePath}?project=${e.target.value}`)}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.location ? ` — ${p.location}` : ""}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

export type PlotFilterValues = { q?: string; status?: string; corner?: string; page: number };

/** Plot List (P05 / FR-PLT-001, 006): search + status + corner filters; Add / Edit / Block-Unblock per permission. */
export function PlotsView({
  projectId,
  plots,
  total,
  pageSize,
  filters,
  canAdd,
  canEdit,
  basePath = "/plots",
}: {
  projectId: string;
  plots: PlotView[];
  total: number;
  pageSize: number;
  filters: PlotFilterValues;
  canAdd: boolean;
  canEdit: boolean;
  basePath?: string;
}) {
  const [editing, setEditing] = useState<PlotView | "new" | null>(null);
  const [blocking, setBlocking] = useState<PlotView | null>(null);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams({ project: projectId });
    for (const k of ["q", "status", "corner"] as const) if (filters[k]) p.set(k, filters[k]!);
    if (page > 1) p.set("page", String(page));
    return `${basePath}?${p.toString()}`;
  };
  const filtered = !!(filters.q || filters.status || filters.corner);

  return (
    <>
      <FilterBar method="get" action={basePath}>
        <input type="hidden" name="project" value={projectId} />
        <div className="w-full sm:w-44">
          <Field label="Search plot no." htmlFor="pf-q">
            <Input id="pf-q" name="q" defaultValue={filters.q} maxLength={30} />
          </Field>
        </div>
        <div className="w-full sm:w-40">
          <Field label="Status" htmlFor="pf-status">
            <Select id="pf-status" name="status" defaultValue={filters.status ?? ""}>
              <option value="">All statuses</option>
              {PLOT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {PLOT_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-full sm:w-36">
          <Field label="Corner plot" htmlFor="pf-corner">
            <Select id="pf-corner" name="corner" defaultValue={filters.corner ?? ""}>
              <option value="">Any</option>
              <option value="true">Corner only</option>
              <option value="false">Not corner</option>
            </Select>
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link
            href={`${basePath}?project=${projectId}`}
            className={buttonVariants({ variant: "outline" })}
          >
            Reset
          </Link>
        </FilterActions>
        {canAdd && (
          <Button
            type="button"
            variant="gold"
            className="sm:ml-auto"
            onClick={() => setEditing("new")}
          >
            <Plus className="h-4 w-4" /> Add New Plot
          </Button>
        )}
      </FilterBar>

      <Card className="p-0">
        {plots.length === 0 ? (
          <EmptyState
            title={filtered ? "No plots match these filters" : "No plots in this project yet"}
            description={
              filtered
                ? "Try different filters."
                : canAdd
                  ? "Add the first plot to this project."
                  : undefined
            }
            action={
              !filtered && canAdd ? (
                <Button variant="outline" onClick={() => setEditing("new")}>
                  <Plus className="h-4 w-4" /> Add New Plot
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Plots</caption>
              <THead>
                <tr>
                  <Th>Plot No.</Th>
                  <Th className="hidden xl:table-cell">Size</Th>
                  <Th className="hidden text-right xl:table-cell">Area</Th>
                  <Th className="text-right">Rate</Th>
                  <Th className="hidden xl:table-cell">Facing</Th>
                  <Th className="hidden xl:table-cell">Corner</Th>
                  <Th className="text-right">Premium</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {plots.map((p) => (
                  <Tr key={p.id}>
                    <Td>
                      <Link
                        href={`/plots/${p.id}`}
                        className="text-primary font-medium [overflow-wrap:anywhere] hover:underline"
                      >
                        {p.plotNo}
                      </Link>
                      <div className="text-muted text-[12px] max-md:hidden xl:hidden">
                        {[p.size, p.facing, p.isCorner ? "Corner" : null]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </div>
                    </Td>
                    <Td
                      label="Size"
                      className="hidden xl:table-cell"
                      data-card-hidden={!p.size || undefined}
                    >
                      {p.size ?? "—"}
                    </Td>
                    <Td
                      label="Area"
                      className="hidden text-right xl:table-cell"
                      data-card-hidden={p.area == null || undefined}
                    >
                      {fmtNumber(p.area)}
                    </Td>
                    <Td
                      label="Rate"
                      className="text-right"
                      data-card-hidden={p.rate == null || undefined}
                    >
                      {fmtNumber(p.rate)}
                    </Td>
                    <Td
                      label="Facing"
                      className="hidden xl:table-cell"
                      data-card-hidden={!p.facing || undefined}
                    >
                      {p.facing ?? "—"}
                    </Td>
                    <Td
                      label="Corner"
                      className="hidden xl:table-cell"
                      data-card-hidden={!p.isCorner || undefined}
                    >
                      {p.isCorner ? <Badge tone="neutral">Corner</Badge> : "—"}
                    </Td>
                    <Td
                      label="Premium"
                      className="text-right"
                      data-card-hidden={p.premium == null || undefined}
                    >
                      {fmtNumber(p.premium)}
                    </Td>
                    <Td label="Status">
                      <PlotStatusBadge status={p.status} />
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Link
                          href={`/plots/${p.id}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          <Eye className="h-4 w-4" />{" "}
                          <span className="sr-only xl:not-sr-only">
                            View<span className="sr-only"> plot {p.plotNo}</span>
                          </span>
                        </Link>
                        {canEdit && (
                          <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                            <Pencil className="h-4 w-4" />{" "}
                            <span className="sr-only xl:not-sr-only">
                              Edit<span className="sr-only"> plot {p.plotNo}</span>
                            </span>
                          </Button>
                        )}
                        {canEdit && (p.status === "available" || p.status === "blocked") && (
                          <Button size="sm" variant="outline" onClick={() => setBlocking(p)}>
                            {p.status === "available" ? (
                              <Ban className="h-4 w-4" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4" />
                            )}
                            <span className="sr-only xl:not-sr-only">
                              {p.status === "available" ? "Block" : "Unblock"}
                              <span className="sr-only"> plot {p.plotNo}</span>
                            </span>
                          </Button>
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

      <Pagination
        className="mt-4"
        total={total}
        page={filters.page}
        pages={pages}
        pageSize={pageSize}
        noun="plot"
        href={link}
      />
      <Alert tone="info" className="mt-4">
        Only Available ⇄ Blocked can be changed here; other statuses follow bookings.
      </Alert>

      <PlotFormDialog
        key={editing === null ? "closed" : editing === "new" ? "new" : editing.id}
        projectId={projectId}
        editing={editing}
        onClose={() => setEditing(null)}
      />
      <BlockDialog key={blocking?.id ?? "none"} plot={blocking} onClose={() => setBlocking(null)} />
    </>
  );
}
