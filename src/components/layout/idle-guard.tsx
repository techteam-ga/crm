"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { setUnauthorizedHandler } from "@/lib/api-client";

const EVENTS = ["pointerdown", "keydown", "scroll", "touchstart", "mousemove"] as const;

/**
 * Client side of the inactivity timeout (FR-AUT-005). It only (a) tells the server about REAL user activity so the
 * signed inactivity cookie slides, and (b) after `timeoutMinutes` without activity, asks the server for /auth/me:
 * the server (not this timer) decides, ends the session and records auth.session_expired. If the cookie is stale the
 * request answers 401 and the page returns to the login screen. Server enforcement does not depend on this component.
 */
export function IdleGuard({ timeoutMinutes }: { timeoutMinutes: number }) {
  const router = useRouter();
  const lastActivity = useRef(0);
  const lastBeat = useRef(0);

  useEffect(() => {
    setUnauthorizedHandler((r) =>
      router.replace(r === "timeout" ? "/login?reason=timeout" : "/login"),
    );
    lastActivity.current = lastBeat.current = Date.now();
    const mark = () => {
      lastActivity.current = Date.now();
    };
    EVENTS.forEach((e) => window.addEventListener(e, mark, { passive: true }));

    const tick = async () => {
      const now = Date.now();
      const idle = now - lastActivity.current;
      if (idle >= timeoutMinutes * 60_000) {
        const res = await fetch("/api/v1/auth/me", {
          cache: "no-store",
          credentials: "same-origin",
        }).catch(() => null);
        if (!res || res.status === 401) router.replace("/login?reason=timeout");
        else lastActivity.current = Date.now(); // server says still valid (clock skew): carry on
        return;
      }
      // Slide the server cookie at most once a minute, only if there was activity since the last beat.
      if (lastActivity.current > lastBeat.current && now - lastBeat.current >= 60_000) {
        lastBeat.current = now;
        void fetch("/api/v1/auth/heartbeat", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
        });
      }
    };
    const id = window.setInterval(() => void tick(), 15_000);
    return () => {
      window.clearInterval(id);
      setUnauthorizedHandler(null);
      EVENTS.forEach((e) => window.removeEventListener(e, mark));
    };
  }, [timeoutMinutes, router]);

  return null;
}
