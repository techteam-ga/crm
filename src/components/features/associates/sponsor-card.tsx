"use client";

import { Copy, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert, Button, buttonVariants, Card, CardHeader } from "@/components/ui";
import { ShareLinkButton } from "../shared/share-link";

/** Sponsor Code & Join (P24): my Sponsor Code with Copy Code / Share Link. The public Join Form lives at /join. */
export function SponsorCard({
  sponsorCode,
  associateName,
  rankCode,
  canReview,
  hasProfile,
}: {
  sponsorCode: string | null;
  associateName: string | null;
  rankCode: string | null;
  canReview: boolean;
  hasProfile: boolean;
}) {
  const [note, setNote] = useState<string | null>(null);
  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNote(`${label} copied.`);
    } catch {
      setNote("Copy is not available in this browser.");
    }
  }
  const joinUrl = `${typeof window !== "undefined" ? window.location.origin : (process.env.NEXT_PUBLIC_APP_URL ?? "")}/join?code=${sponsorCode ?? ""}`;
  return (
    <Card>
      <CardHeader
        title="My Sponsor Code"
        description="Share it so new associates can register in your team."
      />
      {note && (
        <Alert tone="success" className="mb-3">
          {note}
        </Alert>
      )}
      {!hasProfile ? (
        <p className="text-muted text-[14px]" data-testid="no-profile">
          Your login is not linked to an associate profile.
        </p>
      ) : sponsorCode ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <span
            className="bg-page border-line rounded-lg border px-4 py-2 text-center font-mono text-[20px] font-semibold tracking-wide"
            data-testid="my-sponsor-code"
          >
            {sponsorCode}
          </span>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <Button variant="outline" onClick={() => copy(sponsorCode, "Sponsor Code")}>
              <Copy className="h-4 w-4" /> Copy Code
            </Button>
            <ShareLinkButton
              size="md"
              label="Share Link"
              testId="share-sponsor-link"
              target={{
                title: "Share your join link",
                url: joinUrl,
                subject: `Join SIGNATURE with Sponsor Code ${sponsorCode}`,
                message: `You are invited to join SIGNATURE in ${associateName ? `${associateName}'s` : "my"} team. Sponsor Code: ${sponsorCode}. Register here:`,
              }}
            />
          </div>
          {associateName && (
            <span className="text-muted text-[13px]">
              {associateName}
              {rankCode ? ` · ${rankCode}` : ""}
            </span>
          )}
        </div>
      ) : (
        <p className="text-muted text-[14px]" data-testid="no-sponsor-code">
          Your rank{rankCode ? ` (${rankCode})` : ""} does not hold a Sponsor Code yet.
        </p>
      )}
      <div className="border-line mt-4 flex flex-wrap gap-2 border-t pt-4">
        <Link href="/join" target="_blank" className={buttonVariants({ variant: "outline" })}>
          <ExternalLink className="h-4 w-4" aria-hidden /> Open the Join Form
        </Link>
        {canReview && (
          <Link
            href="/associates?approval=pending"
            className={buttonVariants({ variant: "outline" })}
          >
            All pending requests
          </Link>
        )}
      </div>
    </Card>
  );
}
