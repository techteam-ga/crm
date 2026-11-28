import "server-only";
import { createSupabaseAdminClient } from "@/server/db/admin-client";

/** The ONLY bucket used for receipt PDFs. It is private (public = false) — see migration …receipts. */
export const RECEIPT_BUCKET = "receipts";

/**
 * Storage port for receipt PDFs. The production adapter uses the SERVICE-ROLE client, server-side only, after the application has
 * authorised the caller (RLS on receipts). Browsers never talk to Storage and never receive a key or a permanent URL.
 * Objects are written under a key derived from the receipt itself; because the PDF is rendered deterministically from the immutable
 * snapshot, re-uploading the same key (retry / self-heal) is safe.
 */
export interface ReceiptStorage {
  upload(path: string, bytes: Uint8Array): Promise<void>;
  /** A short-lived signed URL, or null when the object does not exist. */
  signedUrl(path: string, expiresInSeconds: number): Promise<string | null>;
}

export function createSupabaseReceiptStorage(): ReceiptStorage {
  const bucket = () => createSupabaseAdminClient().storage.from(RECEIPT_BUCKET);
  return {
    async upload(path, bytes) {
      const { error } = await bucket().upload(path, bytes, {
        contentType: "application/pdf",
        upsert: true,
      });
      if (error) throw new Error(`storage upload failed: ${error.message}`);
    },
    async signedUrl(path, expiresInSeconds) {
      const { data, error } = await bucket().createSignedUrl(path, expiresInSeconds);
      if (error || !data?.signedUrl) return null;
      return data.signedUrl;
    },
  };
}
