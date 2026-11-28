import type { Metadata } from "next";
import { PenaltySettings } from "@/components/features/settings/penalty-settings";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { readPenaltySettings } from "@/server/services/penalty-settings";

export const metadata: Metadata = { title: "Late Penalty" };

export default async function LatePenaltyPage() {
  const session = await requirePageSession({ module: "settings_penalty" });
  const settings = await readPenaltySettings(session.db);
  return (
    <div>
      <PageHeader
        title="Late Penalty"
        description="Turn the late-payment penalty on or off and set its rule. It applies only while enabled."
      />
      <PenaltySettings initial={settings} canEdit={can(session.access, "settings_penalty", "edit")} />
    </div>
  );
}
