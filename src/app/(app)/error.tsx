"use client";

import { Button, Card, ErrorState } from "@/components/ui";

/** Error boundary for authenticated pages. Shows no technical detail (the digest is for server-log correlation only). */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-2xl">
      <Card className="p-0">
        <ErrorState
          title="This page could not be loaded"
          description={`Please try again. If it keeps happening, contact your administrator.${error.digest ? ` (Reference: ${error.digest})` : ""}`}
          action={<Button onClick={reset}>Try again</Button>}
        />
      </Card>
    </div>
  );
}
