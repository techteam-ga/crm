-- SIGNATURE · Week 3E — shared (cross-instance) rate limiting for the PUBLIC gateway webhook and the checkout callback.
-- The existing limiter is in-process only (W1-14): each server instance keeps its own counters, so it cannot protect a multi-instance deployment.
-- This adds the smallest shared implementation that fits the existing architecture: ONE technical table + ONE atomic function in PostgreSQL.
--
-- Isolated technical infrastructure. It stores ONLY: a bucket name, a SHA-256 hash of the limiter key, a window start, a hit counter and an expiry.
-- It never stores a raw payload, a signature, a secret, an IP address or any customer data (keys arrive already hashed; the function refuses anything
-- that is not a 64-character hex digest). Additive: no existing business, financial, gateway, settings or permission row is touched.
--
-- Algorithm: fixed window counter. One INSERT ... ON CONFLICT DO UPDATE per hit makes the increment atomic under concurrency (the row lock serialises
-- competing transactions; none can be lost). A burst straddling a window boundary can briefly reach up to 2x the limit: acceptable for an abuse guard.
-- Growth is bounded: every row carries an expiry (the end of its window) and every call deletes up to 25 expired rows (cheap, indexed), so the table
-- stays proportional to the traffic of the current window; with no traffic nothing accumulates. The application checks the global bucket first, so
-- the number of distinct per-identity rows created in a window can never exceed the global limit, even if an attacker rotates spoofed identities.

create table public.rate_limit_buckets (
  bucket       text        not null check (bucket ~ '^[a-z][a-z_]{0,31}$'),
  key_hash     text        not null check (key_hash ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  hits         integer     not null check (hits >= 1),
  expires_at   timestamptz not null,
  primary key (bucket, key_hash, window_start)
);
create index rate_limit_buckets_expires_idx on public.rate_limit_buckets (expires_at);

-- Default deny: RLS on and NO policy; no privilege for any end-user role. Only the definer function below touches the table.
alter table public.rate_limit_buckets enable row level security;
revoke all on public.rate_limit_buckets from public, anon, authenticated;

-- Returns {allowed, hits, retry_after_seconds}. `p_now` exists so the expiry behaviour can be tested deterministically; the server never supplies it.
create function public.rpc_rate_limit_hit(
  p_bucket text, p_key_hash text, p_limit integer, p_window_seconds integer, p_now timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_now   timestamptz := coalesce(p_now, now());
  v_start timestamptz;
  v_end   timestamptz;
  v_hits  integer;
begin
  if p_bucket is null or p_bucket !~ '^[a-z][a-z_]{0,31}$' then
    raise exception 'SIGNATURE_INVALID: bad rate-limit bucket' using errcode = '22023';
  end if;
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'SIGNATURE_INVALID: the rate-limit key must be a SHA-256 hex digest' using errcode = '22023';
  end if;
  if p_limit is null or p_limit not between 1 and 1000000 then
    raise exception 'SIGNATURE_INVALID: bad rate limit' using errcode = '22023';
  end if;
  if p_window_seconds is null or p_window_seconds not between 1 and 86400 then
    raise exception 'SIGNATURE_INVALID: bad rate-limit window' using errcode = '22023';
  end if;

  v_start := to_timestamp(floor(extract(epoch from v_now) / p_window_seconds) * p_window_seconds);
  v_end := v_start + make_interval(secs => p_window_seconds);

  -- bounded cleanup of expired windows (at most 25 rows per call)
  delete from public.rate_limit_buckets where ctid = any (array(select b.ctid from public.rate_limit_buckets b where b.expires_at < v_now limit 25));

  insert into public.rate_limit_buckets as t (bucket, key_hash, window_start, hits, expires_at)
  values (p_bucket, p_key_hash, v_start, 1, v_end)
  on conflict (bucket, key_hash, window_start) do update set hits = least(t.hits + 1, 1000000)
  returning t.hits into v_hits;

  return jsonb_build_object(
    'allowed', v_hits <= p_limit,
    'hits', v_hits,
    'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_end - v_now)))::integer));
end;
$$;
revoke all on function public.rpc_rate_limit_hit(text, text, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.rpc_rate_limit_hit(text, text, integer, integer, timestamptz) to service_role;
