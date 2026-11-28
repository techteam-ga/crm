import "server-only";

/** PostgREST truncates every response at `max_rows` (default 1000; supabase/config.toml [api]). Page explicitly so lists never truncate silently. */
const PAGE = 1000;
/** Hard ceiling on rows pulled for one view (the SRS gives no scale; the mockup shows ~779 plots). */
export const MAX_ROWS = 5000;

export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/**
 * One page [start, start + size) plus the exact total, fetched in PostgREST-sized chunks (max_rows) so a large page (an export asking for
 * 5,000 rows) is never cut silently at 1,000. The builder must request `count: "exact"`.
 */
export async function fetchPageCounted<T>(
  build: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown; count: number | null }>,
  start: number,
  size: number,
): Promise<{ rows: T[]; total: number }> {
  const rows: T[] = [];
  let total = 0;
  const end = start + Math.min(size, MAX_ROWS);
  for (let from = start; from < end; from += PAGE) {
    const to = Math.min(from + PAGE, end) - 1;
    const { data, error, count } = await build(from, to);
    if (error) throw error;
    total = count ?? total;
    rows.push(...(data ?? []));
    if (!data || data.length < to - from + 1) break;
  }
  return { rows, total };
}

/** An option list cut at a limit: still a plain array (callers that ignore the flag keep working); `truncated` says more rows existed. */
export type Truncatable<T> = T[] & { truncated: boolean };
/** Query `limit + 1` rows, then pass them here: keeps the first `limit` and flags whether there were more (never truncate silently). */
export function withTruncation<T>(rows: T[], limit: number, more = rows.length > limit): Truncatable<T> {
  const out = rows.slice(0, limit) as Truncatable<T>;
  out.truncated = more;
  return out;
}
