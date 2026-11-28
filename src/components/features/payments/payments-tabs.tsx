import { LinkTabs } from "@/components/ui";

/** Payments sub-tabs: the recorded-payments list and Payment Collect (billed / collected / remaining per booking). */
export function PaymentsTabs({
  active,
  hrefs = { payments: "/payments", collect: "/payments/collect" },
}: {
  active: "payments" | "collect";
  /** Overridable for the dev-preview fixtures. */
  hrefs?: { payments: string; collect: string };
}) {
  return (
    <LinkTabs
      label="Payments sections"
      tabs={[
        { href: hrefs.payments, label: "Payments", active: active === "payments" },
        { href: hrefs.collect, label: "Payment Collect", active: active === "collect" },
      ]}
    />
  );
}
