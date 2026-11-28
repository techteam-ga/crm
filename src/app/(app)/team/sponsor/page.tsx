import type { Metadata } from "next";
import { SponsorCard } from "@/components/features/associates/sponsor-card";
import { PendingJoinRequests } from "@/components/features/onboarding/pending-requests";
import { TruncationNote } from "@/components/ui/truncation-note";
import { PageHeader } from "@/components/ui";
import { ASSOCIATE_PANELS } from "@/lib/associates";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import {
  bookingAfterApproval,
  PENDING_JOIN_LIMIT,
  pendingJoinsForViewer,
} from "@/server/services/associate-onboarding";
import { mySponsorCard } from "@/server/services/associates";

export const metadata: Metadata = { title: "Sponsor Code & Join" };

/** Sponsor Code & Join (P24). */
export default async function SponsorPage() {
  const session = await requirePageSession({ module: "associates", panels: ASSOCIATE_PANELS });
  const [me, pending] = await Promise.all([
    mySponsorCard(session.db, session.authUserId),
    pendingJoinsForViewer(session.db),
  ]);
  const booking = pending.decidable.length
    ? await bookingAfterApproval(session.db, session.access)
    : null;
  return (
    <div>
      <PageHeader title="Sponsor Code & Join" description="Bring new associates into your team." />
      <SponsorCard
        hasProfile={!!me}
        sponsorCode={me?.sponsorCode ?? null}
        associateName={me?.fullName ?? null}
        rankCode={me?.rank ? String(me.rank.code) : null}
        canReview={can(session.access, "associates", "edit")}
      />
      <div className="mt-4">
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
      </div>
    </div>
  );
}
