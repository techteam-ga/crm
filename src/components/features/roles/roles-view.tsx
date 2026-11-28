"use client";

import { KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState, type FormEvent } from "react";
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
  LoadingState,
  Select,
  StatusBadge,
  Table,
  TableContainer,
  TBody,
  Td,
  Textarea,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import { ROLE_DESCRIPTION_MAX, ROLE_NAME_LEN, roleNameError } from "@/lib/form-rules";
import { cachedGet } from "@/lib/fetch-cache";
import type { DataScope, Panel } from "@/lib/constants";
import type { Access } from "@/lib/permissions";

export type RoleListItem = {
  id: string;
  name: string;
  description: string | null;
  panel: Panel;
  isSystem: boolean;
  isActive: boolean;
  userCount: number;
};
type ModuleRow = {
  key: string;
  label: string;
  sort_order: number;
  released: boolean;
  srs_refs: string | null;
};
type ActionRow = { key: string; module_key: string; label: string };
type GridRow = {
  module_key: string;
  can_view: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
  data_scope: DataScope;
};
type Registry = { modules: ModuleRow[]; actions: ActionRow[]; holdings: Access };

const PANELS: Panel[] = ["admin", "advisor", "customer", "investor"];
const SCOPE_RANK: Record<DataScope, number> = { own: 1, self_downline: 2, all: 3 };
const SCOPE_LABEL: Record<DataScope, string> = {
  all: "All records",
  own: "Own records",
  self_downline: "Own + downline (not enforced until Week 4)",
};

const stickyHead = "bg-table-head sticky top-0 z-10";

