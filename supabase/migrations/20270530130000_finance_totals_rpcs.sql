-- Stream E (performance): filtered totals are SQL aggregates instead of pulling up to 5,000 rows per total into the app server and summing in JS.
-- Each function takes exactly the filters its list / report already applies and reproduces the old JS sum (numeric(14,2) is exact in SQL, so
-- the old integer-paise rounding is unnecessary). No new rule, no stored value.
-- Every function is SECURITY INVOKER (set search_path = ''): it reads only what the CALLER may read under RLS on the underlying tables /
-- security_invoker views, exactly like the list it totals. Nothing here bypasses RLS. anon has no execute grant.
-- LOCAL ONLY: not pushed to hosted DEV.

-- Payments list total (src/server/services/payments.ts paymentFilter). The inner joins mirror the PostgREST !inner embeds of the list
-- (customers!inner, bookings!inner(plots!inner)), so a payment whose customer / booking / plot the caller cannot read is not summed.
create function public.payments_filtered_total(
  p_q text default null, p_project uuid default null, p_mode uuid default null, p_type uuid default null,
  p_from date default null, p_to date default null
) returns numeric
language sql stable security invoker set search_path = ''
as $$
  select coalesce(sum(p.amount), 0)::numeric(14,2)
  from public.payments p
  join public.customers c on c.id = p.customer_id
  join public.bookings b on b.id = p.booking_id
  join public.plots pl on pl.id = b.plot_id
  where (coalesce(p_q, '') = '' or c.name ilike '%' || p_q || '%')
    and (p_project is null or pl.project_id = p_project)
    and (p_mode is null or p.payment_mode_id = p_mode)
    and (p_type is null or p.payment_type_id = p_type)
    and (p_from is null or p.payment_date >= p_from)
    and (p_to is null or p.payment_date <= p_to)
$$;

-- Outstanding & Overdue page totals (src/server/services/outstanding.ts filtered()). p_state: 'overdue' | 'all' | anything else = still owes.
create function public.outstanding_totals(
  p_q text default null, p_project uuid default null, p_from date default null, p_to date default null, p_state text default null
) returns table (bookings bigint, outstanding numeric, overdue_bookings bigint, overdue_amount numeric, price_not_set bigint)
language sql stable security invoker set search_path = ''
as $$
  select count(*),
         coalesce(sum(o.outstanding), 0),
         count(*) filter (where o.is_overdue),
         coalesce(sum(o.overdue_amount), 0),
         count(*) filter (where o.total_price is null)
  from public.booking_outstanding o
  where (p_project is null or o.project_id = p_project)
    and (coalesce(p_q, '') = '' or o.customer_name ilike '%' || p_q || '%')
    and (p_from is null or o.next_due_date >= p_from)
    and (p_to is null or o.next_due_date <= p_to)
    and (case when p_state = 'overdue' then o.is_overdue
              when p_state = 'all' then true
              else o.outstanding > 0 end)
$$;

-- Reports > Outstanding summary (src/server/services/reports.ts outstandingFilter). The customer search matches customers the caller can read.
-- p_status: 'overdue' | 'open' | 'closed' | 'no_price' | null (all).
create function public.report_outstanding_summary(p_q text default null, p_project uuid default null, p_status text default null)
returns table (bookings bigint, total_price numeric, total_paid numeric, outstanding numeric, overdue_amount numeric)
language sql stable security invoker set search_path = ''
as $$
  select count(*),
         coalesce(sum(o.total_price), 0),
         coalesce(sum(o.total_paid), 0),
         coalesce(sum(o.outstanding), 0),
         coalesce(sum(o.overdue_amount), 0)
  from public.booking_outstanding o
  where (p_project is null or o.project_id = p_project)
    and (coalesce(p_q, '') = '' or exists (select 1 from public.customers c where c.id = o.customer_id and c.name ilike '%' || p_q || '%'))
    and (p_status is null
         or (p_status = 'overdue' and o.is_overdue)
         or (p_status = 'open' and o.outstanding > 0)
         or (p_status = 'closed' and o.outstanding is not null and o.outstanding <= 0)
         or (p_status = 'no_price' and o.total_price is null)
         or p_status not in ('overdue', 'open', 'closed', 'no_price'))
$$;

