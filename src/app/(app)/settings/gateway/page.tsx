import type { Metadata } from "next";
import { GatewaySettings } from "@/components/features/gateway/gateway-settings";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { readGatewaySettings } from "@/server/services/gateway-settings";

export const metadata: Metadata = { title: "Payment Gateway" };

export default async function GatewaySettingsPage() {
  const session = await requirePageSession({ module: "settings_gateway" });
  const settings = await readGatewaySettings(session.db);
  return (
    <div>
      <PageHeader
        title="Payment Gateway"
        description="Enable or disable online payments and choose the mode (FR-PGW-006). Credentials are never shown here."
      />
      <GatewaySettings
        initial={settings}
        canEdit={can(session.access, "settings_gateway", "edit")}
      />
    </div>
  );
}
