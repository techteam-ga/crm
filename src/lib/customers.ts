/**
 * Customer / KYC shared definitions (FR-CRM-001..005).
 * KYC file limits below are TECHNICAL SAFEGUARDS chosen by engineering — the SRS defines no size, type or extension policy.
 * They are not client business requirements and may be changed (see docs/WEEK_2_CUSTOMERS_KYC.md).
 */
export const KYC_MAX_BYTES = 5 * 1024 * 1024; // 5 MiB — mirrored by the private bucket's file_size_limit
export const KYC_ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export type KycMime = (typeof KYC_ALLOWED_TYPES)[number];
export const KYC_ALLOWED_LABEL = "PDF, JPEG or PNG, up to 5 MB";
export const KYC_ACCEPT_ATTR = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";
/** Seconds a document link stays valid (SEC-05: time-limited signed links). */
export const SIGNED_URL_TTL_SECONDS = 60;

/** Customers are shown to staff panels only; the customer's own portal (CPT) arrives in Week 5. */
export const CUSTOMER_PANELS = ["admin", "advisor"] as const;

export type CustomerListItem = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  sourceId: string | null;
  sourceLabel: string;
  documentCount: number;
  lastUploadedAt: string | null;
};
export type NomineeView = {
  id: string;
  name: string;
  relationship: string | null;
  phone: string | null;
};
export type DocumentView = {
  id: string;
  documentTypeId: string;
  documentTypeLabel: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
};
export type CustomerDetailView = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  gst: string | null;
  aadhaar: string | null;
  pan: string | null;
  associateId: string | null;
  /** Null for a customer added from the Add Associate booking section (no Customer Source). */
  sourceId: string | null;
  sourceLabel: string;
  hasLogin: boolean;
  createdAt: string;
  updatedAt: string;
  nominees: NomineeView[];
  documents: DocumentView[];
  documentCount: number;
  lastUploadedAt: string | null;
};
export type FormOption = { id: string; label: string };

export const fmtBytes = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / 1024 / 1024).toFixed(1)} MB`;
