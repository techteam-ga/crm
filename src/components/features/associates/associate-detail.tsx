"use client";

import {
  ArrowLeft,
  Check,
  Copy,
  Link2,
  Link2Off,
  Network,
  Pencil,
  Plus,
  UserX,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  DetailItem,
  Field,
  Select,
  Textarea,
  buttonVariants,
} from "@/components/ui";
import { api, ApiError } from "@/lib/api-client";
import {
  APPROVAL_LABEL,
  RANK_REASON_LABEL,
  type AssociateDetailView,
  type LinkableUser,
  type RankRef,
} from "@/lib/associates";
import { formatDate, formatDay } from "@/lib/format";
import { maskAadhaar } from "@/lib/validators";
import { ShareLinkButton } from "../shared/share-link";
import { AssociateFormDialog } from "./associate-form";
import { appOrigin, associateShareTarget } from "./associates-view";
import { AssociateStatusBadge, RankBadge } from "./associate-status";

/**
 * View Associate (P22): profile, rank history, and — per permission — Edit (name, joining date, GST), Deactivate (confirmed; never deletes) and,
 * for the Super Admin only, the advisor-login link. Sponsor, Sponsor Code, join approval and downline count were added in 4B; no commission, earnings or KYC is shown here.
 */
export function AssociateDetail({
  associate,
  ranks,
  canEdit,
  canDeactivate,
  canManageLogin,
  linkableUsers,
  backHref = "/associates",
  addAnotherHref = null,
  justCreated = false,
  bookingId = null,
  canBook = false,
  canDecide,
  onApproved,
}: {
  associate: AssociateDetailView;
  ranks: RankRef[];
  canEdit: boolean;
  canDeactivate: boolean;
  canManageLogin: boolean;
  linkableUsers: LinkableUser[];
  /** The directory with the filters / page / layout the user came from. */
  backHref?: string;
  /** Opens the directory with the Add Associate form already open. */
  addAnotherHref?: string | null;
  justCreated?: boolean;
  /** Booking made from the Add Associate form, if any. */
  bookingId?: string | null;
  /** Show "New booking" (wizard with this associate preselected as the selling associate). */
  canBook?: boolean;
  /** May approve / reject this pending join request (staff, or the sponsor / an upline; the database re-checks). Defaults to canEdit. */
  canDecide?: boolean;
  /** Called after this pending request was approved (opens the "Assign a booking" pop-up; see onboarding/associate-approval.tsx). */
  onApproved?: () => void;
}) {
  const router = useRouter();
  const active = associate.status === "active" && associate.approvalStatus === "approved";
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<"deactivate" | "unlink" | "approve" | "reject" | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const [copied, setCopied] = useState(false);
  const pending = associate.approvalStatus === "pending";
  const [userId, setUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(path: string, init: { method?: string; body?: unknown }): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await api(path, init);
      setConfirm(null);
      setUserId("");
      router.refresh();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Request failed. Please try again.");
      setConfirm(null);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={backHref}
          className={buttonVariants({ variant: "outline", size: "sm" })}
          data-testid="back-to-associates"
        >
          <ArrowLeft className="h-4 w-4" /> Back to associates
        </Link>
        <div className="flex flex-wrap gap-2">
          <ShareLinkButton
            target={associateShareTarget(associate, appOrigin())}
            label="Share link"
            testId="share-associate-detail"
          />
          {canBook && active && (
            <Link
              href={`/bookings/new?associate=${associate.id}`}
              className={buttonVariants({ variant: "gold", size: "sm" })}
              data-testid="new-booking-for-associate"
            >
              New booking
            </Link>
          )}
          {addAnotherHref && (
            <Link
              href={addAnotherHref}
              className={buttonVariants({ size: "sm" })}
              data-testid="add-another-associate"
            >
              <Plus className="h-4 w-4" /> Add another associate
            </Link>
          )}
        </div>
      </div>
      {justCreated && (
        <Alert tone="success" data-testid="associate-created">
          Associate <strong>{associate.fullName}</strong> was added
          {associate.associateCode ? (
            <>
              {" "}
              with code <span className="font-mono">{associate.associateCode}</span>
            </>
          ) : null}
          .
          {bookingId && (
            <>
              {" "}
              The booking was confirmed:{" "}
              <Link
                href={`/bookings/${bookingId}`}
                className="font-medium underline"
                data-testid="created-booking-link"
              >
                open the booking
              </Link>
              .
            </>
          )}
        </Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <Card className="flex flex-wrap items-center gap-4">
        <span
          aria-hidden
          className="bg-primary flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-[22px] font-semibold text-white"
        >
          {associate.fullName.trim().charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-muted font-mono text-[13px]" data-testid="associate-code">
            {associate.associateCode ?? APPROVAL_LABEL[associate.approvalStatus]}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <RankBadge rank={associate.rank} />
            <AssociateStatusBadge status={associate.status} approval={associate.approvalStatus} />
          </div>
        </div>
        {pending && (canDecide ?? canEdit) && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setConfirm("approve")}>
              <Check className="h-4 w-4" /> Approve
            </Button>
            <Button size="sm" variant="danger" onClick={() => setConfirm("reject")}>
              <X className="h-4 w-4" /> Reject
            </Button>
          </div>
        )}
        {active && (canEdit || canDeactivate) && (
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </Button>
            )}
            {canDeactivate && (
              <Button size="sm" variant="danger" onClick={() => setConfirm("deactivate")}>
                <UserX className="h-4 w-4" /> Deactivate
              </Button>
            )}
          </div>
        )}
      </Card>

      {pending && (
        <Alert tone="info" data-testid="join-pending">
          This person joined with a Sponsor Code and is waiting for approval. They are not part of
          the team and have no Associate Code or login until approved.
        </Alert>
      )}
      {associate.approvalStatus === "rejected" && (
        <Alert tone="info">
          This join request was rejected
          {associate.rejectReason ? `: ${associate.rejectReason}` : "."}
        </Alert>
      )}
      {!active && associate.approvalStatus === "approved" && (
        <Alert tone="info">
          This associate is inactive
          {associate.deactivatedAt ? ` since ${formatDate(associate.deactivatedAt)}` : ""}. The
          record and its rank history are kept; it can no longer be edited.
        </Alert>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Profile" />
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <DetailItem label="Full name">{associate.fullName}</DetailItem>
            <DetailItem label="Associate Code">
              <span className="font-mono">{associate.associateCode ?? "Issued at approval"}</span>
            </DetailItem>
            <DetailItem label="Sponsor (direct upline)">
              {associate.sponsor ? (
                <Link
                  className="text-primary hover:underline"
                  href={`/associates/${associate.sponsor.id}`}
                >
                  {associate.sponsor.fullName} ({associate.sponsor.associateCode})
                </Link>
              ) : (
                "—"
              )}
            </DetailItem>
            <DetailItem label="Sponsor Code">
              {associate.sponsorCode ? (
                <span className="inline-flex items-center gap-2">
                  <span className="font-mono" data-testid="sponsor-code">
                    {associate.sponsorCode}
                  </span>
                  <button
                    type="button"
                    className="text-primary inline-flex items-center gap-1 text-[12px] hover:underline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(associate.sponsorCode!);
                      setCopied(true);
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" /> {copied ? "Copied" : "Copy"}
                  </button>
                </span>
              ) : (
                "Not issued (rank below the Sponsor Code minimum)"
              )}
            </DetailItem>
            <DetailItem label="Direct juniors">{associate.downlineCount}</DetailItem>
            <DetailItem label="Profession">{associate.profession ?? "—"}</DetailItem>
            <DetailItem label="Mobile">{associate.mobile ?? "—"}</DetailItem>
            <DetailItem label="Email">{associate.email ?? "—"}</DetailItem>
            <DetailItem label="Aadhaar">
              {associate.aadhaar ? maskAadhaar(associate.aadhaar) : "—"}
            </DetailItem>
            <DetailItem label="PAN">{associate.pan ?? "—"}</DetailItem>
            <DetailItem label="Current rank">
              {associate.rank ? `${associate.rank.code} — ${associate.rank.name}` : "—"}
            </DetailItem>
            <DetailItem label="Joining date">{formatDay(associate.joiningDate)}</DetailItem>
            <DetailItem label="GSTIN">{associate.gst ?? "—"}</DetailItem>
            <DetailItem label="Login">
              {associate.hasLogin ? "Linked" : "No login linked"}
            </DetailItem>
            <DetailItem label="Added on">{formatDate(associate.createdAt)}</DetailItem>
          </dl>
        </Card>

        <Card>
          <CardHeader title="Rank history" />
          <ol className="divide-line divide-y" data-testid="rank-history">
            {associate.history.map((h) => (
              <li key={h.seq} className="py-3">
                <div className="font-medium">
                  {h.fromRank ? `${h.fromRank.code} → ` : ""}
                  {h.toRank ? `${h.toRank.code} — ${h.toRank.name}` : "—"}
                </div>
                <div className="text-muted text-[13px]">
                  {RANK_REASON_LABEL[h.reason] ?? h.reason} · {formatDate(h.effectiveAt)}
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      {canManageLogin && (
        <Card data-testid="associate-login">
          <CardHeader
            title="Advisor login"
            description="Link an existing advisor-panel login to this associate. Linking never creates a login and never changes the user's role or permissions."
          />
          {associate.login ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-medium [overflow-wrap:anywhere]">
                  {associate.login.fullName}
                </div>
                <div className="text-muted font-mono text-[13px]">{associate.login.loginId}</div>
              </div>
              {active && (
                <Button size="sm" variant="outline" onClick={() => setConfirm("unlink")}>
                  <Link2Off className="h-4 w-4" /> Unlink
                </Button>
              )}
            </div>
          ) : !active ? (
            <p className="text-muted text-[14px]">No login linked.</p>
          ) : linkableUsers.length === 0 ? (
            <p className="text-muted text-[14px]">
              No unlinked, active advisor-panel login exists. Create one under Settings › Users
              first.
            </p>
          ) : (
            <div className="flex flex-wrap items-end gap-3 max-sm:*:w-full">
              <div className="w-full sm:w-80">
                <Field label="Login to link" htmlFor="al-user">
                  <Select id="al-user" value={userId} onChange={(e) => setUserId(e.target.value)}>
                    <option value="">Select a login…</option>
                    {linkableUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({u.loginId})
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Button
                disabled={!userId}
                loading={busy && confirm === null}
                onClick={() =>
                  run(`/associates/${associate.id}/login-user`, {
                    method: "PUT",
                    body: { userId },
                  })
                }
              >
                <Link2 className="h-4 w-4" /> Link login
              </Button>
            </div>
          )}
        </Card>
      )}

      <AssociateFormDialog
        key={editing ? "edit" : "closed"}
        editing={
          editing
            ? {
                id: associate.id,
                fullName: associate.fullName,
                joiningDate: associate.joiningDate,
                gst: associate.gst,
                mobile: associate.mobile,
                email: associate.email,
                profession: associate.profession,
                aadhaar: associate.aadhaar,
                pan: associate.pan,
              }
            : null
        }
        ranks={ranks}
        onClose={() => setEditing(false)}
      />
      {associate.approvalStatus === "approved" && (
        <div>
          <Link
            href="/team"
            className="text-primary inline-flex items-center gap-1 text-[14px] hover:underline"
          >
            <Network className="h-4 w-4" /> Open Team Tree
          </Link>
        </div>
      )}
      <ConfirmDialog
        open={confirm === "approve"}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (await run(`/associates/${associate.id}/decide`, { body: { approve: true } }))
            onApproved?.();
        }}
        title="Approve this join request?"
        confirmLabel="Approve"
        loading={busy}
      >
        <p>
          {associate.fullName} will receive an Associate Code, start at the entry rank and be placed
          under {associate.sponsor?.fullName ?? "the sponsor"}. A login is not created: link one
          afterwards.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "reject"}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          run(`/associates/${associate.id}/decide`, { body: { approve: false, reason } })
        }
        title="Reject this join request?"
        confirmLabel="Reject"
        danger
        loading={busy}
        confirmDisabled={!reason.trim()}
      >
        <Field label="Reason (required)" htmlFor="rj-reason">
          <Textarea
            id="rj-reason"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "deactivate"}
        onClose={() => setConfirm(null)}
        onConfirm={() => run(`/associates/${associate.id}/deactivate`, { method: "POST" })}
        title="Deactivate associate?"
        confirmLabel="Deactivate"
        danger
        loading={busy}
      >
        <p>
          {associate.fullName} ({associate.associateCode ?? "—"}) will be marked inactive. Nothing
          is deleted: the profile and rank history are kept, and a linked login is not removed. An
          inactive associate cannot be edited or reactivated here.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === "unlink"}
        onClose={() => setConfirm(null)}
        onConfirm={() =>
          run(`/associates/${associate.id}/login-user`, { method: "PUT", body: { userId: null } })
        }
        title="Unlink login?"
        confirmLabel="Unlink"
        loading={busy}
      >
        <p>
          The login stays active but will no longer see this associate profile. The user account
          itself is not changed.
        </p>
      </ConfirmDialog>
    </div>
  );
}
