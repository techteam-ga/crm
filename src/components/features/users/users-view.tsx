"use client";

import { KeyRound, Plus, Unlock, UserCheck, UserX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  FilterBar,
  Input,
  Pagination,
  SearchInput,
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
import { ValidatedField } from "@/components/ui/validated-input";
import { api, ApiError } from "@/lib/api-client";
import { sanitizeUserId, TEMP_PASSWORD_MAX, USER_ID_MAX, userIdError } from "@/lib/form-rules";
import { fieldError, normalizeName } from "@/lib/validators";

export type UserListItem = {
  id: string;
  userId: string;
  fullName: string;
  roleId: string;
  roleName: string;
  roleIsSystem: boolean;
  status: "active" | "inactive";
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
};
export type AssignableRole = { id: string; name: string; panel: string };

type Props = {
  users: UserListItem[];
  roles: AssignableRole[];
  canAdd: boolean;
  canEdit: boolean;
  isSuperAdmin: boolean;
  currentUserId: string;
  /** server paging (Settings > Users); absent = one unpaged list (dev preview) */
  total?: number;
  page?: number;
  pageSize?: number;
  /** the server-side search term */
  q?: string;
};

type Confirm = {
  kind: "deactivate" | "reactivate" | "reset" | "unlock";
  user: UserListItem;
} | null;

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
const isLocked = (u: UserListItem) =>
  !!u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now();

export function UsersView({
  users,
  roles,
  canAdd,
  canEdit,
  isSuperAdmin,
  currentUserId,
  total,
  page = 1,
  pageSize,
  q,
}: Props) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // search runs on the server (GET ?q=) so it covers every page, not just the rows on screen
  const shown = users;
  const link = (p: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (p > 1) sp.set("page", String(p));
    const s = sp.toString();
    return `/settings/users${s ? `?${s}` : ""}`;
  };
  /** The temporary password lives ONLY in this React state (never storage) and disappears when the dialog closes. */
  const [secret, setSecret] = useState<{ title: string; userId: string; password: string } | null>(
    null,
  );

  async function runConfirm() {
    if (!confirm) return;
    setBusy(true);
    setError(null);
    try {
      const { kind, user } = confirm;
      if (kind === "deactivate" || kind === "reactivate") {
        await api(`/users/${user.id}/status`, {
          body: { status: kind === "deactivate" ? "inactive" : "active" },
        });
      } else if (kind === "unlock") {
        await api(`/users/${user.id}/unlock`, { method: "POST", body: {} });
      } else {
        const res = await api<{ temporaryPassword: string }>(`/users/${user.id}/reset-password`, {
          body: {},
        });
        setSecret({
          title: "Password reset",
          userId: user.userId,
          password: res.temporaryPassword,
        });
      }
      setConfirm(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  const verb = {
    deactivate: "Deactivate",
    reactivate: "Reactivate",
    reset: "Reset password for",
    unlock: "Unlock",
  } as const;

  return (
    <>
      <FilterBar method="get" action="/settings/users">
        <div className="min-w-[200px] flex-1">
          <SearchInput
            aria-label="Search users"
            name="q"
            placeholder="User ID, name or role"
            defaultValue={q ?? ""}
          />
        </div>
        {canAdd && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> Create User
          </Button>
        )}
      </FilterBar>

      <Card className="p-0">
        {users.length === 0 && !q ? (
          <EmptyState title="No users yet" description="Create the first user to get started." />
        ) : shown.length === 0 ? (
          <EmptyState title="No users match your search" description="Try a different term." />
        ) : (
          <TableContainer flush>
            <Table cards>
              <caption className="sr-only">Users</caption>
              <THead>
                <tr>
                  <Th>User ID</Th>
                  <Th className="hidden xl:table-cell">Name</Th>
                  <Th className="hidden xl:table-cell">Role</Th>
                  <Th>Status</Th>
                  <Th>Last login</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </THead>
              <TBody>
                {shown.map((u) => (
                  <Tr key={u.id}>
                    <Td className="font-medium">
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden
                          className="bg-primary/10 text-primary hidden h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold sm:flex"
                        >
                          {u.fullName.trim().charAt(0).toUpperCase() || "?"}
                        </span>
                        <div className="min-w-0">
                          {u.userId}
                          <div className="text-muted text-[12px] font-normal max-md:hidden xl:hidden">
                            {u.fullName}
                          </div>
                          <div className="text-muted text-[12px] font-normal max-md:hidden xl:hidden">
                            {u.roleName}
                          </div>
                        </div>
                      </div>
                    </Td>
                    <Td label="Name" className="hidden xl:table-cell">
                      {u.fullName}
                    </Td>
                    <Td label="Role" className="hidden xl:table-cell">
                      <Badge tone={u.roleIsSystem ? "gold" : "primary"}>{u.roleName}</Badge>
                    </Td>
                    <Td label="Status">
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge tone={u.status === "active" ? "paid" : "blocked"}>
                          {u.status === "active" ? "Active" : "Inactive"}
                        </StatusBadge>
                        {isLocked(u) && <StatusBadge tone="overdue">Locked</StatusBadge>}
                        {u.mustChangePassword && (
                          <StatusBadge tone="partial">Password change due</StatusBadge>
                        )}
                      </div>
                    </Td>
                    <Td label="Last login">{fmt(u.lastLoginAt)}</Td>
                    <Td>
                      <div className="flex flex-wrap justify-end gap-1">
                        {canEdit &&
                          u.id !== currentUserId &&
                          (!u.roleIsSystem || isSuperAdmin) &&
                          (u.status === "active" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label="Deactivate user"
                              title="Deactivate user"
                              onClick={() => setConfirm({ kind: "deactivate", user: u })}
                            >
                              <UserX className="h-4 w-4" />{" "}
                              <span className="sr-only xl:not-sr-only">Deactivate</span>
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              aria-label="Reactivate user"
                              title="Reactivate user"
                              onClick={() => setConfirm({ kind: "reactivate", user: u })}
                            >
                              <UserCheck className="h-4 w-4" />{" "}
                              <span className="sr-only xl:not-sr-only">Reactivate</span>
                            </Button>
                          ))}
                        {isSuperAdmin && u.id !== currentUserId && (
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label="Reset password"
                            title="Reset password"
                            onClick={() => setConfirm({ kind: "reset", user: u })}
                          >
                            <KeyRound className="h-4 w-4" />{" "}
                            <span className="sr-only xl:not-sr-only">Reset</span>
                          </Button>
                        )}
                        {isSuperAdmin && isLocked(u) && (
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label="Unlock account"
                            title="Unlock account"
                            onClick={() => setConfirm({ kind: "unlock", user: u })}
                          >
                            <Unlock className="h-4 w-4" />{" "}
                            <span className="sr-only xl:not-sr-only">Unlock</span>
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
      {total !== undefined && pageSize ? (
        <Pagination
          className="mt-4"
          total={total}
          page={page}
          pages={Math.max(1, Math.ceil(total / pageSize))}
          pageSize={pageSize}
          noun="user"
          href={link}
        />
      ) : null}

      <CreateUserDialog
        open={createOpen}
        roles={roles}
        onClose={() => setCreateOpen(false)}
        onCreated={(s) => {
          setCreateOpen(false);
          setSecret(s);
          router.refresh();
        }}
      />

      <Dialog
        open={!!confirm}
        onClose={() => {
          setConfirm(null);
          setError(null);
        }}
        title={confirm ? `${verb[confirm.kind]} ${confirm.user.userId}?` : ""}
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setConfirm(null);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant={confirm?.kind === "deactivate" ? "danger" : "primary"}
              loading={busy}
              onClick={runConfirm}
            >
              Confirm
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
          {confirm?.kind === "deactivate" &&
            "The user will be signed out of access immediately and cannot log in. Their history is kept."}
          {confirm?.kind === "reactivate" && "The user will be able to log in again."}
          {confirm?.kind === "reset" &&
            "A new temporary password will be generated and shown once. The user must change it at their next login."}
          {confirm?.kind === "unlock" &&
            "The temporary lock will be cleared and failed-login attempts reset."}
        </p>
      </Dialog>

      <Dialog
        open={!!secret}
        onClose={() => setSecret(null)}
        title={secret?.title ?? ""}
        footer={<Button onClick={() => setSecret(null)}>Done</Button>}
      >
        {secret && (
          <div className="space-y-3">
            <Alert tone="warning">
              Copy this temporary password now. It is shown only once and cannot be retrieved later.
            </Alert>
            <div className="text-label">User ID</div>
            <div className="font-medium">{secret.userId}</div>
            <div className="text-label">Temporary password</div>
            <code className="bg-table-head block rounded-lg px-3 py-2 text-[15px] break-all select-all">
              {secret.password}
            </code>
            <p className="text-muted text-[13px]">
              The user must choose a new password at first login.
            </p>
          </div>
        )}
      </Dialog>
    </>
  );
}

function CreateUserDialog({
  open,
  roles,
  onClose,
  onCreated,
}: {
  open: boolean;
  roles: AssignableRole[];
  onClose: () => void;
  onCreated: (s: { title: string; userId: string; password: string }) => void;
}) {
  const [v, setV] = useState({ userId: "", fullName: "", roleId: "", temporaryPassword: "" });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState<{ userId?: boolean }>({});
  const valid =
    userIdError(v.userId) === null && fieldError("name", v.fullName, true) === null && !!v.roleId;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) {
      setTouched({ userId: true });
      return;
    }
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const res = await api<{ userId: string; temporaryPassword: string }>("/users", {
        body: {
          userId: v.userId.trim(),
          fullName: normalizeName(v.fullName),
          roleId: v.roleId,
          ...(v.temporaryPassword ? { temporaryPassword: v.temporaryPassword } : {}),
        },
      });
      setV({ userId: "", fullName: "", roleId: "", temporaryPassword: "" });
      onCreated({ title: "User created", userId: res.userId, password: res.temporaryPassword });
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
      title="Create user"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="create-user-form" loading={busy} disabled={!valid}>
            Create
          </Button>
        </>
      }
    >
      <form id="create-user-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field
          label="User ID"
          htmlFor="cu-userid"
          hint="4–32 characters: letters, numbers, dot, underscore, hyphen. Saved in lower case."
          error={
            fields.userId?.[0] ??
            (touched.userId ? (userIdError(v.userId) ?? undefined) : undefined)
          }
        >
          <Input
            id="cu-userid"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            maxLength={USER_ID_MAX}
            invalid={!!fields.userId}
            value={v.userId}
            onChange={(e) => setV({ ...v, userId: sanitizeUserId(e.target.value) })}
            onBlur={() => setTouched((t) => ({ ...t, userId: true }))}
          />
        </Field>
        <ValidatedField
          kind="name"
          id="cu-name"
          label="Full name"
          required
          value={v.fullName}
          onChange={(fullName) => setV({ ...v, fullName })}
          serverError={fields.fullName?.[0]}
        />
        <Field
          label="Role"
          htmlFor="cu-role"
          error={fields.roleId?.[0]}
          hint={roles.length === 0 ? "No roles available for you to assign." : undefined}
        >
          <Select
            id="cu-role"
            value={v.roleId}
            onChange={(e) => setV({ ...v, roleId: e.target.value })}
          >
            <option value="">Select a role…</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Temporary password (optional)"
          htmlFor="cu-pass"
          hint="Leave blank to generate one. The user must change it at first login."
          error={fields.temporaryPassword?.[0]}
        >
          <Input
            id="cu-pass"
            type="text"
            autoComplete="off"
            maxLength={TEMP_PASSWORD_MAX}
            invalid={!!fields.temporaryPassword}
            value={v.temporaryPassword}
            onChange={(e) => setV({ ...v, temporaryPassword: e.target.value })}
          />
        </Field>
      </form>
    </Dialog>
  );
}
