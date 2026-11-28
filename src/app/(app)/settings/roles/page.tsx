import type { Metadata } from "next";
import { RolesView } from "@/components/features/roles/roles-view";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { listRoles } from "@/server/services/roles";

export const metadata: Metadata = { title: "Roles & Permissions" };

export default async function RolesPage() {
  const session = await requirePageSession({ module: "settings_roles" });
  const roles = await listRoles(session.db);
  return (
    <div>
      <PageHeader
        title="Roles & Permissions"
        description="Create roles and tick View / Add / Edit / Delete access per module (FR-ROL-001, FR-ROL-002)."
      />
      <RolesView
        roles={roles}
        canAdd={can(session.access, "settings_roles", "add")}
        canEdit={can(session.access, "settings_roles", "edit")}
        canDelete={can(session.access, "settings_roles", "delete")}
        callerPanel={session.role.panel}
      />
    </div>
  );
}
