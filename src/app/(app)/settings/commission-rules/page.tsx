import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RankRulesEditor } from "@/components/features/sales-team/rank-rules-editor";
import { PageHeader } from "@/components/ui";
import { LANDING_PATH } from "@/lib/constants";
import { requirePageSession } from "@/server/auth/page-guard";
import { listCommissionSettings, listRankRules } from "@/server/services/commissions";

export const metadata: Metadata = { title: "Commission Rules" };

/** Settings › Commission Rules (P37) and Promotion Targets (P38). Super Admin only; nothing here is hard-coded in the application. */
export default async function CommissionRulesPage() {
  const session = await requirePageSession({ module: "settings_roles" });
  if (!session.role.isSystem) redirect(LANDING_PATH);
  const [ranks, settings] = await Promise.all([
    listRankRules(session.db),
    listCommissionSettings(session.db),
  ]);
  return (
    <div>
      <PageHeader
        title="Commission Rules"
        description="Commission percentages, review periods and promotion targets for each rank."
      />
      <RankRulesEditor ranks={ranks} settings={settings} />
    </div>
  );
}
