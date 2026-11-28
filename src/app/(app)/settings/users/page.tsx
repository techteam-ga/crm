import type { Metadata } from "next";
import { UsersView } from "@/components/features/users/users-view";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { usersQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import { assignableRoles, listUsers } from "@/server/services/users";
import { queryParams } from "../../query-params";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage({ searchParams }: PageProps<"/settings/users">) {
  const session = await requirePageSession({ module: "settings_users" });
  const canAdd = can(session.access, "settings_users", "add");
  const canEdit = can(session.access, "settings_users", "edit");
  const parsed = usersQuerySchema.safeParse(queryParams(await searchParams, ["q", "page"]));
  const filters = parsed.success ? parsed.data : { page: 1 };
  const [list, roles] = await Promise.all([
    listUsers(session.db, filters),
    canAdd ? assignableRoles(session.db) : Promise.resolve([]),
  ]);
  return (
    <div>
      <PageHeader
        title="Users"
        description="Create users, assign roles, deactivate accounts and reset passwords (FR-ROL-005, FR-AUT-004)."
      />
      <UsersView
        users={list.users}
        total={list.total}
        page={list.page}
        pageSize={list.pageSize}
        q={"q" in filters ? filters.q : undefined}
        roles={roles}
        canAdd={canAdd}
        canEdit={canEdit}
        isSuperAdmin={session.role.isSystem}
        currentUserId={session.authUserId}
      />
    </div>
  );
}
