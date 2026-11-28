import type { ReactNode } from "react";
import { AssociateDetail } from "@/components/features/associates/associate-detail";
import { ApplicationPanel } from "@/components/features/onboarding/application-panel";
import { AssociateDetailWithBooking } from "@/components/features/onboarding/associate-approval";
import { OnboardingCard } from "@/components/features/onboarding/onboarding-card";
import { PendingJoinRequests } from "@/components/features/onboarding/pending-requests";
import { Brand } from "@/components/layout";
import { PageHeader } from "@/components/ui";
import type { AssociateDetailView } from "@/lib/associates";
import type {
  ApplicationView,
  OnboardingDetails,
  OnboardingStatus,
  PendingJoinRequest,
} from "@/lib/onboarding";

/**
 * Associate self-registration dev-preview screens (migration 20270509100000_associate_onboarding). FIXTURES ONLY — nothing is read from or written to a
 * database. They render the same components as /application, /team, /team/sponsor and /associates/[id] so the Playwright evidence suite
 * (tests/e2e/onboarding.spec.ts) can prove layout and client behaviour at 1280 / 768 / 375 without Supabase. The database rules are proven by
 * tests/db/associate-onboarding.test.ts.
 */
type FrameFn = (p: { active: string; children: ReactNode }) => ReactNode;

const DOC_TYPES = [
  { id: "11111111-1111-4111-8111-111111111111", label: "PAN card", required: true },
  { id: "22222222-2222-4222-8222-222222222222", label: "Address proof", required: true },
  { id: "33333333-3333-4333-8333-333333333333", label: "Photograph", required: true },
  {
    id: "44444444-4444-4444-8444-444444444444",
    label: "Bank proof (cancelled cheque / passbook)",
    required: true,
  },
];

const application = (
  status: OnboardingStatus,
  o: Partial<ApplicationView> = {},
): ApplicationView => ({
  id: "ap1",
  fullName: "ZZ Joiner Priya",
  mobile: "9812345678",
  email: "priya@example.com",
  associateCode: status === "profile_pending" ? "DEV-ASC-000077" : null,
  status,
  rejectReason: status === "rejected" ? "Mobile number could not be verified." : null,
  submittedAt: "2026-11-20T05:30:00Z",
  decidedAt: status === "awaiting_approval" ? null : "2026-11-21T06:00:00Z",
  completedAt: null,
  sponsorName: "ZZ Sponsor Ravi",
  dateOfBirth: "1992-04-10",
  city: "Pune",
  state: "Maharashtra",
  documents: [],
  documentTypes: DOC_TYPES,
  joiningFee: 0,
  feeModes: ["UPI", "Bank transfer", "Cheque", "Cash"],
  ...o,
});

const pending: PendingJoinRequest[] = [
  {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    fullName: "ZZ Joiner Priya",
    mobile: "9812345678",
    email: "priya@example.com",
    submittedAt: "2026-11-20T05:30:00Z",
    selfRegistered: true,
    sponsor: { id: "s1", fullName: "ZZ Sponsor Ravi", associateCode: "DEV-ASC-000012" },
  },
  {
    id: "aaaaaaaa-0000-4000-8000-000000000002",
    fullName: "ZZ Joiner Karan",
    mobile: "9823456789",
    email: null,
    submittedAt: "2026-11-21T04:10:00Z",
    selfRegistered: true,
    sponsor: { id: "s2", fullName: "ZZ Downline Neha", associateCode: "DEV-ASC-000019" },
  },
];

const details: OnboardingDetails = {
  status: "active",
  completedAt: "2026-11-21T08:00:00Z",
  pan: "ABCDE1234F",
  aadhaarLast4: "2346",
  profession: "Salaried",
  dateOfBirth: "1992-04-10",
  address: "12 MG Road, Pune, Maharashtra, 411001",
  bank: { holder: "ZZ Joiner Priya", account: "XXXX9012", ifsc: "HDFC0001234", name: "HDFC Bank" },
  nominee: { name: "ZZ Nominee Arjun", relationship: "Spouse", phone: "9876543210" },
  joiningFee: {
    amount: 2500,
    mode: "UPI",
    reference: "UTR123456789012",
    paidOn: "2026-11-21",
    status: "recorded",
  },
  documents: DOC_TYPES.map((t, i) => ({
    id: `d${i}`,
    filename: `${t.label.split(" ")[0]!.toLowerCase()}.pdf`,
    uploadedAt: "2026-11-21T07:00:00Z",
    type: t.label,
  })),
};

