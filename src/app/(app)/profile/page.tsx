import type { Metadata } from "next";
import Link from "next/link";
import { KeyRound, ShieldCheck, Timer, UserRound } from "lucide-react";
import { Badge, buttonVariants, Card, PageHeader } from "@/components/ui";
import { requirePageSession } from "@/server/auth/page-guard";

export const metadata: Metadata = { title: "My Profile" };

/** My Profile: the signed-in user's own account details (read-only; password change lives on its own page). */
export default async function ProfilePage() {
  const s = await requirePageSession();
  const rows: { label: string; value: string }[] = [
    { label: "Full name", value: s.fullName },
    { label: "User ID", value: s.userId },
    { label: "Role", value: s.role.name },
    { label: "Workspace", value: s.role.panel.charAt(0).toUpperCase() + s.role.panel.slice(1) },
    { label: "Session timeout", value: `${s.timeoutMinutes} minutes of inactivity` },
  ];
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="My Profile" description="Your account details and security." />
      <Card className="mb-5">
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
          <span className="bg-primary flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-[24px] font-semibold text-white">
            {s.fullName.trim().charAt(0).toUpperCase() || "?"}
          </span>
          <div className="min-w-0">
            <div className="text-section-title truncate">{s.fullName}</div>
            <div className="text-muted mt-1 flex flex-wrap items-center justify-center gap-2 text-[13px] sm:justify-start">
              <Badge tone="neutral">{s.role.name}</Badge>
              <span>@{s.userId}</span>
            </div>
          </div>
        </div>
      </Card>
      <Card>
        <h2 className="text-section-title mb-4 flex items-center gap-2">
          <UserRound className="h-5 w-5" aria-hidden /> Account details
        </h2>
        <dl className="divide-line divide-y">
          {rows.map((r) => (
            <div key={r.label} className="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
              <dt className="text-muted text-[13px] font-medium">{r.label}</dt>
              <dd className="text-[14px] [overflow-wrap:anywhere] sm:col-span-2">{r.value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card className="mt-5">
        <h2 className="text-section-title mb-4 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" aria-hidden /> Security
        </h2>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-muted flex items-start gap-2 text-[13px]">
            <Timer className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> Forgot your password? Ask a Super Admin to reset it.
          </p>
          <Link href="/change-password" className={buttonVariants({ variant: "outline" })}>
            <KeyRound className="h-4 w-4" aria-hidden /> Change password
          </Link>
        </div>
      </Card>
    </div>
  );
}
