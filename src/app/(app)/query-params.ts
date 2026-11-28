import { redirect } from "next/navigation";

/** First value of each named query parameter (empty values dropped), ready for a zod schema. */
export function queryParams(
  sp: Record<string, string | string[] | undefined>,
  keys: readonly string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = Array.isArray(sp[k]) ? sp[k][0] : sp[k];
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}

/**
 * A page number past the last page (an old link, a hand-typed ?page=999) is sent to the last real page with the same filters, instead of an empty
 * table under a "Showing 197–197 of 197" summary. Server components only (calls redirect()).
 */
export function redirectPastLastPage(
  basePath: string,
  filters: Record<string, string | number | undefined>,
  page: number,
  total: number,
  pageSize: number,
) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (page <= last) return;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (k !== "page" && v !== undefined && v !== "") q.set(k, String(v));
  if (last > 1) q.set("page", String(last));
  const s = q.toString();
  redirect(s ? `${basePath}?${s}` : basePath);
}
