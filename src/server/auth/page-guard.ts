import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { CHANGE_PASSWORD_PATH, LANDING_PATH, LOGIN_PATH } from "@/lib/constants";
import type { Panel } from "@/lib/constants";
import { pageAllowed } from "@/lib/nav";
import { loadSession, type Session } from "./session";

const state = cache(() => loadSession());

/**
 * Server-side page protection. Call from EVERY authenticated page (layouts are not re-run on client navigation, so a
 * layout check alone would not be enough). Redirects: no/expired session -> /login; must-change-password ->
 * /change-password; missing permission or wrong panel -> dashboard.
 */
export async function requirePageSession(
  opts: { module?: string; panels?: readonly Panel[]; allowPasswordChange?: boolean } = {},
): Promise<Session> {
  const s = await state();
  if (s.status === "expired") redirect(`${LOGIN_PATH}?reason=timeout`);
  if (s.status !== "ok") redirect(LOGIN_PATH);
  const { session } = s;
  if (session.mustChangePassword && !opts.allowPasswordChange) redirect(CHANGE_PASSWORD_PATH);
  if (opts.module && !pageAllowed(session.access, session.role.panel, opts.module, opts.panels))
    redirect(LANDING_PATH);
  return session;
}

/** For /login: returns the session if one is already valid, so the page can forward the user on. */
export async function peekSession(): Promise<Session | null> {
  const s = await state();
  return s.status === "ok" ? s.session : null;
}
