import type { ReactNode } from "react";
import { JoinForm } from "@/components/features/associates/join-form";
import { SponsorCard } from "@/components/features/associates/sponsor-card";
import { TeamTree } from "@/components/features/associates/team-tree";
import { PromotionRequests, TargetProgress } from "@/components/features/sales-team/career-view";
import {
  CommissionTable,
  CommissionTotalsCards,
} from "@/components/features/sales-team/commission-table";
import {
  InvestorsView,
  ReferralsCard,
} from "@/components/features/sales-team/investors-view";
import { PayoutDetail } from "@/components/features/sales-team/payout-detail";
import { PayoutsView } from "@/components/features/sales-team/payouts-view";
import { RankRulesEditor } from "@/components/features/sales-team/rank-rules-editor";
import { SalesView } from "@/components/features/sales-team/sales-view";
import { AuthCard } from "@/components/layout";
import { PageHeader } from "@/components/ui";
import type { RankRef, TreeNode } from "@/lib/associates";
import type {
  CareerProgress,
  CommissionLine,
  InvestmentItem,
  PayoutDetailView,
  PayoutItem,
  PayoutStatus,
  RankRule,
  SalesReport,
} from "@/lib/sales-team";

/**
 * Sales & Sales Team dev-preview screens (4B–4H). FIXTURES ONLY: nothing is read from or written to a database; the same components the real pages use are
 * rendered so the layout (375 / 768 / 1280), the empty states and the client-side validation can be proven in the browser without Supabase.
 */
const rk = (code: string, level: number): RankRef => ({ id: `r${level}`, code, name: code, level });
const node = (id: string, name: string, rank: RankRef, children: TreeNode[] = [], status: "active" | "inactive" = "active"): TreeNode => ({
  id,
  fullName: name,
  associateCode: `DEV-ASC-${id.padStart(6, "0")}`,
  rank,
  status,
  sponsorId: null,
  sponsorCode: rank.level >= 2 ? `SP-${id.padStart(8, "A")}` : null,
  children,
});
const tree: TreeNode[] = [
  node("1", "Aarav Sharma", rk("CBP", 9), [
    node("2", "ZZ Root TM", rk("TM", 3), [
      node("3", "ZZ Sunita SPA", rk("SPA", 2), [node("4", "ZZ Tarun PA", rk("PA", 1)), node("5", "ZZ Uma PA", rk("PA", 1))]),
      node("6", "ZZ Vijay SPA", rk("SPA", 2), [node("7", "ZZ Wasim PA", rk("PA", 1), [], "inactive")]),
      node("8", "ZZ Zoya PA under a TM (missing SPA rank)", rk("PA", 1)),
    ]),
  ]),
  node("9", "Rohan Verma", rk("BM", 5), [node("10", "ZZ Bela AGM", rk("AGM", 4))]),
];

const line = (i: number, type: CommissionLine["type"], amount: number, over: Partial<CommissionLine> = {}): CommissionLine => ({
  id: `c${i}`,
  type,
  status: "generated",
  associateId: "3",
  associateName: "ZZ Sunita SPA",
  associateCode: "DEV-ASC-000003",
  sourceName: type === "leadership" ? "ZZ Tarun PA" : null,
  bookingId: type === "sponsor" ? null : `b${i}`,
  plotLabel: type === "sponsor" ? null : `Eco Vista · Plot A-${i}`,
  pct: type === "incentive" ? null : type === "direct" ? 6 : 2,
  base: type === "incentive" ? null : 5_000_000,
  amount,
  review: false,
  createdAt: "2026-10-05T10:00:00Z",
  payoutId: null,
  ...over,
});
const lines: CommissionLine[] = [
  line(1, "direct", 300_000),
  line(2, "leadership", 100_000),
  line(3, "incentive", 3_000, { status: "in_payout" }),
  line(4, "sponsor", 25_000, { status: "paid", sourceName: null }),
  line(5, "direct", 120_000, { review: true }),
];
const totals = { direct: 420_000, leadership: 100_000, incentive: 3_000, sponsor: 25_000, total: 548_000, lines: 6 };

