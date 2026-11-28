import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ApplicationPanel } from "@/components/features/onboarding/application-panel";
import { Brand, IdleGuard } from "@/components/layout";
import { LANDING_PATH } from "@/lib/constants";
import { requirePageSession } from "@/server/auth/page-guard";
import { getMyApplication } from "@/server/services/associate-onboarding";

export const metadata: Metadata = { title: "My application" };
export const dynamic = "force-dynamic";

/**
 * Application page for a self-registered associate (owner decision 2026-11-21): status timeline while approval is pending, the Complete Profile
 * form after approval, then activation → the normal advisor workspace. Any other login (or an activated associate) goes to the dashboard.
 */
export default async function ApplicationPage() {
  const session = await requirePageSession();
  const application = await getMyApplication(session.authUserId);
  if (!application || application.status === "active") redirect(LANDING_PATH);
  return (
    <div className="bg-page min-h-screen">
      <IdleGuard timeoutMinutes={session.timeoutMinutes} />
      <header className="bg-sidebar px-4 py-3 sm:px-8">
        <Brand />
      </header>
      <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
        <ApplicationPanel application={application} userName={session.fullName} />
      </main>
    </div>
  );
}
