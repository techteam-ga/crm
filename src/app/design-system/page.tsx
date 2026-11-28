import { Building2, Grid3x3, LayoutDashboard, Settings, Users } from "lucide-react";
import type { Metadata } from "next";
import { AppShell, type ShellNavItem } from "@/components/layout";
import {
  ActionMenu,
  ActionMenuItem,
  Badge,
  Breadcrumb,
  Button,
  Card,
  CardHeader,
  FilterBar,
  SearchInput,
  SectionHeader,
  StatCard,
  StatusBadge,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Table,
  TableContainer,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@/components/ui";

export const metadata: Metadata = { title: "Design system" };

// Demo items only — NOT the real navigation (that is Milestone 4, permission-driven).
const demoNav: ShellNavItem[] = [
  { key: "dashboard", label: "Dashboard", icon: <LayoutDashboard className="h-5 w-5" /> },
  { key: "projects", label: "Projects", icon: <Building2 className="h-5 w-5" /> },
  { key: "team", label: "Sales Team", icon: <Users className="h-5 w-5" /> },
  { key: "settings", label: "Settings", icon: <Settings className="h-5 w-5" /> },
];

const colours = [
  ["Sidebar", "bg-sidebar", "#12372A"],
  ["Primary", "bg-primary", "#1F6F54"],
  ["Accent (Gold)", "bg-accent", "#D4AF37"],
  ["Page Background", "bg-page border border-line", "#F7F8F4"],
  ["Card Background", "bg-card border border-line", "#FFFFFF"],
  ["Main Text", "bg-ink", "#1F2937"],
  ["Secondary Text", "bg-muted", "#6B7280"],
  ["Success", "bg-success", "#16A34A"],
  ["Pending", "bg-pending", "#F59E0B"],
  ["Alert", "bg-alert", "#DC2626"],
  ["Info", "bg-info", "#2563EB"],
];

export default function DesignSystemPage() {
  return (
    <AppShell navItems={demoNav} activeKey="dashboard">
      <div className="space-y-6">
        <div>
          <h1 className="text-page-heading">Emerald Luxury — design system</h1>
          <p className="text-muted mt-1">
            SRS v1.2 §17 foundation preview. Visual components only; no CRM functionality.
          </p>
        </div>

        <Card>
          <CardHeader title="Theme colours (Table 23)" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {colours.map(([name, cls, hex]) => (
              <div key={name} className="flex items-center gap-3">
                <div className={`h-10 w-10 shrink-0 rounded-lg ${cls}`} />
                <div>
                  <div className="text-label">{name}</div>
                  <div className="text-muted text-[12px]">{hex}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Typography (Table 24)" />
          <div className="space-y-2">
            <div className="text-page-heading">Page heading 24/600</div>
            <div className="text-section-title">Section title 18/600</div>
            <div className="text-card-title">Card title 16/600</div>
            <div>Normal text 14/400</div>
            <div className="text-label">Label 13/500</div>
            <div className="text-kpi">28,000 KPI</div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Page furniture" description="Breadcrumb, section header, stat cards" />
          <Breadcrumb items={[{ label: "Projects", href: "#" }, { label: "Eco Vista" }]} />
          <SectionHeader title="Section header" description="18/600 with helper text" />
          <div className="grid gap-3 sm:grid-cols-2">
            <StatCard label="Total Projects" value="12" icon={<Building2 className="h-5 w-5" />} />
            <StatCard
              label="Total Plots"
              value="779"
              caption="Sample value"
              icon={<Grid3x3 className="h-5 w-5" />}
              tone="gold"
            />
          </div>
        </Card>

        <Card>
          <CardHeader title="Filter bar, status badges, action menu" />
          <FilterBar className="mb-3">
            <div className="min-w-[200px] flex-1">
              <SearchInput aria-label="Search sample" placeholder="Search…" />
            </div>
            <Button>Primary action</Button>
          </FilterBar>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="paid">Active</StatusBadge>
            <StatusBadge tone="partial">Password change due</StatusBadge>
            <StatusBadge tone="overdue">Locked</StatusBadge>
            <Badge tone="gold">Protected</Badge>
            <ActionMenu label="Sample actions">
              <ActionMenuItem>Edit</ActionMenuItem>
              <ActionMenuItem danger>Deactivate</ActionMenuItem>
            </ActionMenu>
          </div>
        </Card>

        <Card>
          <CardHeader title="Buttons" />
          <div className="flex flex-wrap gap-3">
            <Button>Primary</Button>
            <Button variant="gold">Gold</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="danger">Danger</Button>
            <Button loading>Saving</Button>
            <Button disabled>Disabled</Button>
          </div>
        </Card>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader title="Inputs" />
            <div className="space-y-4">
              <Field label="User ID" htmlFor="uid" hint="Helper text">
                <Input id="uid" placeholder="Enter value" />
              </Field>
              <Field label="With error" htmlFor="err" error="This field is required">
                <Input id="err" invalid />
              </Field>
            </div>
          </Card>
          <Card>
            <CardHeader title="Badges (Tables 25, 26)" />
            <div className="flex flex-wrap gap-2">
              <Badge tone="paid">Paid</Badge>
              <Badge tone="partial">Partial</Badge>
              <Badge tone="pending">Pending</Badge>
              <Badge tone="overdue">Overdue</Badge>
              <Badge tone="available">Available</Badge>
              <Badge tone="reserved">Reserved</Badge>
              <Badge tone="booked">Booked</Badge>
              <Badge tone="sold">Sold</Badge>
              <Badge tone="blocked">Blocked</Badge>
              <Badge tone="cancelled">Cancelled</Badge>
            </div>
          </Card>
        </div>

        <div>
          <h2 className="text-section-title mb-3">Table foundation</h2>
          <TableContainer>
            <Table>
              <THead>
                <tr>
                  <Th>Name</Th>
                  <Th>Status</Th>
                </tr>
              </THead>
              <TBody>
                <Tr>
                  <Td>Sample row</Td>
                  <Td>
                    <Badge tone="paid">Paid</Badge>
                  </Td>
                </Tr>
              </TBody>
            </Table>
          </TableContainer>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <Card className="p-0">
            <LoadingState />
          </Card>
          <Card className="p-0">
            <EmptyState title="Nothing here yet" description="Empty state example." />
          </Card>
          <Card className="p-0">
            <ErrorState description="Error state example." />
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
