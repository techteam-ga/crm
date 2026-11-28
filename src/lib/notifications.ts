/** In-app notifications (Finance Phase 3 / G11; BRD P35, FR-NOT-001..005). Each user sees only their own rows (RLS). Recipient rules are PLACEHOLDERS (docs). */
export const NOTIFICATION_PANELS = ["admin", "advisor", "customer", "investor"] as const;

export type NotificationView = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  /** An in-app path (never a URL); clicking the item opens it. */
  link: string | null;
  entityType: string | null;
  readAt: string | null;
  archivedAt: string | null;
  createdAt: string;
};

export const NOTIFICATION_KIND_LABEL: Record<string, string> = {
  payment_received: "Payment",
  emi_missed: "EMI",
  red_emi_approval: "Red EMI",
  plot_decision: "Plot decision",
  plot_released: "Plot released",
  online_payment_failed: "Online payment",
  payout_status: "Payout",
};

/** Same-origin in-app path only (defence in depth: the database also checks this). */
export const isSafeLink = (l: string | null): l is string => !!l && /^\/[A-Za-z0-9/_\-?=&.]*$/.test(l) && !l.startsWith("//");
