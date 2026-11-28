"use client";

import { Download, FilePlus2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, Button } from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";

/**
 * Download a receipt PDF: asks the server for a SHORT-LIVED link (about a minute) and opens it. The browser never sees a storage key
 * or a permanent URL; opening is audited server-side. If the PDF has not been prepared yet the server prepares it from the
 * immutable snapshot (this can take a moment).
 */
export function ReceiptDownloadButton({
  receiptId,
  size = "md",
  basePath = "/receipts",
}: {
  receiptId: string;
  size?: "sm" | "md";
  /** API base of the signed-link route: "/receipts" (staff) or "/me/receipts" (customer portal, own receipts only). */
  basePath?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ url: string; expiresInSeconds: number; filename: string }>(
        `${basePath}/${receiptId}/pdf`,
      );
      const a = document.createElement("a");
      a.href = r.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.status === 403 || e.status === 404
            ? "You do not have access to this receipt."
            : e.message
          : "Could not reach the server. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <Button size={size} loading={busy} onClick={open}>
        <Download className="h-4 w-4" aria-hidden /> Download PDF
      </Button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

/** For a payment recorded before receipts existed: issues its (single, canonical) receipt on request. Safe to click twice. */
export function IssueReceiptButton({ paymentId }: { paymentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function issue() {
    setBusy(true);
    setError(null);
    try {
      await api(`/payments/${paymentId}/receipt`, { method: "POST", body: {} });
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not reach the server. Please try again.");
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <Button variant="outline" loading={busy} onClick={issue}>
        <FilePlus2 className="h-4 w-4" aria-hidden /> Issue receipt
      </Button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
