import type { Metadata } from "next";
import {
  MasterItemsView,
  MasterTabs,
  RanksTable,
} from "@/components/features/masters/masters-view";
import { PageHeader } from "@/components/ui";
import { can } from "@/lib/permissions";
import { requirePageSession } from "@/server/auth/page-guard";
import { listMasterItems, listMasterTypes, listRanks } from "@/server/services/masters";

export const metadata: Metadata = { title: "Masters" };

export default async function MastersPage({ searchParams }: PageProps<"/masters">) {
  const session = await requirePageSession({ module: "masters" });
  const sp = await searchParams;
  const requested = typeof sp.type === "string" ? sp.type : "ranks";
  const types = await listMasterTypes(session.db);
  const ranks = await listRanks(session.db);
  const tabs = [
    { key: "ranks", label: "Ranks & Codes", count: ranks.length },
    ...types.map((t) => ({ key: t.key, label: t.label, count: t.totalCount })),
  ];
  const active = tabs.some((t) => t.key === requested) ? requested : "ranks"; // unknown value falls back; never trusted
  const activeType = types.find((t) => t.key === active);
  const items = activeType ? await listMasterItems(session.db, activeType.key) : [];

  return (
    <div>
      <PageHeader
        title="Masters"
        description="Configuration lists used across the CRM (FR-SET-008)."
      />
      <MasterTabs tabs={tabs} active={active} />
      {activeType ? (
        <MasterItemsView
          key={activeType.key}
          type={activeType.key}
          typeLabel={activeType.label}
          items={items}
          canAdd={can(session.access, "masters", "add")}
          canEdit={can(session.access, "masters", "edit")}
        />
      ) : (
        <RanksTable ranks={ranks} />
      )}
    </div>
  );
}
