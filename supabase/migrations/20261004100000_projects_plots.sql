-- SIGNATURE · Week 2 / Milestone 5 — Projects and plot inventory.
-- Refs: FR-PLT-001..007, SRS §14 (Projects & plots API), Table 20 (`projects`, `plots`), Table 9 (module "Plot Inventory & Layout"),
--       Table 14 P04..P07, Table 25 (plot statuses). Only SRS-supported fields are modelled (see docs/WEEK_2_PROJECTS_PLOTS.md for
--       every assumption and unresolved question). No booking / customer / payment objects are created here.

-- ---- projects (FR-PLT-004; Table 20: name, location) --------------------------------------------------
create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (name = btrim(name) and length(name) between 1 and 120),
  location    text check (location is null or (location = btrim(location) and length(location) between 1 and 200)),
  created_by  uuid references public.users (id) on delete restrict,
  updated_by  uuid references public.users (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- Integrity default (ASSUMPTION, see docs): the same name + location cannot be entered twice.
create unique index projects_name_location_idx
  on public.projects (lower(name), lower(coalesce(location, '')));

-- ---- plots (FR-PLT-001/002; Table 20: plot_no, size, area, rate, facing, is_corner, premium, status) ----
-- The SRS does not define units, whether `size` and `area` differ, rate basis, premium type (amount vs %), allowed
-- `facing` values, or which attributes are mandatory. They are therefore stored in the most neutral form and all
-- optional except plot_no / is_corner / status. NO commercial defaults are assumed.
create table public.plots (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete restrict,
  plot_no     text not null check (plot_no = btrim(plot_no) and length(plot_no) between 1 and 30),
  size        text check (size is null or (size = btrim(size) and length(size) between 1 and 40)),
  area        numeric(12,2) check (area is null or area > 0),
  rate        numeric(14,2) check (rate is null or rate >= 0),
  facing      text check (facing is null or (facing = btrim(facing) and length(facing) between 1 and 30)),
  is_corner   boolean not null default false,
  premium     numeric(14,2) check (premium is null or premium >= 0),
  status      text not null default 'available'
              check (status in ('available', 'reserved', 'booked', 'sold', 'blocked', 'cancelled')),
  created_by  uuid references public.users (id) on delete restrict,
  updated_by  uuid references public.users (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- A plot number is unique WITHIN its project (case-insensitive).
create unique index plots_project_plot_no_idx on public.plots (project_id, lower(plot_no));
create index plots_project_status_idx on public.plots (project_id, status);

-- ---- central plot-status rules ------------------------------------------------------------------------
-- One table is the single source of truth for which status changes are legal and WHO may trigger them ("via"):
--   manual  = an authorised user editing the plot (the only path available in Week 2)
-- Later milestones add rows for their own paths (e.g. 'booking' for reserve/book/release/cancel) in their own migration;
-- those paths must run inside trusted SECURITY DEFINER functions that set  app.plot_status_via  for the transaction.
-- Week 2 seeds ONLY what the SRS states: FR-PLT-006 (an authorised user can mark a plot Blocked; Blocked plots can be
-- made available again — Table 14 P05 "Block / Unblock").
create table public.plot_status_transitions (
  from_status  text not null check (from_status in ('available', 'reserved', 'booked', 'sold', 'blocked', 'cancelled')),
  to_status    text not null check (to_status in ('available', 'reserved', 'booked', 'sold', 'blocked', 'cancelled')),
  via          text not null check (via ~ '^[a-z][a-z_]*$'),
  srs_ref      text,
  primary key (from_status, to_status, via),
  check (from_status <> to_status)
);
insert into public.plot_status_transitions (from_status, to_status, via, srs_ref) values
  ('available', 'blocked',   'manual', 'FR-PLT-006'),
  ('blocked',   'available', 'manual', 'FR-PLT-006 (Table 14 P05 Block / Unblock)');

create function app.plots_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_via text := coalesce(nullif(current_setting('app.plot_status_via', true), ''), 'manual');
begin
  if tg_op = 'INSERT' then
    if new.status <> 'available' then
      raise exception 'SIGNATURE_INVALID: a new plot always starts as Available' using errcode = '22023';
    end if;
    return new;
  end if;

  if new.project_id is distinct from old.project_id then
    raise exception 'SIGNATURE_INVALID: a plot cannot be moved to another project' using errcode = '22023';
  end if;

  if new.status is distinct from old.status then
    if not exists (
      select 1 from public.plot_status_transitions t
      where t.from_status = old.status and t.to_status = new.status and t.via = v_via
    ) then
      raise exception 'SIGNATURE_INVALID: changing a plot from % to % is not allowed', old.status, new.status
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

create trigger plots_a_guard before insert or update on public.plots
  for each row execute function app.plots_guard();
create trigger plots_touch before update on public.plots for each row execute function app.touch_updated_at();
create trigger plots_stamp before insert or update on public.plots for each row execute function app.stamp_actor();
create trigger projects_touch before update on public.projects for each row execute function app.touch_updated_at();
create trigger projects_stamp before insert or update on public.projects for each row execute function app.stamp_actor();
-- Audit (resource.created / updated / deleted). Plots have NO delete path in Week 2 (no privilege), projects may be deleted
-- only while empty (FK restrict).
create trigger projects_audit after insert or update or delete on public.projects
  for each row execute function app.audit_row_change('id');
create trigger plots_audit after insert or update or delete on public.plots
  for each row execute function app.audit_row_change('id');

-- Per-project, per-status counts (project list "plot counts", status board). security_invoker => the caller's RLS applies.
create view public.project_plot_status_counts with (security_invoker = true) as
  select p.id as project_id, pl.status, count(pl.id)::integer as plot_count
  from public.projects p
  left join public.plots pl on pl.project_id = p.id
  group by p.id, pl.status;

-- ---- RLS (default deny) --------------------------------------------------------------------------------
alter table public.projects enable row level security;
alter table public.plots enable row level security;
alter table public.plot_status_transitions enable row level security;

-- Projects/plots are NOT owner-scoped. Access needs the `plots` module permission AND data scope 'all'; any narrower scope
-- ('own', 'self_downline') has no owner column to evaluate and therefore FAILS CLOSED (sees nothing). The associate hierarchy
-- is not evaluated here (Week 4).
create policy projects_select on public.projects for select to authenticated
  using (app.has_permission('plots', 'view') and app.data_scope('plots') = 'all');
create policy projects_insert on public.projects for insert to authenticated
  with check (app.has_permission('plots', 'add') and app.data_scope('plots') = 'all');
create policy projects_update on public.projects for update to authenticated
  using (app.has_permission('plots', 'edit') and app.data_scope('plots') = 'all')
  with check (app.has_permission('plots', 'edit') and app.data_scope('plots') = 'all');
create policy projects_delete on public.projects for delete to authenticated
  using (app.has_permission('plots', 'delete') and app.data_scope('plots') = 'all');

create policy plots_select on public.plots for select to authenticated
  using (app.has_permission('plots', 'view') and app.data_scope('plots') = 'all');
create policy plots_insert on public.plots for insert to authenticated
  with check (app.has_permission('plots', 'add') and app.data_scope('plots') = 'all');
create policy plots_update on public.plots for update to authenticated
  using (app.has_permission('plots', 'edit') and app.data_scope('plots') = 'all')
  with check (app.has_permission('plots', 'edit') and app.data_scope('plots') = 'all');
-- no DELETE policy / privilege on plots: inventory history is kept.

create policy plot_status_transitions_select on public.plot_status_transitions for select to authenticated
  using (app.is_active());

grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update on public.plots to authenticated;
grant select on public.plot_status_transitions to authenticated;
grant select on public.project_plot_status_counts to authenticated;

-- The `plots` permission module (Table 9 "Plot Inventory & Layout") now ships: it appears in the permission grid and menus.
update public.permission_modules set released = true where key = 'plots';
