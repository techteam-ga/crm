import type { Metadata } from "next";
import { ChangePasswordForm } from "@/components/features/auth/change-password-form";
import { AuthCard } from "@/components/layout";
import { requirePageSession } from "@/server/auth/page-guard";
import { getSecuritySettings } from "@/server/auth/supabase-adapters";

export const metadata: Metadata = { title: "Change password" };
export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const session = await requirePageSession({ allowPasswordChange: true });
  const { passwordMinLength } = await getSecuritySettings();
  return (
    <AuthCard title="Change password" subtitle={`Signed in as ${session.userId}`}>
      <ChangePasswordForm forced={session.mustChangePassword} minLength={passwordMinLength} />
    </AuthCard>
  );
}
