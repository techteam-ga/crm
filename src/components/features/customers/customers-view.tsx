"use client";

import { Eye, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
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
import type { CustomerListItem, FormOption } from "@/lib/customers";
import { CustomerFormDialog } from "./customer-form";

export type CustomerFilterValues = { q?: string; source?: string; page: number; limit: number };

/** Customer List (P08 / FR-CRM-002, 005): search + source filter, KYC summary, Add / Edit per permission. */
export function CustomersView({
  customers,
  total,
  pageSize,
  filters,
  sources,
  canAdd,
  canEdit,
  basePath = "/customers",
}: {
  customers: CustomerListItem[];
  total: number;
  pageSize: number;
  filters: CustomerFilterValues;
  sources: FormOption[];
  canAdd: boolean;
  canEdit: boolean;
  basePath?: string;
}) {
  const [editing, setEditing] = useState<"new" | null>(null);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const link = (page: number) => {
    const p = new URLSearchParams();
    if (filters.q) p.set("q", filters.q);
    if (filters.source) p.set("source", filters.source);
    if (filters.limit !== 25) p.set("limit", String(filters.limit));
    if (page > 1) p.set("page", String(page));
    const s = p.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const filtered = !!(filters.q || filters.source);

  return (
    <>
      <FilterBar method="get" action={basePath}>
        <div className="w-full sm:w-72">
          <Field label="Search" htmlFor="cl-q">
            <Input
              id="cl-q"
              name="q"
              maxLength={60}
              defaultValue={filters.q}
              placeholder="Name, phone or email"
            />
          </Field>
        </div>
        <div className="w-full sm:w-52">
          <Field label="Customer source" htmlFor="cl-source">
            <Select id="cl-source" name="source" defaultValue={filters.source ?? ""}>
              <option value="">All sources</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="w-28">
          <Field label="Rows" htmlFor="cl-limit">
            <Select id="cl-limit" name="limit" defaultValue={String(filters.limit)}>
              {[10, 25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <FilterActions>
          <Button type="submit">Filter</Button>
          <Link href={basePath} className={buttonVariants({ variant: "outline" })}>
            Reset
          </Link>
        </FilterActions>
        {canAdd && (
          <Button type="button" className="sm:ml-auto" onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> Add Customer
          </Button>
        )}
      </FilterBar>

      <Card className="p-0">
        {customers.length === 0 ? (
          <EmptyState
            title={filtered ? "No customers match these filters" : "No customers yet"}
            description={
              filtered
                ? "Try a different search or source."
                : canAdd
                  ? "Add the first customer to get started."
                  : "Customers you are allowed to see will appear here."
            }
            action={
              !filtered && canAdd ? (
                <Button variant="outline" onClick={() => setEditing("new")}>
                  <Plus className="h-4 w-4" /> Add Customer
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Customers</caption>
              <THead>
                <tr>
                  <Th>Customer</Th>
                  <Th className="hidden xl:table-cell">Contact</Th>
                  <Th className="hidden lg:table-cell">Source</Th>
                  <Th>KYC</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {customers.map((c) => (
                  <Tr key={c.id}>
                    <Td>
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden
                          className="bg-primary/10 text-primary hidden h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold sm:flex"
                        >
                          {c.name.trim().charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <Link
                            href={`/customers/${c.id}`}
                            className="text-primary font-medium [overflow-wrap:anywhere] hover:underline"
                          >
                            {c.name}
                          </Link>
                          <div className="text-muted text-[12px] [overflow-wrap:anywhere] max-md:hidden xl:hidden">
                            {[c.phone, c.email].filter(Boolean).join(" · ") || "No contact details"}
                          </div>
                          <div className="text-muted text-[12px] max-md:hidden lg:hidden">
                            {c.sourceLabel}
                          </div>
                        </div>
                      </div>
                    </Td>
                    <Td label="Contact" className="hidden xl:table-cell">
                      <div className="[overflow-wrap:anywhere]">{c.phone ?? "—"}</div>
                      <div className="text-muted text-[12px] [overflow-wrap:anywhere]">
                        {c.email ?? ""}
                      </div>
                    </Td>
                    <Td label="Source" className="hidden lg:table-cell">
                      <Badge tone="neutral">{c.sourceLabel}</Badge>
                    </Td>
                    <Td label="KYC">
                      {c.documentCount > 0 ? (
                        <StatusBadge tone="paid">
                          {c.documentCount} document{c.documentCount === 1 ? "" : "s"}
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="partial">No documents</StatusBadge>
                      )}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <Link
                          href={`/customers/${c.id}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          <Eye className="h-4 w-4" />{" "}
                          <span className="sr-only xl:not-sr-only">
                            View<span className="sr-only"> {c.name}</span>
                          </span>
                        </Link>
                        {canEdit && (
                          <Link
                            href={`/customers/${c.id}?edit=1`}
                            className={buttonVariants({ variant: "outline", size: "sm" })}
                          >
                            <Pencil className="h-4 w-4" />{" "}
                            <span className="sr-only xl:not-sr-only">
                              Edit<span className="sr-only"> {c.name}</span>
                            </span>
                          </Link>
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
        noun="customer"
        href={link}
      />

      <CustomerFormDialog
        key={editing === null ? "closed" : "new"}
        editing={editing}
        sources={sources}
        onClose={() => setEditing(null)}
      />
    </>
  );
}
