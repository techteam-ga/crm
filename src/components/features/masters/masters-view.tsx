"use client";

import { Pencil, Plus, Power } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  Input,
  LinkTabs,
  StatusBadge,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  digitsFor,
  intRangeError,
  MASTER_CODE_MAX,
  MASTER_LABEL_MAX,
  MASTER_SORT,
  rangeHint,
  sanitizeInt,
} from "@/lib/form-rules";

export type MasterTab = { key: string; label: string; count?: number };
export type MasterItemView = {
  id: string;
  label: string;
  code: string | null;
  sortOrder: number;
  isActive: boolean;
};
export type RankView = {
  id: string;
  level: number;
  code: string;
  name: string;
  isActive: boolean;
  directPct: number | null;
  leadershipPct: number | null;
  reviewPeriodMonths: number | null;
};

/** Lists whose values the SRS does not provide (Week-1 item W1-04): shown empty, never pre-filled. */
const UNCONFIRMED = new Set(["payment_mode", "payment_type", "document_type"]);

export function MasterTabs({
  tabs,
  active,
  basePath = "/masters",
}: {
  tabs: MasterTab[];
  active: string;
  basePath?: string;
}) {
  return (
    <LinkTabs
      label="Master lists"
      tabs={tabs.map((t) => ({
        href: `${basePath}?type=${t.key}`,
        label: t.label,
        active: t.key === active,
        count: t.count,
      }))}
    />
  );
}

