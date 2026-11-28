import { Info } from "lucide-react";

/**
 * "Showing the first N … — refine your search" for option lists the server cuts at a limit. `list` is the array the service returned; the
 * note renders only when the service flagged it as truncated (see Truncatable in src/server/services/fetch-all.ts). Server-rendered.
 */
export function TruncationNote({
  list,
  limit,
  noun,
  hint = "Use a direct link from the list page to reach an older one.",
}: {
  list: unknown;
  limit: number;
  noun: string;
  hint?: string;
}) {
  if ((list as { truncated?: boolean } | null)?.truncated !== true) return null;
  return (
    <p
      role="status"
      data-testid="truncation-note"
      className="text-muted mb-3 flex items-start gap-2 text-[13px]"
    >
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>
        Showing the first {limit} {noun} only — refine your search. {hint}
      </span>
    </p>
  );
}
