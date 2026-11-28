import { Building2, Contact, FileCheck2, Grid3x3, MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  StatCard,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";
import { formatDate, formatInt } from "@/lib/format";
import { PLOT_STATUSES, PLOT_STATUS_LABEL } from "@/lib/plots";
import type { CrmSummary, InventorySummary } from "@/lib/dashboard";
import { DOT_CLASS } from "../plots/status";

export type DashboardLink = { key: string; label: string; href: string };

/**
 * Dashboard (visual direction from the mock-ups; DATA is real only). Sales, payment and revenue widgets arrive with
 * their modules — nothing here is estimated or invented. A section appears only if the role may see that module.
 */
export function DashboardView({
  name,
  roleLine,
  inventory,
  crm,
  links,
}: {
  name: string;
  roleLine: string;
  inventory: InventorySummary | null;
  crm: CrmSummary | null;
  links: DashboardLink[];
}) {
  const hasData = inventory || crm;
  return (
    <div className="space-y-4">
      <section className="rounded-card border-line bg-card shadow-card relative overflow-hidden border">
        <Image
          src="/images/banner-estate.svg"
          alt=""
          width={900}
          height={260}
          priority
          className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-3/5 [mask-image:linear-gradient(to_right,transparent,black_45%)] object-cover object-right sm:block"
        />
        <div className="animate-rise relative flex flex-col gap-4 px-5 py-5 sm:py-6 md:px-7">
          <div>
            <p className="text-muted text-[14px]">Welcome back,</p>
            <h1 className="text-page-heading text-[26px] [overflow-wrap:anywhere]">{name}</h1>
            <p className="text-muted mt-1 text-[14px]">{roleLine}</p>
          </div>
          {inventory && (
            <div>
              <Link
                href="/projects"
                className="bg-accent text-sidebar inline-flex h-9 items-center gap-2 rounded-lg px-4 text-[14px] font-semibold shadow-sm hover:brightness-95"
              >
                <Building2 className="h-4 w-4" aria-hidden /> View Projects
              </Link>
            </div>
          )}
        </div>
      </section>

      {(inventory || crm) && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {inventory && (
            <>
              <StatCard
                label="Total Projects"
                value={formatInt(inventory.projectCount)}
                icon={<Building2 className="h-5 w-5" />}
              />
              <StatCard
                label="Total Plots"
                value={formatInt(inventory.totalPlots)}
                caption={`${formatInt(inventory.totals.available)} available`}
                icon={<Grid3x3 className="h-5 w-5" />}
                tone="gold"
              />
            </>
          )}
          {crm && (
            <>
              <StatCard
                label="Total Customers"
                value={formatInt(crm.customerCount)}
                icon={<Contact className="h-5 w-5" />}
                tone="info"
              />
              <StatCard
                label="Customers with KYC"
                value={formatInt(crm.withDocuments)}
                caption={`${formatInt(Math.max(crm.customerCount - crm.withDocuments, 0))} without documents`}
                icon={<FileCheck2 className="h-5 w-5" />}
              />
            </>
          )}
        </div>
      )}

      {inventory && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="min-w-0">
            <CardHeader title="Plot status" description="All projects you can see" />
            <PlotDonut totals={inventory.totals} total={inventory.totalPlots} />
          </Card>
          <Card className="min-w-0 lg:col-span-2">
            <CardHeader
              title="Plots by project"
              description="Bars show each project's plots split by status"
              action={
                <Link
                  href="/plots/status-board"
                  className="text-primary text-[13px] font-semibold hover:underline"
                >
                  Status board
                </Link>
              }
            />
            <ProjectBars projects={inventory.projects} />
          </Card>
        </div>
      )}

      {crm && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="min-w-0">
            <CardHeader title="Customer sources" description="Where customers came from" />
            <SourceBars rows={crm.bySource} total={crm.customerCount} />
          </Card>
          <Card className="min-w-0 p-0 lg:col-span-2">
            <div className="px-4 pt-4 sm:px-5">
              <CardHeader
                title="Recent customers"
                action={
                  <Link
                    href="/customers"
                    className="text-primary text-[13px] font-semibold hover:underline"
                  >
                    View all
                  </Link>
                }
              />
            </div>
            {crm.recent.length === 0 ? (
              <EmptyState title="No customers yet" description="New customers appear here." />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <caption className="sr-only">Recently added customers</caption>
                  <THead>
                    <tr>
                      <Th>Customer</Th>
                      <Th>Source</Th>
                      <Th className="text-right">Added</Th>
                    </tr>
                  </THead>
                  <TBody>
                    {crm.recent.map((c) => (
                      <Tr key={c.id}>
                        <Td>
                          <Link
                            href={`/customers/${c.id}`}
                            className="text-primary font-medium hover:underline"
                          >
                            {c.name}
                          </Link>
                        </Td>
                        <Td>
                          <Badge>{c.sourceLabel}</Badge>
                        </Td>
                        <Td className="text-muted text-right whitespace-nowrap">
                          {formatDate(c.createdAt)}
                        </Td>
                      </Tr>
                    ))}
                  </TBody>
                </Table>
              </div>
            )}
          </Card>
        </div>
      )}

      {!hasData && links.length === 0 && (
        <Card className="p-0">
          <EmptyState
            title="Your workspace is ready"
            description="Dashboard widgets for your role arrive in a later release."
          />
        </Card>
      )}

      {links.length > 0 && (
        <Card>
          <CardHeader
            title={hasData ? "Go to" : "Getting started"}
            description={
              hasData
                ? undefined
                : "Your dashboard widgets arrive in a later release. Only the features available to your role are shown."
            }
          />
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {links.map((l) => (
              <li key={l.key}>
                <Link
                  href={l.href}
                  className="border-line text-primary hover:bg-primary-soft flex items-center gap-2 rounded-lg border px-3 py-2.5 text-[14px] font-medium transition-colors"
                >
                  <MapPin className="h-4 w-4 opacity-60" aria-hidden /> {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/** CSS conic-gradient donut; the legend carries the exact numbers (the ring is decorative). */
function PlotDonut({ totals, total }: { totals: InventorySummary["totals"]; total: number }) {
  if (total === 0)
    return (
      <EmptyState title="No plots yet" description="Plots you add to a project appear here." />
    );
  const present = PLOT_STATUSES.filter((s) => totals[s] > 0);
  const stops = present.map((s, i) => {
    const before = present.slice(0, i).reduce((n, x) => n + totals[x], 0);
    return `var(--color-plot-${s}) ${(before / total) * 100}% ${((before + totals[s]) / total) * 100}%`;
  });
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row lg:flex-col xl:flex-row">
      <div
        aria-hidden
        className="relative h-36 w-36 shrink-0 rounded-full"
        style={{ background: `conic-gradient(${stops.join(", ")})` }}
      >
        <div className="bg-card absolute inset-[22px] flex flex-col items-center justify-center rounded-full">
          <span className="text-[22px] leading-none font-bold tabular-nums">
            {formatInt(total)}
          </span>
          <span className="text-muted mt-1 text-[11px]">Total plots</span>
        </div>
      </div>
      <ul className="w-full space-y-1.5 text-[13px]" aria-label="Plots by status">
        {PLOT_STATUSES.map((s) => (
          <li key={s} className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${DOT_CLASS[s]}`} aria-hidden />
            <span className="text-ink">{PLOT_STATUS_LABEL[s]}</span>
            <span className="text-muted ml-auto tabular-nums">
              {formatInt(totals[s])}
              <span className="ml-1.5 inline-block w-12 text-right">
                ({total ? ((totals[s] / total) * 100).toFixed(1) : "0.0"}%)
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ProjectBars({ projects }: { projects: InventorySummary["projects"] }) {
  const rows = [...projects].sort((a, b) => b.totalPlots - a.totalPlots).slice(0, 6);
  if (rows.length === 0)
    return <EmptyState title="No projects yet" description="Projects you add appear here." />;
  return (
    <ul className="space-y-3">
      {rows.map((p) => (
        <li key={p.id}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <Link
              href={`/projects/${p.id}`}
              className="text-ink min-w-0 truncate font-medium hover:underline"
            >
              {p.name}
            </Link>
            <span className="text-muted shrink-0 tabular-nums">
              {formatInt(p.totalPlots)} plots
            </span>
          </div>
          <div
            role="img"
            aria-label={`${p.name}: ${
              PLOT_STATUSES.filter((s) => p.counts[s] > 0)
                .map((s) => `${p.counts[s]} ${PLOT_STATUS_LABEL[s]}`)
                .join(", ") || "no plots"
            }`}
            className="bg-table-head flex h-2.5 overflow-hidden rounded-full"
          >
            {PLOT_STATUSES.map((s) =>
              p.counts[s] > 0 ? (
                <span
                  key={s}
                  className={DOT_CLASS[s]}
                  style={{ width: `${(p.counts[s] / p.totalPlots) * 100}%` }}
                />
              ) : null,
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function SourceBars({ rows, total }: { rows: CrmSummary["bySource"]; total: number }) {
  if (total === 0)
    return (
      <EmptyState title="No customers yet" description="Sources appear once customers exist." />
    );
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="mb-1 flex items-baseline justify-between text-[13px]">
            <span className="text-ink">{r.label}</span>
            <span className="text-muted tabular-nums">
              {formatInt(r.count)} · {((r.count / total) * 100).toFixed(0)}%
            </span>
          </div>
          <div className="bg-table-head h-2 overflow-hidden rounded-full" aria-hidden>
            <div
              className="bg-primary h-full rounded-full"
              style={{ width: `${(r.count / total) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
