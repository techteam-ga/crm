import { notFound } from "next/navigation";

// Visual-QA page: development only (the proxy also only exposes it outside production).
export default function DesignSystemLayout({ children }: LayoutProps<"/design-system">) {
  if (process.env.NODE_ENV === "production") notFound();
  return children;
}
