import type { Metadata } from "next";
import { z } from "zod";
import { PromotionRequests, TargetProgress } from "@/components/features/sales-team/career-view";
import { Alert, Field, FilterBar, PageHeader, Select, Button } from "@/components/ui";
import { can, hasAction } from "@/lib/permissions";
import { SALES_PANELS } from "@/lib/sales-team";
import { requirePageSession } from "@/server/auth/page-guard";
import { careerProgress, listPromotions, ownAssociateId } from "@/server/services/career";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Rank & Promotion" };

/** Rank & Promotion (P25, FR-CAR-001..008): My Target / Target Progress, criteria status and Management approvals. */
export default async function CareerPage({ searchParams }: PageProps<"/career">) {
  const session = await requirePageSession({ module: "career", panels: SALES_PANELS });
  const sp = queryParams(await searchParams, ["associate"]);
  const own = await ownAssociateId(session.db, session.authUserId);
  const picked = z.uuid().safeParse(sp.associate).success ? sp.associate : undefined;
  const target = picked ?? own ?? undefined;

  const [progress, promotions, options] = await Promise.all([
    target ? careerProgress(session.db, target).catch(() => null) : Promise.resolve(null),
    listPromotions(session.db).catch(() => []),
    can(session.access, "associates", "view")
      ? session.db
          .from("associates")
          .select("id, full_name, associate_code")
          .eq("approval_status", "approved")
          .eq("status", "active")
          .order("full_name")
          .limit(500)
          .then(
            (r) => r.data ?? [],
            () => [],
          )
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={session.role.panel === "advisor" ? "My Target & Rank" : "Rank & Promotion"}
        description="Target progress and promotion criteria."
      />
      {options.length > 1 && (
        <FilterBar method="get" action="/career">
          <div className="w-full sm:w-80">
            <Field label="Associate" htmlFor="ca-assoc">
              <Select id="ca-assoc" name="associate" defaultValue={target ?? ""} required>
                <option value="" disabled>
                  Select an associate
                </option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.full_name} ({String(o.associate_code)})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Button type="submit">Show</Button>
        </FilterBar>
      )}
      {progress && target ? (
        <TargetProgress
          progress={progress}
          associateId={target}
          canProcess={can(session.access, "career", "edit")}
        />
      ) : (
        <Alert tone="info" data-testid="no-progress">
          {target
            ? "Target progress is not available for this associate."
            : options.length > 1
              ? "Select an associate to see their target progress."
              : "Your login is not linked to an associate profile."}
        </Alert>
      )}
      {(promotions.length > 0 || hasAction(session.access, "promotion.approve")) && (
        <PromotionRequests
          items={promotions}
          canDecide={hasAction(session.access, "promotion.approve")}
        />
      )}
    </div>
  );
}
