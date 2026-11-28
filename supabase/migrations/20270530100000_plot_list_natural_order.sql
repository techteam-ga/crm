-- Stream E (performance): the plot list (P05) sorts, filters and pages IN SQL instead of loading up to 5,000 rows and sorting in JS.
-- The natural plot-number order the UI already used (Intl.Collator "en", numeric, base sensitivity: "2" < "10", "A-2" < "A-10", case-insensitive)
-- is expressed as a sort key: every run of digits is left-padded to 30 characters (leading zeros dropped) and every other run is lower-cased,
-- compared byte-wise (collation "C"). Ties fall back to the plot id, exactly as the stable JS sort over an id-ordered fetch did.
-- No table change, no stored value, no new rule. The view is security_invoker, so plot visibility stays the caller's own RLS on public.plots.
-- LOCAL ONLY: not pushed to hosted DEV.

create function app.plot_sort_key(p text) returns text
language sql immutable strict parallel safe set search_path = ''
as $$
  select coalesce(string_agg(
           case when t.m[1] ~ '^[0-9]' then lpad(coalesce(nullif(ltrim(t.m[1], '0'), ''), '0'), 30, '0')
                else lower(t.m[1]) end,
           '' order by t.ord), '') collate "C"
  from regexp_matches(p, '([0-9]+|[^0-9]+)', 'g') with ordinality as t(m, ord)
$$;
revoke all on function app.plot_sort_key(text) from public;
grant execute on function app.plot_sort_key(text) to authenticated, service_role;

create index plots_project_sort_key_idx on public.plots (project_id, (app.plot_sort_key(plot_no) collate "C"), id);

create view public.plot_list with (security_invoker = true) as
  select p.id, p.project_id, p.plot_no, p.size, p.area, p.rate, p.facing, p.is_corner, p.premium, p.status, p.created_at, p.updated_at,
         app.plot_sort_key(p.plot_no) collate "C" as plot_sort_key
  from public.plots p;

revoke all on public.plot_list from public, anon;
grant select on public.plot_list to authenticated;
