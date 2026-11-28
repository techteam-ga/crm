"use client";

import { Check, Copy, Mail, MessageCircle, Share2 } from "lucide-react";
import { useState } from "react";
import { Alert, Button, Dialog, Field, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import { normalizeMobile } from "@/lib/validators";

export type ShareTarget = {
  /** Dialog title, e.g. "Share join link". */
  title: string;
  /** The link to share (absolute URL). */
  url: string;
  /** Message text; the link is appended. */
  message: string;
  /** Email subject. */
  subject: string;
  /** Optional recipient: a 10-digit Indian mobile number opens WhatsApp straight to that chat. */
  phone?: string | null;
  /** Optional recipient email (prefilled in the mail app). */
  email?: string | null;
};

/** wa.me link: to a chat when a valid Indian mobile is known, otherwise WhatsApp's "choose a chat" screen. */
export function whatsappHref(t: Pick<ShareTarget, "message" | "url" | "phone">): string {
  const text = encodeURIComponent(`${t.message}\n${t.url}`);
  const m = t.phone ? normalizeMobile(t.phone) : "";
  return /^[6-9][0-9]{9}$/.test(m)
    ? `https://wa.me/91${m}?text=${text}`
    : `https://wa.me/?text=${text}`;
}
export function mailtoHref(t: Pick<ShareTarget, "message" | "url" | "subject" | "email">): string {
  const to = t.email ? encodeURIComponent(t.email) : "";
  return `mailto:${to}?subject=${encodeURIComponent(t.subject)}&body=${encodeURIComponent(`${t.message}\n\n${t.url}`)}`;
}

/**
 * Share button + dialog: WhatsApp, Email, Copy link (with a manual-copy fallback when the clipboard is blocked) and the device share sheet when the
 * browser has one. Used by the associate cards / table / detail page and by Payment Collect.
 */
export function ShareLinkButton({
  target,
  label = "Share",
  disabledReason,
  size = "sm",
  iconOnly = false,
  testId,
}: {
  target: ShareTarget | null;
  label?: string;
  /** When set (or target is null) the button is disabled and this text explains why. */
  disabledReason?: string;
  size?: "sm" | "md";
  iconOnly?: boolean;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const disabled = !target || !!disabledReason;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={size}
        disabled={disabled}
        title={disabled ? (disabledReason ?? "Nothing to share yet.") : label}
        aria-label={iconOnly ? label : undefined}
        data-testid={testId}
        onClick={() => setOpen(true)}
      >
        <Share2 className="h-4 w-4" aria-hidden />
        {!iconOnly && <span>{label}</span>}
      </Button>
      {target && open && <ShareDialog target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ShareDialog({ target, onClose }: { target: ShareTarget; onClose: () => void }) {
  const [note, setNote] = useState<{ tone: "success" | "warning"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function copy() {
    try {
      await navigator.clipboard.writeText(target.url);
      setCopied(true);
      setNote({ tone: "success", text: "Link copied to the clipboard." });
    } catch {
      (document.getElementById("share-link-url") as HTMLInputElement | null)?.select();
      setNote({
        tone: "warning",
        text: "Copy is blocked in this browser. The link is selected below: press Ctrl+C (or long-press → Copy).",
      });
    }
  }
  async function nativeShare() {
    try {
      await navigator.share({ title: target.subject, text: target.message, url: target.url });
    } catch {
      /* the user closed the share sheet */
    }
  }

  const tile =
    "border-line hover:border-primary hover:bg-primary-soft flex min-w-0 flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-center text-[13px] font-medium transition-colors";
  return (
    <Dialog open onClose={onClose} title={target.title}>
      <div className="space-y-4" data-testid="share-dialog">
        {note && <Alert tone={note.tone}>{note.text}</Alert>}
        <div className="grid grid-cols-3 gap-2">
          <a
            href={whatsappHref(target)}
            target="_blank"
            rel="noopener noreferrer"
            className={tile}
            data-testid="share-whatsapp"
          >
            <MessageCircle className="text-success h-5 w-5" aria-hidden /> WhatsApp
          </a>
          <a href={mailtoHref(target)} className={tile} data-testid="share-email">
            <Mail className="text-info h-5 w-5" aria-hidden /> Email
          </a>
          <button
            type="button"
            onClick={copy}
            className={cn(tile, copied && "border-success")}
            data-testid="share-copy"
          >
            {copied ? (
              <Check className="text-success h-5 w-5" aria-hidden />
            ) : (
              <Copy className="text-primary h-5 w-5" aria-hidden />
            )}
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
        <Field label="Link" htmlFor="share-link-url">
          <Input
            id="share-link-url"
            readOnly
            value={target.url}
            onFocus={(e) => e.currentTarget.select()}
            data-testid="share-url"
          />
        </Field>
        {canNativeShare && (
          <Button variant="outline" className="w-full" onClick={nativeShare}>
            <Share2 className="h-4 w-4" aria-hidden /> More options…
          </Button>
        )}
      </div>
    </Dialog>
  );
}