const pendingAssociate: AssociateDetailView = {
  id: "aaaaaaaa-0000-4000-8000-000000000001",
  associateCode: null,
  approvalStatus: "pending",
  sponsor: { id: "s1", fullName: "ZZ Sponsor Ravi", associateCode: "DEV-ASC-000012" },
  sponsorCode: null,
  mobile: "9812345678",
  email: "priya@example.com",
  profession: null,
  fullName: "ZZ Joiner Priya",
  rank: { id: "r1", code: "PA", name: "Property Advisor", level: 1 },
  joiningDate: "2026-11-20",
  status: "active",
  hasLogin: false,
  gst: null,
  aadhaar: null,
  pan: null,
  rejectReason: null,
  downlineCount: 0,
  createdAt: "2026-11-20T05:30:00Z",
  deactivatedAt: null,
  login: null,
  history: [],
};

const bookingProjects = [
  { id: "bbbbbbbb-0000-4000-8000-000000000001", name: "ZZ Green Valley", location: "Dhanbad" },
  { id: "bbbbbbbb-0000-4000-8000-000000000002", name: "ZZ Lake View", location: "Bokaro" },
];

/** The same frame as src/app/application/page.tsx (no app shell: an applicant never sees the advisor workspace). */
function ApplicationFrame({ children }: { children: ReactNode }) {
  return (
    <div className="bg-page min-h-screen">
      <header className="bg-sidebar px-4 py-3 sm:px-8">
        <Brand />
      </header>
      <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}

export function onboardingScreen(screen: string, Frame: FrameFn): ReactNode | null {
  switch (screen) {
    case "application-waiting":
      return (
        <ApplicationFrame>
          <ApplicationPanel
            application={application("awaiting_approval")}
            userName="ZZ Joiner Priya"
          />
        </ApplicationFrame>
      );
    case "application-rejected":
      return (
        <ApplicationFrame>
          <ApplicationPanel application={application("rejected")} userName="ZZ Joiner Priya" />
        </ApplicationFrame>
      );
    case "application-profile":
      return (
        <ApplicationFrame>
          <ApplicationPanel
            application={application("profile_pending")}
            userName="ZZ Joiner Priya"
          />
        </ApplicationFrame>
      );
    case "application-profile-fee":
      return (
        <ApplicationFrame>
          <ApplicationPanel
            application={application("profile_pending", {
              joiningFee: 2500,
              documents: DOC_TYPES.map((t, i) => ({
                id: `d${i}`,
                documentTypeId: t.id,
                filename: `${t.label.split(" ")[0]!.toLowerCase()}.pdf`,
                uploadedAt: "2026-11-21T07:00:00Z",
              })),
            })}
            userName="ZZ Joiner Priya"
          />
        </ApplicationFrame>
      );
    case "team-pending":
    case "team-pending-readonly":
      return (
        <Frame active="associates">
          <PageHeader title="My Team" description="The upline–downline network by sponsor." />
          <PendingJoinRequests
            requests={pending}
            decidable={screen === "team-pending" ? pending.map((p) => p.id) : []}
          />
        </Frame>
      );
    case "associate-pending-sponsor":
      return (
        <Frame active="associates">
          <PageHeader title={pendingAssociate.fullName} description="Associate profile" />
          <AssociateDetail
            associate={pendingAssociate}
            ranks={[]}
            canEdit={false}
            canDeactivate={false}
            canManageLogin={false}
            linkableUsers={[]}
            canDecide
          />
        </Frame>
      );
    case "associate-onboarding-card":
      return (
        <Frame active="associates">
          <PageHeader title="ZZ Joiner Priya" description="Associate profile" />
          <OnboardingCard details={details} />
        </Frame>
      );
    case "team-pending-staff":
      return (
        <Frame active="associates">
          <PageHeader title="Team Tree" description="The upline–downline network by sponsor." />
          <PendingJoinRequests
            requests={pending}
            decidable={pending.map((p) => p.id)}
            booking={{ projects: bookingProjects }}
          />
        </Frame>
      );
    case "associate-pending-staff":
      return (
        <Frame active="associates">
          <PageHeader title={pendingAssociate.fullName} description="Associate profile" />
          <AssociateDetailWithBooking
            associate={pendingAssociate}
            ranks={[]}
            canEdit
            canDeactivate
            canManageLogin={false}
            linkableUsers={[]}
            canDecide
            booking={{ projects: bookingProjects }}
          />
        </Frame>
      );
    default:
      return null;
  }
}
