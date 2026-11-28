import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/features/auth/login-form";
import { AuthCard } from "@/components/layout";
import { LANDING_PATH } from "@/lib/constants";
import { peekSession } from "@/server/auth/page-guard";

export const metadata: Metadata = { title: "Login" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await peekSession().catch(() => null)) redirect(LANDING_PATH);
  const { reason } = await searchParams;
  return (
    <AuthCard title="Sign in">
      <LoginForm reason={typeof reason === "string" ? reason : undefined} />
      <p className="text-muted mt-5 text-center text-[13px]">
        New associate? Open the join link your sponsor shared with you.
      </p>
    </AuthCard>
  );
}
