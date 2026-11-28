import type { Metadata } from "next";
import { TeamTree } from "@/components/features/associates/team-tree";
import { PendingJoinRequests } from "@/components/features/onboarding/pending-requests";
import { TruncationNote } from "@/components/ui/truncation-note";
import { PageHeader } from "@/components/ui";
import { ASSOCIATE_PANELS } from "@/lib/associates";
import { requirePageSession } from "@/server/auth/page-guard";
import {
  bookingAfterApproval,
  PENDING_JOIN_LIMIT,
  pendingJoinsForViewer,
} from "@/server/services/associate-onboarding";
import { teamTree } from "@/server/services/associates";

export const metadata: Metadata = { title: "Team Tree" };

/** Team Tree (P23). An Advisor sees own + downline; Super Admin / Management / Sales Admin see the whole network. Scope is decided by the database. */
export default async function TeamPage() {
  const session = await requirePageSession({ module: "associates", panels: ASSOCIATE_PANELS });
  const [{ roots, total }, pending] = await Promise.all([
    teamTree(session.db),
    pendingJoinsForViewer(session.db),
  ]);
  const booking = pending.decidable.length
    ? await bookingAfterApproval(session.db, session.access)
    : null;
  return (
    <div>
      <PageHeader
        title={session.role.panel === "advisor" ? "My Team" : "Team Tree"}
        description="The upline–downline network by sponsor."
      />
      <div className="space-y-4">
        <TruncationNote
          list={pending}
          limit={PENDING_JOIN_LIMIT}
          noun="oldest pending join requests"
          hint="Decide these to see the rest."
        />
        <PendingJoinRequests
          requests={pending.requests}
          decidable={pending.decidable}
          booking={booking}
        />
        <TeamTree roots={roots} total={total} />
      </div>
    </div>
  );
}