const payout = (status: PayoutStatus): PayoutItem => ({
  id: "p1",
  payoutNo: 12,
  associateId: "3",
  associateName: "ZZ Sunita SPA",
  associateCode: "DEV-ASC-000003",
  status,
  totalAmount: 548_000,
  lineCount: 5,
  generatedAt: "2026-10-06T08:00:00Z",
  paidOn: status === "paid" ? "2026-10-09" : null,
  paymentReference: status === "paid" ? "UTR-0001" : null,
  rejectReason: status === "rejected" ? "Amount mismatch" : null,
  verifiedBy: null,
});
const detail = (status: PayoutStatus): PayoutDetailView => {
  const order: PayoutStatus[] = ["generated", "verified", "approved", "payable", "paid"];
  const upto = status === "rejected" ? 1 : order.indexOf(status);
  const history = order.slice(0, upto + 1).map((s, i) => ({ seq: i + 1, fromStatus: i ? order[i - 1] : null, toStatus: s, at: `2026-10-${String(6 + i).padStart(2, "0")}T08:00:00Z`, note: null }));
  return { ...payout(status), lines: lines.slice(0, 4), history };
};

const progress = (over: Partial<CareerProgress> = {}): CareerProgress => ({
  associateId: "4",
  rank: { id: "r1", code: "PA", name: "Property Advisor", level: 1 },
  nextRank: { id: "r2", code: "SPA", name: "Senior Property Advisor", level: 2 },
  windowStart: "2026-07-01",
  windowEnd: "2026-12-31",
  sales: 10,
  target: 10,
  targetNeeded: 10,
  percent: 100,
  pending: 0,
  criteria: [{ key: "sales", label: "Eligible sales in the review period", required: 10, actual: 10, met: true, evaluable: true }],
  needsRule: false,
  eligible: true,
  approvalRequired: false,
  pendingRequest: null,
  ...over,
});

const report = (view: SalesReport["view"]): SalesReport => ({
  view,
  rows: [
    { key: "1", label: view === "project" ? "Eco Vista" : view === "rank" ? "SPA" : "ZZ Sunita SPA", sub: view === "individual" ? "SPA · DEV-ASC-000003" : null, count: 12, value: 15_600_000 },
    { key: "2", label: view === "project" ? "Green Meadows" : view === "rank" ? "PA" : "ZZ Tarun PA", sub: view === "individual" ? "PA · DEV-ASC-000004" : null, count: 10, value: 10_200_000 },
    { key: "company", label: "Company sale", sub: null, count: 2, value: 2_400_000 },
  ],
  totalCount: 24,
  totalValue: 28_200_000,
});

const rules: RankRule[] = [
  ["PA", 1, 4, null, 6, 10, 100, null, null, null, false],
  ["SPA", 2, 6, 2, 6, 60, 60, 10, 8, 5, false],
  ["TM", 3, 7, 1, 6, null, 60, 5, 5, 5, false],
  ["AGM", 4, 8, 1, 6, null, 60, 5, 5, 3, false],
  ["BM", 5, 8.5, 0.5, 6, null, 60, 3, 3, 3, false],
  ["RBM", 6, 8.75, 0.25, 6, null, 60, 3, 3, 3, false],
  ["ZBM", 7, 9, 0.25, 6, null, 60, 3, null, null, true],
  ["EBP", 8, null, 0.25, 12, null, null, null, null, null, true],
  ["CBP", 9, null, 0.25, 12, null, null, null, null, null, true],
].map(([code, level, d, l, m, t, a, tr, ar, er, ap]) => ({
  rankId: `r${level}`,
  code: String(code),
  name: String(code),
  level: Number(level),
  directPct: d as number | null,
  leadershipPct: l as number | null,
  reviewMonths: m as number | null,
  salesTarget: t as number | null,
  achievePercent: a as number | null,
  teamRequired: tr as number | null,
  activeRequired: ar as number | null,
  eligibleRequired: er as number | null,
  approvalRequired: ap as boolean,
}));

