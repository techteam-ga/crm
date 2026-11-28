/** Associate self-registration / onboarding (Sponsor link → approval → Complete Profile → activation). Shared client + server types. */
import { can, scopeOf, type Access } from "./permissions";

export const ONBOARDING_STATUSES = [
  "awaiting_approval",
  "profile_pending",
  "active",
  "rejected",
] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

export const ONBOARDING_LABEL: Record<OnboardingStatus, string> = {
  awaiting_approval: "Waiting for approval",
  profile_pending: "Approved – profile to complete",
  active: "Active",
  rejected: "Not approved",
};

/** Page the applicant lands on after signing in until the associate is active. */
export const APPLICATION_PATH = "/application";

export type OnboardingDocType = { id: string; label: string; required: boolean };

export type ApplicationView = {
  id: string;
  fullName: string;
  mobile: string | null;
  email: string | null;
  associateCode: string | null;
  status: OnboardingStatus;
  rejectReason: string | null;
  submittedAt: string;
  decidedAt: string | null;
  completedAt: string | null;
  sponsorName: string | null;
  dateOfBirth: string | null;
  city: string | null;
  state: string | null;
  documents: { id: string; documentTypeId: string; filename: string; uploadedAt: string }[];
  documentTypes: OnboardingDocType[];
  /** PLACEHOLDER setting associates.joining_fee_amount; 0 = no fee is collected. */
  joiningFee: number;
  feeModes: string[];
};

export type PendingJoinRequest = {
  id: string;
  fullName: string;
  mobile: string | null;
  email: string | null;
  submittedAt: string;
  selfRegistered: boolean;
  sponsor: { id: string; fullName: string; associateCode: string } | null;
};

export type OnboardingDetails = {
  status: OnboardingStatus;
  completedAt: string | null;
  pan: string | null;
  aadhaarLast4: string | null;
  profession: string | null;
  dateOfBirth: string | null;
  address: string | null;
  bank: { holder: string; account: string | null; ifsc: string | null; name: string | null } | null;
  nominee: { name: string; relationship: string | null; phone: string | null } | null;
  joiningFee: {
    amount: number;
    mode: string;
    reference: string;
    paidOn: string;
    status: string;
  } | null;
  documents: { id: string; filename: string; uploadedAt: string; type: string }[];
};

/** Timeline steps shown to the applicant. */
export function applicationSteps(status: OnboardingStatus) {
  const order: OnboardingStatus[] = ["awaiting_approval", "profile_pending", "active"];
  const at = status === "rejected" ? 1 : order.indexOf(status) + 1;
  return [
    { key: "submitted", label: "Application submitted", state: "done" as const },
    {
      key: "review",
      label: status === "rejected" ? "Not approved" : "Approval by your sponsor / upline",
      state:
        status === "rejected"
          ? ("failed" as const)
          : at > 1
            ? ("done" as const)
            : ("current" as const),
    },
    {
      key: "profile",
      label: "Complete profile (KYC, bank, nominee)",
      state: at > 2 ? ("done" as const) : at === 2 ? ("current" as const) : ("todo" as const),
    },
    {
      key: "active",
      label: "Account active",
      state: at > 2 ? ("done" as const) : ("todo" as const),
    },
  ];
}

/** A project offered in the "Assign a booking" pop-up after approval. */
export type BookingProjectOption = { id: string; name: string; location: string | null };

/**
 * May the caller get the "Assign a booking" pop-up after approving a join request? Same rule as the booking section of Add Associate:
 * full booking + customer access (the database lets only such staff choose the selling associate; an advisor always books as himself).
 */
export const canAssignBookingAfterApproval = (a: Access) =>
  can(a, "bookings", "add") &&
  scopeOf(a, "bookings") === "all" &&
  can(a, "customers", "view") &&
  can(a, "customers", "add") &&
  scopeOf(a, "customers") === "all";