/** Ranks & codes (SRS Table 7): read-only; unresolved percentages / targets are shown as NOT CONFIGURED. */
export function RanksTable({ ranks }: { ranks: RankView[] }) {
  const pending = (v: number | null, suffix = "") =>
    v === null ? <Badge tone="neutral">Not configured</Badge> : `${v}${suffix}`;
  return (
    <>
      <Alert tone="info" className="mb-4">
        The nine ranks are fixed by the client&apos;s Commission Structure sheet. Commission
        percentages, leadership percentages, targets, review periods and promotion criteria are{" "}
        <strong>not configured</strong>: they depend on client decisions (Open Items 4–7) and are
        set up later, not invented here.
      </Alert>
      <Card className="p-0">
        <TableContainer flush>
          <Table cards>
            <caption className="sr-only">Ranks and codes</caption>
            <THead>
              <tr>
                <Th>Level</Th>
                <Th>Code</Th>
                <Th>Rank</Th>
                <Th className="hidden md:table-cell">Direct %</Th>
                <Th className="hidden md:table-cell">Leadership %</Th>
                <Th className="hidden lg:table-cell">Review period</Th>
                <Th>Status</Th>
              </tr>
            </THead>
            <TBody>
              {ranks.map((r) => (
                <Tr key={r.id}>
                  <Td label="Level">{r.level}</Td>
                  <Td cardTitle className="font-medium">
                    {r.code}
                  </Td>
                  <Td label="Rank">{r.name}</Td>
                  <Td label="Direct %" className="hidden md:table-cell">
                    {pending(r.directPct, "%")}
                  </Td>
                  <Td label="Leadership %" className="hidden md:table-cell">
                    {pending(r.leadershipPct, "%")}
                  </Td>
                  <Td label="Review period" className="hidden lg:table-cell">
                    {pending(r.reviewPeriodMonths, " months")}
                  </Td>
                  <Td label="Status">
                    <StatusBadge tone={r.isActive ? "paid" : "blocked"}>
                      {r.isActive ? "Active" : "Inactive"}
                    </StatusBadge>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </TableContainer>
      </Card>
    </>
  );
}

export function MasterItemsView({
  type,
  typeLabel,
  items,
  canAdd,
  canEdit,
}: {
  type: string;
  typeLabel: string;
  items: MasterItemView[];
  canAdd: boolean;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<MasterItemView | "new" | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(item: MasterItemView) {
    setToggling(item.id);
    setError(null);
    try {
      await api(`/masters/${type}/${item.id}`, {
        method: "PATCH",
        body: { isActive: !item.isActive },
      });
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setToggling(null);
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted text-[13px]">
          {items.length} item{items.length === 1 ? "" : "s"} in {typeLabel}
        </p>
        {canAdd && (
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> Add Item
          </Button>
        )}
      </div>
      {error && (
        <Alert tone="error" className="mb-4">
          {error}
        </Alert>
      )}
      <Card className="p-0">
        {items.length === 0 ? (
          <EmptyState
            title={`No ${typeLabel.toLowerCase()} yet`}
            description={
              UNCONFIRMED.has(type)
                ? "The SRS does not list values for this master, so none are pre-filled. They will be added once the client confirms them."
                : "Add the first item to get started."
            }
            action={
              canAdd ? (
                <Button variant="outline" onClick={() => setEditing("new")}>
                  <Plus className="h-4 w-4" /> Add Item
                </Button>
              ) : undefined
            }
          />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">{typeLabel}</caption>
              <THead>
                <tr>
                  <Th>Name</Th>
                  <Th className="hidden lg:table-cell">Code</Th>
                  <Th className="hidden lg:table-cell">Order</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {items.map((i) => (
                  <Tr key={i.id}>
                    <Td className="font-medium [overflow-wrap:anywhere]">{i.label}</Td>
                    <Td label="Code" className="hidden lg:table-cell">
                      {i.code ?? "—"}
                    </Td>
                    <Td label="Order" className="hidden lg:table-cell">
                      {i.sortOrder}
                    </Td>
                    <Td label="Status">
                      <StatusBadge tone={i.isActive ? "paid" : "blocked"}>
                        {i.isActive ? "Active" : "Inactive"}
                      </StatusBadge>
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        {canEdit && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => setEditing(i)}>
                              <Pencil className="h-4 w-4" />{" "}
                              <span className="sr-only xl:not-sr-only">
                                Edit<span className="sr-only"> {i.label}</span>
                              </span>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              loading={toggling === i.id}
                              onClick={() => toggle(i)}
                            >
                              <Power className="h-4 w-4" />
                              <span className="sr-only xl:not-sr-only">
                                {i.isActive ? "Deactivate" : "Activate"}
                                <span className="sr-only"> {i.label}</span>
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
      <ItemDialog
        key={editing === null ? "closed" : editing === "new" ? "new" : editing.id}
        type={type}
        typeLabel={typeLabel}
        editing={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          router.refresh();
        }}
      />
    </>
  );
}

function ItemDialog({
  type,
  typeLabel,
  editing,
  onClose,
  onSaved,
}: {
  type: string;
  typeLabel: string;
  editing: MasterItemView | "new" | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const item = editing && editing !== "new" ? editing : null;
  const [v, setV] = useState({
    label: item?.label ?? "",
    code: item?.code ?? "",
    sortOrder: String(item?.sortOrder ?? 0),
    isActive: item?.isActive ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [labelTouched, setLabelTouched] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    const sortErr = intRangeError(v.sortOrder, MASTER_SORT);
    if (sortErr) {
      setFields({ sortOrder: [sortErr] });
      setBusy(false);
      return;
    }
    const sortOrder = Number(v.sortOrder);
    const label = v.label.trim();
    try {
      if (item)
        await api(`/masters/${type}/${item.id}`, {
          method: "PATCH",
          body: { label, code: v.code.trim() || null, sortOrder, isActive: v.isActive },
        });
      else
        await api(`/masters/${type}`, {
          body: { label, code: v.code.trim() || null, sortOrder },
        });
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={editing !== null}
      onClose={onClose}
      title={item ? `Edit ${typeLabel.replace(/s$/, "")}` : `Add ${typeLabel.replace(/s$/, "")}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="master-item-form"
            loading={busy}
            disabled={!v.label.trim() || intRangeError(v.sortOrder, MASTER_SORT) !== null}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="master-item-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field
          label="Name"
          htmlFor="mi-label"
          hint={`Up to ${MASTER_LABEL_MAX} characters.`}
          error={fields.label?.[0] ?? (labelTouched && !v.label.trim() ? "Required" : undefined)}
        >
          <Input
            id="mi-label"
            required
            maxLength={MASTER_LABEL_MAX}
            invalid={!!fields.label}
            value={v.label}
            onChange={(e) => setV({ ...v, label: e.target.value })}
            onBlur={() => setLabelTouched(true)}
          />
        </Field>
        <Field
          label="Code (optional)"
          htmlFor="mi-code"
          hint={`Up to ${MASTER_CODE_MAX} characters.`}
          error={fields.code?.[0]}
        >
          <Input
            id="mi-code"
            maxLength={MASTER_CODE_MAX}
            invalid={!!fields.code}
            value={v.code}
            onChange={(e) => setV({ ...v, code: e.target.value })}
          />
        </Field>
        <Field
          label="Display order"
          htmlFor="mi-order"
          hint={`Whole number. ${rangeHint(MASTER_SORT)}`}
          error={fields.sortOrder?.[0] ?? intRangeError(v.sortOrder, MASTER_SORT) ?? undefined}
        >
          <Input
            id="mi-order"
            inputMode="numeric"
            maxLength={digitsFor(MASTER_SORT)}
            invalid={!!fields.sortOrder}
            value={v.sortOrder}
            onChange={(e) =>
              setV({ ...v, sortOrder: sanitizeInt(e.target.value, digitsFor(MASTER_SORT)) })
            }
          />
        </Field>
        {item && (
          <label className="flex items-center gap-2 text-[14px]">
            <Checkbox
              checked={v.isActive}
              onChange={(e) => setV({ ...v, isActive: e.target.checked })}
            />{" "}
            Active (inactive items are hidden from new selections)
          </label>
        )}
      </form>
    </Dialog>
  );
}
