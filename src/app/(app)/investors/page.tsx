import type { Metadata } from "next";
import { InvestorsView, ReferralsCard } from "@/components/features/sales-team/investors-view";
import { PageHeader } from "@/components/ui";
import { can, hasAction, scopeOf } from "@/lib/permissions";
import { investorQuerySchema } from "@/lib/schemas";
import { INVESTOR_PANELS } from "@/lib/sales-team";
import { requirePageSession } from "@/server/auth/page-guard";
import { listInvestments, listInvestorLoginOptions, myReferrals } from "@/server/services/career";
import { listProjects } from "@/server/services/projects";
import { queryParams, redirectPastLastPage } from "../query-params";

export const metadata: Metadata = { title: "Investors" };

/**
 * Investors (P26–P28). Staff with full scope: the Investor List with Add Investor, Verify Payment and (Super Admin) Link login. An Investor: own investment
 * and status ("Returns: format pending"). An Advisor: own referrals (list and status, no amounts).
 */
export default async function InvestorsPage({ searchParams }: PageProps<"/investors">) {
  const session = await requirePageSession({ module: "investors", panels: INVESTOR_PANELS });
  const panel = session.role.panel;
  const scope = scopeOf(session.access, "investors");
  if (panel === "advisor") {
    const referrals = await myReferrals(session.db).catch(() => []);
    return (
      <div>
        <PageHeader
          title="My Investor Referrals"
          description="Investors who invested with your Sponsor Code."
        />
        <ReferralsCard referrals={referrals} />
      </div>
    );
  }
  const mine = panel === "investor";
  const parsed = investorQuerySchema.safeParse(queryParams(await searchParams, ["q", "status", "page"]));
  const filters = mine || !parsed.success ? { page: 1 } : parsed.data;
  const canAdd = !mine && can(session.access, "investors", "add") && scope === "all";
  const [list, projects, loginOptions] = await Promise.all([
    listInvestments(session.db, filters),
    canAdd ? listProjects(session.db).catch(() => []) : Promise.resolve([]),
    session.role.isSystem
      ? listInvestorLoginOptions(session.db).catch(() => [])
      : Promise.resolve([]),
  ]);
  if (!mine) redirectPastLastPage("/investors", filters, filters.page, list.total, list.pageSize);
  return (
    <div>
      <PageHeader
        title={mine ? "My Investment" : "Investors"}
        description={mine ? "Your investment and its payment status." : "Investments and payment verification."}
      />
      <InvestorsView
        investments={list.investments}
        total={list.total}
        pageSize={list.pageSize}
        filters={filters}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        canAdd={canAdd}
        canVerify={!mine && hasAction(session.access, "investment.verify")}
        canLink={session.role.isSystem}
        loginOptions={loginOptions}
        mine={mine}
      />
    </div>
  );
}
