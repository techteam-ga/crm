import type { Metadata } from "next";
import { SecurityForm } from "@/components/features/security/security-form";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { readSecuritySettings } from "@/server/services/security-settings";

export const metadata: Metadata = { title: "Security Settings" };

export default async function SecuritySettingsPage() {
  const session = await requirePageSession({ module: "settings_security" });
  const values = await readSecuritySettings(session.db);
  return (
    <div>
      <PageHeader
        title="Security Settings"
        description="Configurable login and session behaviour (FR-AUT-005, FR-AUT-006)."
      />
      <SecurityForm initial={values} canEdit={can(session.access, "settings_security", "edit")} />
    </div>
  );
}
