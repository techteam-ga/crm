import "server-only";
import { createSupabaseAdminClient } from "@/server/db/admin-client";

/** The ONLY bucket used for KYC documents. It is private (public = false) — see migration …customers_kyc. */
export const KYC_BUCKET = "kyc-documents";

/**
 * Storage port. The production adapter uses the SERVICE-ROLE client, server-side only, after the application has authorised the
 * caller (RLS on customer_documents). Browsers never talk to Storage and never receive a key or a permanent URL.
 */
export interface KycStorage {
  upload(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  remove(paths: string[]): Promise<void>;
  /** A short-lived signed URL, or null when the object does not exist. */
  signedUrl(path: string, expiresInSeconds: number): Promise<string | null>;
}

export function createSupabaseKycStorage(): KycStorage {
  const bucket = () => createSupabaseAdminClient().storage.from(KYC_BUCKET);
  return {
    async upload(path, bytes, contentType) {
      const { error } = await bucket().upload(path, bytes, { contentType, upsert: false });
      if (error) throw new Error(`storage upload failed: ${error.message}`);
    },
    async remove(paths) {
      const { error } = await bucket().remove(paths);
      if (error) throw new Error(`storage remove failed: ${error.message}`);
    },
    async signedUrl(path, expiresInSeconds) {
      const { data, error } = await bucket().createSignedUrl(path, expiresInSeconds);
      if (error || !data?.signedUrl) return null;
      return data.signedUrl;
    },
  };
}
