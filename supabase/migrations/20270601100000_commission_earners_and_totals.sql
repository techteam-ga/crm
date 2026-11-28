-- Commission Statement / Incentives / Payouts (P29 / P30 / P31) review fixes. No new business rule, no stored value.
--
-- 1. commission_earners: the NAME and CODE of the associates on the commission lines / payouts the caller may already see.
--    Bug: a role with commission_payout but without the associates module (Accounts by default: it verifies and pays payouts) saw "—" for every
--    earner, because the lists embedded `associates` under associates RLS. Granting Accounts the whole Associates module would widen its access far
--    beyond this need, so this function returns only id + full name + Associate Code, only for associates that EARN a commission line, SOLD a line
--    (leadership source) or OWN a payout, and only within the caller's commission_payout data scope (app.commission_visible: all / own / downline).
--    SECURITY DEFINER (it must read associates past their RLS), set search_path = ''; anon has no execute grant. Also used for the associate search
--    of these lists (p_q), so the search works for the same roles.
-- 2. commission_totals: the totals by type are one SQL aggregate instead of pulling up to 50,000 commission rows into the app server and summing them in
--    JS. SECURITY INVOKER: it sums only the lines the caller may read under RLS, exactly like the list. The search goes through commission_earners.
--
-- LOCAL ONLY until pushed: the application falls back to the old paths while these functions are absent.

create function public.commission_earners(p_ids uuid[] default null, p_q text default null)
returns table (id uuid, full_name text, associate_code text)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.full_name, a.associate_code
  from public.associates a
  where auth.uid() is not null
    and app.has_permission('commission_payout', 'view')
    and (p_ids is null or a.id = any (p_ids))
    and (coalesce(p_q, '') = '' or a.full_name ilike '%' || p_q || '%' or a.associate_code ilike '%' || p_q || '%')
    and (
      exists (select 1 from public.commissions c where c.associate_id = a.id and app.commission_visible(c.associate_id))
      or exists (select 1 from public.commissions c where c.source_associate_id = a.id and app.commission_visible(c.associate_id))
      or exists (select 1 from public.payouts p where p.associate_id = a.id and app.commission_visible(p.associate_id))
    )
  order by a.full_name, a.id
  limit 1000
$$;

create function public.commission_totals(
  p_associate uuid default null, p_type text default null, p_status text default null,
  p_from date default null, p_to date default null, p_q text default null
) returns table (type text, amount numeric, lines bigint)
language sql stable security invoker set search_path = ''
as $$
  select c.type, coalesce(sum(c.amount), 0)::numeric(14,2), count(*)
  from public.commissions c
  where (p_associate is null or c.associate_id = p_associate)
    and (p_type is null or c.type = p_type)
    and (p_status is null or c.status = p_status)
    and (p_from is null or c.created_at >= (p_from::timestamp at time zone 'Asia/Kolkata'))
    and (p_to is null or c.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata'))
    and (coalesce(p_q, '') = '' or c.associate_id in (select e.id from public.commission_earners(null, p_q) e))
  group by c.type
$$;

revoke all on function public.commission_earners(uuid[], text) from public, anon;
grant execute on function public.commission_earners(uuid[], text) to authenticated;
revoke all on function public.commission_totals(uuid, text, text, date, date, text) from public, anon;
grant execute on function public.commission_totals(uuid, text, text, date, date, text) to authenticated;
