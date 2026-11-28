-- Stream E (performance): the EMI list (P16) due-date filter runs IN SQL with paging instead of loading every unpaid instalment and every EMI row
-- (two 5,000-row pulls) and intersecting them in JS. Same rule as before: a booking matches when it has at least one instalment that is not
-- fully paid (remaining_amount > 0) with a due date inside the range. The other filters, the order and the page are applied by PostgREST on the
-- returned rows exactly as on booking_emi_list. SECURITY INVOKER: both views are security_invoker, so the caller's RLS decides what is visible.
-- LOCAL ONLY: not pushed to hosted DEV.

create function public.emi_list_due(p_due_from date default null, p_due_to date default null)
returns setof public.booking_emi_list
language sql stable security invoker set search_path = ''
as $$
  select l.*
  from public.booking_emi_list l
  where exists (
    select 1 from public.emi_instalment_state s
    where s.booking_id = l.booking_id
      and s.remaining_amount > 0
      and (p_due_from is null or s.due_date >= p_due_from)
      and (p_due_to is null or s.due_date <= p_due_to)
  )
$$;
revoke all on function public.emi_list_due(date, date) from public, anon;
grant execute on function public.emi_list_due(date, date) to authenticated;
