-- Stream E (performance): Payments > Payment Collect filters, pages and totals IN SQL instead of loading up to 5,000 booking_outstanding rows,
-- looking up every customer's contact and slicing in JS.
--   booking_collect_list : booking_outstanding + the customer's phone / email + the collection status. The status rule is the one the UI
--                          already used (src/lib/payment-collect.ts collectStatusOf): price unknown -> price_not_set, then overdue, then
--                          outstanding <= 0 -> paid, then nothing paid -> unpaid, else partial. No new rule.
--   collect_summary()    : the KPI totals over every row matching the project / search filters (not the status filter, not the page),
--                          the same sums src/lib/payment-collect.ts summarize() made in JS.
-- Both are SECURITY INVOKER over security_invoker views: visibility stays the caller's RLS (booking_outstanding needs accounts.view).
-- LOCAL ONLY: not pushed to hosted DEV.

create view public.booking_collect_list with (security_invoker = true) as
  select o.booking_id, o.customer_id, o.customer_name, o.project_id, o.project_name, o.plot_no, o.payment_plan,
         o.total_price, o.total_paid, o.penalty_total, o.outstanding, o.next_due_date, o.is_overdue, o.overdue_amount,
         cu.phone as customer_phone, cu.email as customer_email,
         case when o.total_price is null then 'price_not_set'
              when o.is_overdue then 'overdue'
              when coalesce(o.outstanding, 0) <= 0 then 'paid'
              when o.total_paid <= 0 then 'unpaid'
              else 'partial' end as collect_status
  from public.booking_outstanding o
  left join public.customers cu on cu.id = o.customer_id;

revoke all on public.booking_collect_list from public, anon;
grant select on public.booking_collect_list to authenticated;

create function public.collect_summary(p_q text default null, p_project uuid default null)
returns table (
  bookings bigint, billed numeric, collected numeric, collected_priced numeric, remaining numeric, overdue numeric,
  n_overdue bigint, n_unpaid bigint, n_partial bigint, n_paid bigint, n_price_not_set bigint
)
language sql stable security invoker set search_path = ''
as $$
  select count(*),
         coalesce(sum(l.total_price + l.penalty_total) filter (where l.total_price is not null), 0),
         coalesce(sum(l.total_paid), 0),
         coalesce(sum(l.total_paid) filter (where l.total_price is not null), 0),
         coalesce(sum(greatest(l.outstanding, 0)) filter (where l.total_price is not null), 0),
         coalesce(sum(l.overdue_amount), 0),
         count(*) filter (where l.collect_status = 'overdue'),
         count(*) filter (where l.collect_status = 'unpaid'),
         count(*) filter (where l.collect_status = 'partial'),
         count(*) filter (where l.collect_status = 'paid'),
         count(*) filter (where l.collect_status = 'price_not_set')
  from public.booking_collect_list l
  where (p_project is null or l.project_id = p_project)
    and (coalesce(p_q, '') = '' or l.customer_name ilike '%' || p_q || '%' or l.plot_no ilike '%' || p_q || '%')
$$;
revoke all on function public.collect_summary(text, uuid) from public, anon;
grant execute on function public.collect_summary(text, uuid) to authenticated;
