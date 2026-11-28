import { FileSpreadsheet, FileText } from "lucide-react";
import { buttonVariants } from "@/components/ui";

/**
 * Excel / PDF download links for a list. They point at the list's own `.../export` API route with the CURRENT filters (no page), so the file
 * holds exactly the filtered rows. The route re-checks the list's permission, builds the file through the caller's RLS-scoped client and audits it.
 * Plain anchors (not client-side navigation): the response is a file.
 */
export function ExportButtons({
  endpoint,
  params,
  className,
}: {
  /** The list's API path without the /api/v1 prefix and without "/export", e.g. "/payments". */
  endpoint: string;
  params: Record<string, string | undefined>;
  className?: string;
}) {
  const href = (format: "xlsx" | "pdf") => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
    p.set("format", format);
    return `/api/v1${endpoint}/export?${p.toString()}`;
  };
  return (
    <div className={className ?? "flex gap-2"} role="group" aria-label="Export">
      <a
        href={href("xlsx")}
        download
        data-testid="export-xlsx"
        className={buttonVariants({ variant: "outline" })}
      >
        <FileSpreadsheet className="h-4 w-4" aria-hidden /> Excel
      </a>
      <a
        href={href("pdf")}
        download
        data-testid="export-pdf"
        className={buttonVariants({ variant: "outline" })}
      >
        <FileText className="h-4 w-4" aria-hidden /> PDF
      </a>
    </div>
  );
}
