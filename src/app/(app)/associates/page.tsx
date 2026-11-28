import type { Metadata } from "next";
import { AssociatesView } from "@/components/features/associates/associates-view";
import { Alert, PageHeader } from "@/components/ui";
import { ASSOCIATE_PANELS } from "@/lib/associates";
import { can, scopeOf } from "@/lib/permissions";
import { associateListQuerySchema } from "@/lib/schemas";
import { requirePageSession } from "@/server/auth/page-guard";
import {
  listAssociates,
  listRankFilter,
  listRankOptions,
  listSponsorOptions,
} from "@/server/services/associates";
import { listProjects } from "@/server/services/projects";
import { queryParams } from "../query-params";

export const metadata: Metadata = { title: "Associates" };

/** Associate Directory (P22). An Advisor sees only their own linked profile (no hierarchy exists yet). */
export default async function AssociatesPage({ searchParams }: PageProps<"/associates">) {
  const session = await requirePageSession({ module: "associates", panels: ASSOCIATE_PANELS });
  const raw = queryParams(await searchParams, [
    "q",
    "rank",
    "status",
    "approval",
    "page",
    "view",
    "new",
  ]);
  const parsed = associateListQuerySchema.safeParse(raw);
  const filters = parsed.success ? parsed.data : { page: 1 };
  const canAdd = can(session.access, "associates", "add");
  // The optional booking section needs full booking + customer access (it books for any customer, with this associate as seller).
  const canBook =
    canAdd &&
    can(session.access, "bookings", "add") &&
    scopeOf(session.access, "bookings") === "all" &&
    can(session.access, "customers", "view") &&
    can(session.access, "customers", "add") &&
    scopeOf(session.access, "customers") === "all";
  // The Add dialog's option lists (ranks, sponsors, projects) are loaded only while it is open (?new=1): no extra queries on a plain visit.
  const adding = canAdd && raw.new === "1";
  let rankError = false;
  const [result, ranks, addRanks, sponsors, projects] = await Promise.all([
    listAssociates(session.db, filters),
    listRankFilter(session.db).catch(() => []),
    adding
      ? listRankOptions(session.db).catch(() => {
          rankError = true;
          return [];
        })
      : Promise.resolve([]),
    adding ? listSponsorOptions(session.db).catch(() => []) : Promise.resolve([]),
    adding && canBook ? listProjects(session.db).catch(() => []) : Promise.resolve([]),
  ]);
  return (
    <div>
      <PageHeader
        title="Associate Directory"
        description="Associates, their rank, sponsor and status."
      />
      {rankError && (
        <Alert tone="error" className="mb-4">
          The rank list could not be loaded, so new associates cannot be added right now. Reload the
          page to try again.
        </Alert>
      )}
      <AssociatesView
        associates={result.associates}
        total={result.total}
        pageSize={result.pageSize}
        filters={filters}
        ranks={ranks}
        addRanks={addRanks}
        sponsors={sponsors}
        canAdd={canAdd}
        projects={projects.map((p) => ({ id: p.id, name: p.name, location: p.location }))}
        canBook={canBook}
      />
    </div>
  );
}
