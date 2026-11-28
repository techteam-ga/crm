import type { Metadata } from "next";
import { JoinForm } from "@/components/features/associates/join-form";
import { AuthCard } from "@/components/layout";

export const metadata: Metadata = { title: "Join the team" };
export const dynamic = "force-dynamic";

/** Public Join Form (FR-ASC-005, P24). No session needed. The Sponsor Code may arrive pre-filled from a shared link (?code=SP-XXXXXXXX). */
export default async function JoinPage({ searchParams }: PageProps<"/join">) {
  const { code } = await searchParams;
  return (
    <AuthCard
      eyebrow="Associate registration"
      title="Join the team"
      subtitle="Register with the Sponsor Code you received. You choose your own login now; your sponsor or a senior reviews the application, then you complete your profile."
    >
      <JoinForm initialCode={typeof code === "string" ? code.slice(0, 20) : ""} />
    </AuthCard>
  );
}