const investments: InvestmentItem[] = [
  { id: "i1", investorId: "v1", investorCode: "DEV-INV-000001", investorName: "ZZ Investor Isha", mobile: "9300000001", amount: 500_000, projectName: "Eco Vista", sponsorName: "ZZ Sunita SPA", sponsorCode: "SP-0000000A", paymentStatus: "pending", paymentReference: null, createdAt: "2026-10-04T10:00:00Z", verifiedAt: null, hasLogin: false },
  { id: "i2", investorId: "v2", investorCode: "DEV-INV-000002", investorName: "ZZ Investor Jatin", mobile: "9300000002", amount: 1_200_000, projectName: null, sponsorName: null, sponsorCode: null, paymentStatus: "received_verified", paymentReference: "UTR-9", createdAt: "2026-10-02T10:00:00Z", verifiedAt: "2026-10-03T10:00:00Z", hasLogin: true },
];

type FrameFn = (p: { active: string; children: ReactNode }) => ReactNode;

export function salesScreen(screen: string, Frame: FrameFn): ReactNode | null {
  switch (screen) {
    case "join":
      return (
        <AuthCard eyebrow="Associate registration" title="Join the team" subtitle="Register with the Sponsor Code you received. You choose your own login now; your sponsor or a senior reviews the application, then you complete your profile.">
          <JoinForm initialCode="" />
        </AuthCard>
      );
    case "team-tree":
    case "team-tree-empty":
      return (
        <Frame active="associates">
          <PageHeader title="Team Tree" description="The upline–downline network by sponsor." />
          <TeamTree roots={screen === "team-tree" ? tree : []} total={screen === "team-tree" ? 10 : 0} />
        </Frame>
      );
    case "sponsor-code":
    case "sponsor-code-none":
    case "sponsor-code-unlinked":
      return (
        <Frame active="associates">
          <PageHeader title="Sponsor Code & Join" description="Bring new associates into your team." />
          <SponsorCard
            hasProfile={screen !== "sponsor-code-unlinked"}
            sponsorCode={screen === "sponsor-code" ? "SP-0A1B2C3D" : null}
            associateName="ZZ Sunita SPA"
            rankCode={screen === "sponsor-code" ? "SPA" : "PA"}
            canReview
          />
        </Frame>
      );
    case "sales":
    case "sales-team":
    case "sales-rank":
    case "sales-project":
      return (
        <Frame active="associates">
          <PageHeader title="Sales" description="Confirmed bookings by individual, team, rank, project and date range." />
          <SalesView
            report={report(screen === "sales" ? "individual" : screen === "sales-team" ? "team" : screen === "sales-rank" ? "rank" : "project")}
            filters={{ view: screen === "sales" ? "individual" : screen === "sales-team" ? "team" : screen === "sales-rank" ? "rank" : "project" }}
            projects={[{ id: "p1", name: "Eco Vista" }]}
            ranks={[rk("PA", 1), rk("SPA", 2)]}
          />
        </Frame>
      );
    case "commissions":
    case "commissions-empty":
      return (
        <Frame active="associates">
          <PageHeader title="Commission Statement" description="Direct, leadership, incentive and investor-sponsor commission, each on its own line." />
          <CommissionTotalsCards totals={screen === "commissions" ? totals : { direct: 0, leadership: 0, incentive: 0, sponsor: 0, total: 0, lines: 0 }} />
          <CommissionTable lines={screen === "commissions" ? lines : []} />
        </Frame>
      );
    case "payouts":
    case "payouts-empty":
    case "payouts-readonly":
      return (
        <Frame active="associates">
          <PageHeader title="Payouts" description="Commission payouts by stage." />
          <PayoutsView
            payouts={screen === "payouts-empty" ? [] : (["generated", "verified", "approved", "payable", "paid", "rejected"] as PayoutStatus[]).map((s, i) => ({ ...payout(s), id: `p${i}`, payoutNo: 20 + i }))}
            total={screen === "payouts-empty" ? 0 : 6}
            pageSize={25}
            filters={{ page: 1 }}
            showAssociate
          />
        </Frame>
      );
    case "payout-generated":
    case "payout-verified":
    case "payout-approved":
    case "payout-payable":
    case "payout-paid":
    case "payout-rejected":
    case "payout-readonly": {
      const status = screen === "payout-readonly" ? "approved" : (screen.replace("payout-", "") as PayoutStatus);
      return (
        <Frame active="associates">
          <PageHeader title="Payout #12" description="ZZ Sunita SPA" />
          <PayoutDetail payout={detail(status)} viewerId="viewer" can={screen === "payout-readonly" ? { verify: false, approve: false, pay: false } : { verify: true, approve: true, pay: true }} />
        </Frame>
      );
    }
    case "career":
    case "career-needs-rule":
    case "career-not-eligible":
    case "career-approval":
      return (
        <Frame active="associates">
          <PageHeader title="Rank & Promotion" description="Target progress, promotion criteria and approvals." />
          <div className="space-y-4">
            <TargetProgress
              associateId="4"
              canProcess
              progress={
                screen === "career"
                  ? progress()
                  : screen === "career-needs-rule"
                    ? progress({ rank: { id: "r3", code: "TM", name: "Team Manager", level: 3 }, nextRank: { id: "r4", code: "AGM", name: "AGM", level: 4 }, target: null, targetNeeded: null, percent: null, pending: null, needsRule: true, eligible: false, criteria: [{ key: "sales", label: "Business target", required: null, actual: 0, met: false, evaluable: false }] })
                    : screen === "career-approval"
                      ? progress({ approvalRequired: true, nextRank: { id: "r7", code: "ZBM", name: "ZBM", level: 7 } })
                      : progress({ sales: 4, percent: 40, pending: 6, eligible: false, criteria: [{ key: "sales", label: "Eligible sales in the review period", required: 10, actual: 4, met: false, evaluable: true }] })
              }
            />
            <PromotionRequests
              canDecide
              items={[
                { id: "pr1", associateId: "3", associateName: "ZZ Sunita SPA", fromRank: "SPA", toRank: "TM", status: "pending_approval", requestedAt: "2026-10-05T10:00:00Z", decidedAt: null, decisionNote: null },
                { id: "pr2", associateId: "6", associateName: "ZZ Vijay SPA", fromRank: "SPA", toRank: "TM", status: "approved", requestedAt: "2026-09-01T10:00:00Z", decidedAt: "2026-09-02T10:00:00Z", decisionNote: "Approved by Management" },
              ]}
            />
          </div>
        </Frame>
      );
    case "investors":
    case "investors-empty":
    case "investors-readonly":
    case "investor-mine":
    case "investor-referrals":
      return (
        <Frame active="associates">
          <PageHeader title={screen === "investor-mine" ? "My Investment" : screen === "investor-referrals" ? "My Investor Referrals" : "Investors"} description="Investors, their investments and payment verification." />
          {screen === "investor-referrals" ? (
            <ReferralsCard referrals={[{ investmentId: "i1", investorName: "ZZ Investor Isha", investedOn: "2026-10-04", paymentStatus: "pending" }, { investmentId: "i2", investorName: "ZZ Investor Jatin", investedOn: "2026-10-02", paymentStatus: "received_verified" }]} />
          ) : (
            <InvestorsView
              investments={screen === "investors-empty" ? [] : screen === "investor-mine" ? investments.slice(1) : investments}
              total={screen === "investors-empty" ? 0 : screen === "investor-mine" ? investments.length - 1 : investments.length}
              pageSize={25}
              filters={{ page: 1 }}
              projects={[{ id: "p1", name: "Eco Vista" }]}
              canAdd={screen === "investors" || screen === "investors-empty"}
              canVerify={screen === "investors"}
              canLink={screen === "investors"}
              loginOptions={[{ id: "u1", loginId: "seed.investor", fullName: "Arvind Singhania" }]}
              mine={screen === "investor-mine"}
            />
          )}
        </Frame>
      );
    case "commission-rules":
      return (
        <Frame active="associates">
          <PageHeader title="Commission Rules & Promotion Targets" description="Direct and leadership percentages, review periods and promotion criteria per rank." />
          <RankRulesEditor
            ranks={rules}
            settings={[
              { key: "commission.incentive_per_plot", value: 3000, description: "₹3,000 incentive per eligible plot.", isPlaceholder: false },
              { key: "commission.active_associate_days", value: 90, description: "Active associate window.", isPlaceholder: true },
            ]}
          />
        </Frame>
      );
    default:
      return null;
  }
}