export function RolesView({
  roles,
  canAdd,
  canEdit,
  canDelete,
  callerPanel,
}: {
  roles: RoleListItem[];
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
  callerPanel: Panel;
}) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [editRole, setEditRole] = useState<RoleListItem | null>(null);
  const [permRole, setPermRole] = useState<RoleListItem | null>(null);
  const [delRole, setDelRole] = useState<RoleListItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => router.refresh();

  async function doDelete() {
    if (!delRole) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/roles/${delRole.id}`, { method: "DELETE" });
      setDelRole(null);
      refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-4 flex justify-end">
        {canAdd && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> Create Role
          </Button>
        )}
      </div>
      <Card className="p-0">
        {roles.length === 0 ? (
          <EmptyState title="No roles" />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Roles</caption>
              <THead>
                <tr>
                  <Th>Role</Th>
                  <Th className="hidden lg:table-cell">Panel</Th>
                  <Th className="hidden lg:table-cell">Users</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {roles.map((r) => (
                  <Tr key={r.id}>
                    <Td>
                      <div className="font-medium">{r.name}</div>
                      <div className="text-muted text-[12px] capitalize max-md:hidden lg:hidden">
                        {r.panel} · {r.userCount} user{r.userCount === 1 ? "" : "s"}
                      </div>
                      {r.description && (
                        <div className="text-muted max-w-[9rem] truncate text-[12px] sm:max-w-xs">
                          {r.description}
                        </div>
                      )}
                    </Td>
                    <Td label="Panel" className="hidden lg:table-cell">
                      <Badge tone="neutral" className="capitalize">
                        {r.panel}
                      </Badge>
                    </Td>
                    <Td label="Users" className="hidden lg:table-cell">
                      {r.userCount}
                    </Td>
                    <Td label="Status">
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge tone={r.isActive ? "paid" : "blocked"}>
                          {r.isActive ? "Active" : "Inactive"}
                        </StatusBadge>
                        {r.isSystem && <Badge tone="gold">Protected</Badge>}
                      </div>
                    </Td>
                    <Td>
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button size="sm" variant="outline" onClick={() => setPermRole(r)}>
                          <KeyRound className="h-4 w-4" />{" "}
                          <span className="sr-only lg:not-sr-only">Permissions</span>
                        </Button>
                        {canEdit && !r.isSystem && (
                          <Button size="sm" variant="outline" onClick={() => setEditRole(r)}>
                            <Pencil className="h-4 w-4" />{" "}
                            <span className="sr-only lg:not-sr-only">Edit</span>
                          </Button>
                        )}
                        {canDelete && !r.isSystem && r.userCount === 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setError(null);
                              setDelRole(r);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />{" "}
                            <span className="sr-only lg:not-sr-only">Delete</span>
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

      <RoleFormDialog
        key={`new-${createOpen}`}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={() => {
          setCreateOpen(false);
          refresh();
        }}
        callerPanel={callerPanel}
      />
      <RoleFormDialog
        key={`edit-${editRole?.id ?? "none"}`}
        open={!!editRole}
        role={editRole ?? undefined}
        onClose={() => setEditRole(null)}
        onSaved={() => {
          setEditRole(null);
          refresh();
        }}
        callerPanel={callerPanel}
      />
      <PermissionsDialog
        role={permRole}
        canEdit={canEdit}
        onClose={() => setPermRole(null)}
        onSaved={refresh}
      />
      <Dialog
        open={!!delRole}
        onClose={() => setDelRole(null)}
        title={`Delete role "${delRole?.name ?? ""}"?`}
        footer={
          <>
            <Button variant="outline" onClick={() => setDelRole(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={doDelete}>
              Delete
            </Button>
          </>
        }
      >
        {error && (
          <Alert tone="error" className="mb-3">
            {error}
          </Alert>
        )}
        <p className="text-muted">
          This removes the role and its permission grid. Roles that still have users cannot be
          deleted.
        </p>
      </Dialog>
    </>
  );
}

function RoleFormDialog({
  open,
  role,
  onClose,
  onSaved,
  callerPanel,
}: {
  open: boolean;
  role?: RoleListItem;
  onClose: () => void;
  onSaved: () => void;
  callerPanel: Panel;
}) {
  const [v, setV] = useState({
    name: role?.name ?? "",
    description: role?.description ?? "",
    panel: (role?.panel ?? (callerPanel === "admin" ? "admin" : callerPanel)) as Panel,
    isActive: role?.isActive ?? true,
  });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  // Panels the caller may use (convenience only; the database re-checks): own panel, or any if in the admin panel.
  // An edited role keeps its own panel in the list, so the Select always shows the saved value (never silently the first option).
  const panels: readonly Panel[] =
    callerPanel === "admin"
      ? PANELS
      : role && role.panel !== callerPanel
        ? [callerPanel, role.panel]
        : [callerPanel];
  const [nameTouched, setNameTouched] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (roleNameError(v.name) !== null) {
      setNameTouched(true);
      return;
    }
    setBusy(true);
    setError(null);
    setFields({});
    try {
      if (role)
        await api(`/roles/${role.id}`, {
          method: "PATCH",
          body: {
            name: v.name.trim(),
            description: v.description.trim() || null,
            panel: v.panel,
            isActive: v.isActive,
          },
        });
      else
        await api("/roles", {
          body: {
            name: v.name.trim(),
            description: v.description.trim() || undefined,
            panel: v.panel,
          },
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
      open={open}
      onClose={onClose}
      title={role ? "Edit role" : "Create role"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="role-form"
            loading={busy}
            disabled={roleNameError(v.name) !== null}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="role-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field
          label="Role name"
          htmlFor="rf-name"
          hint={`${ROLE_NAME_LEN.min}-${ROLE_NAME_LEN.max} characters.`}
          error={
            fields.name?.[0] ?? (nameTouched ? (roleNameError(v.name) ?? undefined) : undefined)
          }
        >
          <Input
            id="rf-name"
            value={v.name}
            maxLength={ROLE_NAME_LEN.max}
            invalid={!!fields.name}
            onChange={(e) => setV({ ...v, name: e.target.value })}
            onBlur={() => setNameTouched(true)}
          />
        </Field>
        <Field label="Description (optional)" htmlFor="rf-desc" error={fields.description?.[0]}>
          <Textarea
            id="rf-desc"
            rows={2}
            maxLength={ROLE_DESCRIPTION_MAX}
            value={v.description}
            onChange={(e) => setV({ ...v, description: e.target.value })}
          />
        </Field>
        <Field
          label="Panel"
          htmlFor="rf-panel"
          hint="Decides the application shell, landing page and menu family for users of this role."
        >
          <Select
            id="rf-panel"
            value={v.panel}
            onChange={(e) => setV({ ...v, panel: e.target.value as Panel })}
          >
            {panels.map((p) => (
              <option key={p} value={p}>
                {p[0].toUpperCase() + p.slice(1)}
              </option>
            ))}
          </Select>
        </Field>
        {role && (
          <label className="flex items-center gap-2 text-[14px]">
            <Checkbox
              checked={v.isActive}
              onChange={(e) => setV({ ...v, isActive: e.target.checked })}
            />{" "}
            Role is active (users of an inactive role cannot sign in)
          </label>
        )}
      </form>
    </Dialog>
  );
}

function PermissionsDialog(props: {
  role: RoleListItem | null;
  canEdit: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  // Keyed so every open starts from a clean state and loads fresh data on mount.
  return <PermissionsEditor key={props.role?.id ?? "none"} {...props} />;
}

function PermissionsEditor({
  role,
  canEdit,
  onClose,
  onSaved,
}: {
  role: RoleListItem | null;
  canEdit: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reg, setReg] = useState<Registry | null>(null);
  const [grid, setGrid] = useState<Record<string, GridRow>>({});
  const [actions, setActions] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!role) return;
    let cancelled = false;
    Promise.all([
      // the module / action registry is static for the session: one request per tab (5 min), shared by every role dialog
      cachedGet("permissions:modules", () => api<Registry>("/permissions/modules"), 300_000),
      api<{ grid: GridRow[]; actions: string[] }>(`/roles/${role.id}/permissions`),
    ])
      .then(([r, p]) => {
        if (cancelled) return;
        setReg(r);
        setGrid(Object.fromEntries(p.grid.map((g) => [g.module_key, g])));
        setActions(new Set(p.actions));
      })
      .catch(
        (e) =>
          !cancelled && setError(e instanceof ApiError ? e.message : "Could not load permissions."),
      )
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [role]);

  const editable = !!role && !role.isSystem && canEdit;
  const hold = reg?.holdings;
  const callerCan = (m: string, a: "view" | "add" | "edit" | "delete") =>
    !!hold && (hold.isSystem || hold.grants[m]?.[a] === true);
  const callerScopeRank = (m: string) =>
    hold?.isSystem ? 3 : hold?.grants[m]?.view ? SCOPE_RANK[hold.grants[m].scope] : 0;
  const row = (m: string): GridRow =>
    grid[m] ?? {
      module_key: m,
      can_view: false,
      can_add: false,
      can_edit: false,
      can_delete: false,
      data_scope: "all",
    };

  function toggle(m: string, key: "can_view" | "can_add" | "can_edit" | "can_delete", on: boolean) {
    const r = { ...row(m), [key]: on };
    if (key === "can_view" && !on) {
      r.can_add = r.can_edit = r.can_delete = false;
    }
    if (key !== "can_view" && on) r.can_view = true;
    setGrid({ ...grid, [m]: r });
  }

  async function save() {
    if (!role || !reg) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    // Preserve rows for modules not shown (future modules) — the save is a full replace.
    const payload = Object.values(grid).filter(
      (g) => g.can_view || g.can_add || g.can_edit || g.can_delete,
    );
    try {
      await api(`/roles/${role.id}/permissions`, {
        method: "PUT",
        body: { grid: payload, actions: [...actions] },
      });
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  const released = reg?.modules.filter((m) => m.released) ?? [];
  const future = reg?.modules.filter((m) => !m.released) ?? [];

  return (
    <Dialog
      open={!!role}
      onClose={onClose}
      title={role ? `Permissions — ${role.name}` : ""}
      size="xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {editable && (
            <Button loading={busy} onClick={save} disabled={loading || !reg}>
              Save Access
            </Button>
          )}
        </>
      }
    >
      {loading && <LoadingState rows={4} />}
      {error && (
        <Alert tone="error" className="mb-3">
          {error}
        </Alert>
      )}
      {saved && (
        <Alert tone="success" className="mb-3">
          Permissions saved.
        </Alert>
      )}
      {role?.isSystem && (
        <Alert tone="info" className="mb-3">
          The Super Admin role has implicit full access to every module and action. It is protected
          and cannot be edited.
        </Alert>
      )}
      {reg && !role?.isSystem && (
        <div className="space-y-5">
          {!editable && (
            <Alert tone="info">You can view this role&apos;s access but not change it.</Alert>
          )}
          {editable && !hold?.isSystem && (
            <Alert tone="info">
              You can only grant access you hold yourself. Options beyond your own access are
              disabled and are also refused by the server.
            </Alert>
          )}
          <TableContainer className="max-h-[52vh] max-w-full overflow-y-auto">
            <Table className="min-w-[34rem]">
              <caption className="sr-only">
                Module permissions: view, add, edit, delete and data scope
              </caption>
              <THead>
                <tr>
                  <Th className={stickyHead + " left-0 z-20"}>Module</Th>
                  <Th className={stickyHead + " text-center"}>View</Th>
                  <Th className={stickyHead + " text-center"}>Add</Th>
                  <Th className={stickyHead + " text-center"}>Edit</Th>
                  <Th className={stickyHead + " text-center"}>Delete</Th>
                  <Th className={stickyHead}>Data scope</Th>
                </tr>
              </THead>
              <TBody>
                {released.map((m, i) => {
                  const r = row(m.key);
                  const settings = m.key.startsWith("settings_");
                  const groupStart =
                    i === 0 || settings !== released[i - 1].key.startsWith("settings_");
                  return (
                    <Fragment key={m.key}>
                      {groupStart && (
                        <tr>
                          <td
                            colSpan={6}
                            className="bg-page text-eyebrow text-muted-ink px-4 py-1.5 text-[11px]"
                          >
                            {settings ? "Settings & access" : "Business modules"}
                          </td>
                        </tr>
                      )}
                      <Tr>
                        <Td className="bg-card sticky left-0 font-medium">{m.label}</Td>
                        {(["view", "add", "edit", "delete"] as const).map((a) => {
                          const k = `can_${a}` as const;
                          return (
                            <Td key={a} className="text-center">
                              <Checkbox
                                aria-label={`${m.label} ${a}`}
                                checked={r[k]}
                                disabled={!editable || !callerCan(m.key, a)}
                                onChange={(e) => toggle(m.key, k, e.target.checked)}
                              />
                            </Td>
                          );
                        })}
                        <Td>
                          <Select
                            aria-label={`${m.label} data scope`}
                            value={r.data_scope}
                            disabled={!editable || !r.can_view}
                            onChange={(e) =>
                              setGrid({
                                ...grid,
                                [m.key]: { ...r, data_scope: e.target.value as DataScope },
                              })
                            }
                          >
                            {(["all", "self_downline", "own"] as DataScope[]).map((s) => (
                              <option
                                key={s}
                                value={s}
                                disabled={SCOPE_RANK[s] > callerScopeRank(m.key)}
                              >
                                {SCOPE_LABEL[s]}
                              </option>
                            ))}
                          </Select>
                        </Td>
                      </Tr>
                    </Fragment>
                  );
                })}
              </TBody>
            </Table>
          </TableContainer>

          {reg.actions.length > 0 && (
            <div>
              <h3 className="text-card-title mb-2">Special actions</h3>
              <ul className="space-y-1.5">
                {reg.actions.map((a) => (
                  <li key={a.key}>
                    <label className="flex items-start gap-2 text-[14px]">
                      <Checkbox
                        className="mt-1"
                        checked={actions.has(a.key)}
                        disabled={!editable || !(hold?.isSystem || hold?.actions.includes(a.key))}
                        onChange={(e) => {
                          const n = new Set(actions);
                          if (e.target.checked) n.add(a.key);
                          else n.delete(a.key);
                          setActions(n);
                        }}
                      />
                      <span>
                        {a.label} <span className="text-muted text-[12px]">({a.key})</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {future.length > 0 && (
            <p className="text-muted text-[13px]">
              Modules not yet released ({future.map((m) => m.label).join(", ")}) keep their current
              access and are not editable until they ship.
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
