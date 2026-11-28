import { Card, LoadingState, Skeleton } from "@/components/ui";

/** Shown while an authenticated page's server data loads. */
export default function Loading() {
  return (
    <div aria-busy="true">
      <Skeleton className="mb-2 h-7 w-48" />
      <Skeleton className="mb-6 h-4 w-80 max-w-full" />
      <Card className="p-0">
        <LoadingState rows={5} label="Loading page…" />
      </Card>
    </div>
  );
}
