import { Card, CardHeader, DetailItem } from "@/components/ui";
import { ONBOARDING_LABEL, type OnboardingDetails } from "@/lib/onboarding";

const fmt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      })
    : "—";

/** Self-registration profile (KYC, bank, nominee, documents, joining fee). Visible to the person and to staff with associates scope all (RLS). */
export function OnboardingCard({ details: d }: { details: OnboardingDetails }) {
  return (
    <Card data-testid="onboarding-card">
      <CardHeader
        title="Registration profile"
        description={`${ONBOARDING_LABEL[d.status]}${d.completedAt ? ` · completed ${fmt(d.completedAt)}` : ""}`}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <DetailItem label="Address">{d.address || "—"}</DetailItem>
        <DetailItem label="Date of birth">{fmt(d.dateOfBirth)}</DetailItem>
        <DetailItem label="PAN">{d.pan ?? "—"}</DetailItem>
        <DetailItem label="Aadhaar">
          {d.aadhaarLast4 ? `XXXX XXXX ${d.aadhaarLast4}` : "—"}
        </DetailItem>
        <DetailItem label="Profession">{d.profession ?? "—"}</DetailItem>
        <DetailItem label="Bank">
          {d.bank
            ? [d.bank.holder, d.bank.account, d.bank.ifsc, d.bank.name].filter(Boolean).join(" · ")
            : "—"}
        </DetailItem>
        <DetailItem label="Nominee">
          {d.nominee
            ? [d.nominee.name, d.nominee.relationship, d.nominee.phone].filter(Boolean).join(" · ")
            : "—"}
        </DetailItem>
        <DetailItem label="Joining fee">
          {d.joiningFee
            ? `₹${d.joiningFee.amount.toLocaleString("en-IN")} · ${d.joiningFee.mode} · ${d.joiningFee.reference} · ${fmt(d.joiningFee.paidOn)} (${d.joiningFee.status})`
            : "Not collected"}
        </DetailItem>
        <DetailItem label="Documents">
          {d.documents.length
            ? d.documents.map((x) => `${x.type}: ${x.filename}`).join(", ")
            : "None uploaded"}
        </DetailItem>
      </div>
    </Card>
  );
}
