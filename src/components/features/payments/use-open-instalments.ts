"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { InstalmentView } from "@/lib/emi";
import { cachedGet, invalidateCached } from "@/lib/fetch-cache";

const TTL_MS = 60_000;
const key = (bookingId: string) => `emi-schedule:${bookingId}`;

/** Forget a booking's cached schedule (call after anything that changes what its instalments still need, e.g. a payment). */
export const invalidateEmiSchedule = (bookingId: string) => invalidateCached(key(bookingId));

/**
 * The still-open EMI instalments of a booking for the payment forms, de-duplicated and cached briefly (GET /emi/schedules/{id}).
 * A viewer without EMI access (403) or a booking without a schedule (404) simply gets no instalments; any OTHER failure is surfaced as
 * `error` with `retry()` instead of silently looking like "no schedule".
 */
export function useOpenInstalments(bookingId: string) {
  const [state, setState] = useState<{ for: string; list: InstalmentView[]; error: string | null }>({
    for: "",
    list: [],
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    if (!bookingId) return;
    cachedGet(key(bookingId), () => api<{ instalments: InstalmentView[] }>(`/emi/schedules/${bookingId}`), TTL_MS)
      .then((r) => {
        if (!cancelled)
          setState({ for: bookingId, list: r.instalments.filter((i) => i.remainingAmount > 0), error: null });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const expected = e instanceof ApiError && (e.status === 403 || e.status === 404);
        setState({
          for: bookingId,
          list: [],
          error: expected ? null : "Could not load this booking's EMI instalments.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [bookingId, attempt]);
  const current = state.for === bookingId && bookingId !== "";
  return {
    instalments: current ? state.list : [],
    error: current ? state.error : null,
    retry: () => {
      invalidateEmiSchedule(bookingId);
      setAttempt((n) => n + 1);
    },
  };
}
