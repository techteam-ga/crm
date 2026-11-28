import { LinkTabs } from "@/components/ui";

/** Properties › Plot List | Plot Layout View | Plot Status Board (SRS Fig. 3). */
export function PlotsTabs({
  active,
  projectId,
}: {
  active: "list" | "layout" | "board";
  projectId?: string;
}) {
  const q = projectId ? `?project=${projectId}` : "";
  return (
    <LinkTabs
      label="Plots sections"
      tabs={[
        { href: `/plots${q}`, label: "Plot List", active: active === "list" },
        { href: `/plots/layout${q}`, label: "Plot Layout", active: active === "layout" },
        { href: "/plots/status-board", label: "Status Board", active: active === "board" },
      ]}
    />
  );
}
