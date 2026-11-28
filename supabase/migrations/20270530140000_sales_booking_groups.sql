-- Stream E (performance): Sales Tracking (FR-SLS-001) aggregates confirmed bookings IN SQL per (associate, project) instead of pulling every
-- booking row (a silent 10,000-row limit that PostgREST max_rows actually cut at 1,000). The grouping by individual / team / rank / project is
-- still done by the app over these small groups, unchanged. Same rule as before: status = 'booked' (CD-18 placeholder); value =
-- greatest(0, rate - discount) (CD-2, units undefined); booked_at in [p_from, p_to); the plot join is inner (a booking whose plot the caller
-- cannot read is not counted, like plots!inner). SECURITY INVOKER: the caller's RLS on bookings / plots / projects decides what is counted.
-- LOCAL ONLY: not pushed to hosted DEV.

create function public.sales_booking_groups(
  p_from timestamptz default null, p_to timestamptz default null, p_project uuid default null
) returns table (associate_id uuid, project_id uuid, project_name text, sale_count bigint, sale_value numeric)
language sql stable security invoker set search_path = ''
as $$
  select b.associate_id, pl.project_id, max(pr.name), count(*),
         sum(greatest(0, coalesce(b.rate, 0) - coalesce(b.discount, 0)))
  from public.bookings b
  join public.plots pl on pl.id = b.plot_id
  left join public.projects pr on pr.id = pl.project_id
  where b.status = 'booked'
    and (p_from is null or b.booked_at >= p_from)
    and (p_to is null or b.booked_at < p_to)
    and (p_project is null or pl.project_id = p_project)
  group by b.associate_id, pl.project_id
$$;
revoke all on function public.sales_booking_groups(timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.sales_booking_groups(timestamptz, timestamptz, uuid) to authenticated;