-- Payments collected per project (Reports > Accounts / Sales & Inventory). Mirrors payments -> bookings!inner -> plots!inner, projects left.
create function public.report_collected_by_project(p_project uuid default null, p_from date default null, p_to date default null)
returns table (project_id uuid, project_name text, collected numeric)
language sql stable security invoker set search_path = ''
as $$
  select pl.project_id, max(pr.name), sum(p.amount)
  from public.payments p
  join public.bookings b on b.id = p.booking_id
  join public.plots pl on pl.id = b.plot_id
  left join public.projects pr on pr.id = pl.project_id
  where (p_project is null or pl.project_id = p_project)
    and (p_from is null or p.payment_date >= p_from)
    and (p_to is null or p.payment_date <= p_to)
  group by pl.project_id
$$;

-- Refunds paid per project (Reports > Accounts): refund_payments joined to the cancellation cases the caller can see; cases without a project
-- are not counted (as before).
create function public.report_refunded_by_project(p_project uuid default null, p_from date default null, p_to date default null)
returns table (project_id uuid, project_name text, refunded numeric)
language sql stable security invoker set search_path = ''
as $$
  select c.project_id, max(c.project_name), sum(r.amount)
  from public.refund_payments r
  join public.cancellation_case_list c on c.id = r.case_id
  where c.project_id is not null
    and (p_project is null or c.project_id = p_project)
    and (p_from is null or r.paid_on >= p_from)
    and (p_to is null or r.paid_on <= p_to)
  group by c.project_id
$$;

-- Project expenses per project (Reports > Accounts). Date range on created_at: from = start of day, to = 23:59:59.999 UTC (as before).
create function public.report_expenses_by_project(p_project uuid default null, p_from date default null, p_to date default null)
returns table (project_id uuid, project_name text, expenses numeric)
language sql stable security invoker set search_path = ''
as $$
  select e.project_id, max(pr.name), sum(e.amount)
  from public.project_expenses e
  left join public.projects pr on pr.id = e.project_id
  where (p_project is null or e.project_id = p_project)
    and (p_from is null or e.created_at >= p_from::timestamptz)
    and (p_to is null or e.created_at <= (p_to::text || 'T23:59:59.999Z')::timestamptz)
  group by e.project_id
$$;

-- Reports > Payout summary per status (src/server/services/reports.ts payoutFilter). Associates join is inner, like associates!inner.
create function public.report_payout_summary(
  p_q text default null, p_status text default null, p_from date default null, p_to date default null
) returns table (status text, payouts bigint, total numeric)
language sql stable security invoker set search_path = ''
as $$
  select p.status, count(*), sum(p.total_amount)
  from public.payouts p
  join public.associates a on a.id = p.associate_id
  where (p_status is null or p.status = p_status)
    and (coalesce(p_q, '') = '' or a.full_name ilike '%' || p_q || '%')
    and (p_from is null or p.generated_at >= p_from::timestamptz)
    and (p_to is null or p.generated_at <= (p_to::text || 'T23:59:59.999Z')::timestamptz)
  group by p.status
  order by min(p.id::text)
$$;

revoke all on function public.payments_filtered_total(text, uuid, uuid, uuid, date, date) from public, anon;
revoke all on function public.outstanding_totals(text, uuid, date, date, text) from public, anon;
revoke all on function public.report_outstanding_summary(text, uuid, text) from public, anon;
revoke all on function public.report_collected_by_project(uuid, date, date) from public, anon;
revoke all on function public.report_refunded_by_project(uuid, date, date) from public, anon;
revoke all on function public.report_expenses_by_project(uuid, date, date) from public, anon;
revoke all on function public.report_payout_summary(text, text, date, date) from public, anon;
grant execute on function public.payments_filtered_total(text, uuid, uuid, uuid, date, date) to authenticated;
grant execute on function public.outstanding_totals(text, uuid, date, date, text) to authenticated;
grant execute on function public.report_outstanding_summary(text, uuid, text) to authenticated;
grant execute on function public.report_collected_by_project(uuid, date, date) to authenticated;
grant execute on function public.report_refunded_by_project(uuid, date, date) to authenticated;
grant execute on function public.report_expenses_by_project(uuid, date, date) to authenticated;
grant execute on function public.report_payout_summary(text, text, date, date) to authenticated;
