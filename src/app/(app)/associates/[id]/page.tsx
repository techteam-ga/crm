import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AssociateDetail } from "@/components/features/associates/associate-detail";
import { AssociateDetailWithBooking } from "@/components/features/onboarding/associate-approval";
import { OnboardingCard } from "@/components/features/onboarding/onboarding-card";
import { Breadcrumb, PageHeader } from "@/components/ui";
import { ASSOCIATE_PANELS } from "@/lib/associates";
import { can, scopeOf } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { AppError } from "@/server/http/errors";
import {
  bookingAfterApproval,
  canDecideJoin,
  getOnboardingDetails,
} from "@/server/services/associate-onboarding";
import { getAssociate, listLinkableUsers } from "@/server/services/associates";
import { queryParams } from "../../query-params";

/** Only directory filter keys survive the round trip through ?from= (no open redirect, no injected params). */
const FROM_KEYS = ["q", "rank", "status", "approval", "page", "view"] as const;
function safeFrom(raw: string | undefined): string {
  if (!raw) return "";
  const src = new URLSearchParams(raw);
  const out = new URLSearchParams();
  for (const k of FROM_KEYS) {
    const v = src.get(k);
    if (v && v.length <= 80) out.set(k, v);
  }
  return out.toString();
}

export const metadata: Metadata = { title: "Associate" };

/** View Associate (P22). Invisible to the caller = 404. The login link section is for the Super Admin only. */
export default async function AssociatePage({
  params,
  searchParams,
}: PageProps<"/associates/[id]">) {
  const session = await requirePageSession({ module: "associates", panels: ASSOCIATE_PANELS });
  const { id } = await params;
  const sp = queryParams(await searchParams, ["created", "booking", "from"]);
  const from = safeFrom(sp.from);
  const backHref = from ? `/associates?${from}` : "/associates";
  const canAdd = can(session.access, "associates", "add");
  const addAnotherHref = canAdd ? `/associates?${from ? `${from}&` : ""}new=1` : null;
  const bookingId = sp.booking && z.uuid().safeParse(sp.booking).success ? sp.booking : null;
  if (!z.uuid().safeParse(id).success) notFound();
  const canManageLogin = session.role.isSystem;
  const [associate, linkableUsers] = await Promise.all([
    getAssociate(session.db, id, { withLogin: canManageLogin }).catch((e) => {
      if (e instanceof AppError && e.status === 404) notFound();
      throw e;
    }),
    canManageLogin ? listLinkableUsers(session.db) : Promise.resolve([]),
  ]);
  // self-registration: who may decide a pending request (sponsor / upline / staff) and the registration profile (RLS: person + staff)
  const pending = associate.approvalStatus === "pending";
  const [canDecide, onboarding, booking] = await Promise.all([
    pending ? canDecideJoin(session.db, id) : Promise.resolve(false),
    getOnboardingDetails(session.db, id, {
      unmasked: session.role.isSystem,
    }).catch(() => null),
    pending ? bookingAfterApproval(session.db, session.access) : Promise.resolve(null),
  ]);
  const detailProps = {
    associate,
    ranks: [],
    canEdit: can(session.access, "associates", "edit"),
    canDeactivate: can(session.access, "associates", "delete"),
    canManageLogin,
    linkableUsers,
    backHref,
    addAnotherHref,
    justCreated: sp.created === "1",
    bookingId,
    canBook:
      can(session.access, "bookings", "add") && scopeOf(session.access, "bookings") === "all",
    canDecide,
  };
  return (
    <div>
      <PageHeader
        title={associate.fullName}
        description="Associate profile"
        breadcrumbs={
          <Breadcrumb
            items={[{ label: "Associates", href: backHref }, { label: associate.fullName }]}
          />
        }
      />
      {/* a pending request approved by staff with full booking access opens the "Assign a booking" pop-up */}
      {canDecide && booking ? (
        <AssociateDetailWithBooking {...detailProps} booking={booking} />
      ) : (
        <AssociateDetail {...detailProps} />
      )}
      {onboarding && (
        <div className="mt-4">
          <OnboardingCard details={onboarding} />
        </div>
      )}
    </div>
  );
}
