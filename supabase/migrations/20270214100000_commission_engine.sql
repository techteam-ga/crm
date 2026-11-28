-- SIGNATURE · Week 4 / Milestones 4C + 4E — RANK RULES (Settings), COMMISSION ENGINE (direct, leadership, incentive), Commission Statement data.
-- Refs: Table 7 / Figure 1 (rank %, targets), FR-COM-001..007, FR-COM-009, FR-SET-001..003/006, FR-CAR-002, FR-PAY-004, Table 14 P29 / P30 / P37 / P38.
--
-- Everything the client sheet states is loaded as DATA (never in code) and stays editable by the Super Admin (Settings › Commission Rules / Promotion
-- Targets). Everything the client has NOT decided uses a PLACEHOLDER default stored in `settings` (is_placeholder = true) or a documented rule below:
--   * CD-2: the commission BASE is the booking net amount = rate − discount, treating `rate` as the total plot price and `discount` as an amount (units are
--           undefined in the SRS: PLACEHOLDER). Rounded half-up to 2 decimals (Q-W4-27).
--   * Q-W4-19: commission is generated when a booking is CONFIRMED (status booked) and the booking has a selling associate. A company sale (no associate)
--           generates nothing.
--   * OI-4 / Q-W4-20..24: leadership commission goes up the sponsor chain: an upline earns his OWN rank's leadership % only if his rank is strictly HIGHER than
--           the seller and than every closer upline already credited (so a missing rank is simply skipped; equal / lower ranks earn nothing); inactive uplines
--           earn nothing and do not block those above.
--   * OI-5: EBP / CBP direct % and the targets marked * stay NULL ("Needs a rule"): nothing is generated for a NULL % and nothing is invented.
--   * OI-7 / Q-W4-33,35: the ₹3,000 incentive is paid per eligible plot (a booked, not cancelled sale of the associate inside the current review window) once the
--           associate has reached the individual sales target of his rank (100%). Review windows are rolling from the rank-effective date.
--   * Q-W4-25: PAID commission is never reversed (FR-COM-006); an unpaid line of a cancelled booking is only FLAGGED for review.
-- Additive. Replaces rpc_confirm_booking / rpc_set_booking_associate (same signatures) to call the engine / protect attribution.

-- ---- settings (placeholders unless the sheet states them) ------------------------------------------------------------------------------------
insert into public.settings (key, value, category, description, is_placeholder) values
  ('commission.incentive_per_plot', '3000'::jsonb, 'commission',
   'Sheet note (30 Sep): ₹3,000 incentive per eligible plot when 100% of the individual sales target is achieved (FR-COM-009).', false),
  ('commission.incentive_achieve_percent', '100'::jsonb, 'commission',
   'Sheet note: share of the individual target that must be achieved for the incentive (100%).', false),
  ('commission.base_rule', '"net_amount"'::jsonb, 'commission',
   'PLACEHOLDER – client to confirm (CD-2): commission base = booking rate minus discount (rate read as total plot price, discount as an amount).', true),
  ('commission.trigger', '"booking_confirmed"'::jsonb, 'commission',
   'PLACEHOLDER – client to confirm (Q-W4-19): commission is generated when a booking is confirmed.', true),
  ('commission.active_associate_days', '90'::jsonb, 'career',
   'PLACEHOLDER – client to confirm (OI-7): an associate is "active" if he made at least one eligible sale in this many days.', true),
  ('commission.sponsor_investor_pct', '5'::jsonb, 'commission',
   'Client 30-Sep (FR-COM-010): a sponsor earns this % of an investor''s verified investment.', false)
on conflict (key) do nothing;

-- ---- rank_criteria (Table 7 / 8). Row N = what an associate AT rank N must meet to move to rank N+1 (the reading used by the SRS; OI-6). ----------
-- `approval_required` belongs to the TARGET rank: a promotion INTO this rank needs Management approval (FR-CAR-007: ZBM review, EBP, CBP).
create table public.rank_criteria (
  rank_id            uuid primary key references public.ranks (id) on delete restrict,
  sales_target       integer check (sales_target is null or sales_target > 0),          -- eligible plots in the review period; NULL = "*" set by the company
  achieve_percent    numeric(5,2) check (achieve_percent is null or achieve_percent between 1 and 100),
  team_required      integer check (team_required is null or team_required >= 0),       -- juniors one rank below to be developed
  active_required    integer check (active_required is null or active_required >= 0),   -- of which active
  eligible_required  integer check (eligible_required is null or eligible_required >= 0), -- juniors eligible for the next promotion
  approval_required  boolean not null default false,
  updated_by         uuid references public.users (id) on delete restrict,
  updated_at         timestamptz not null default now()
);
alter table public.rank_criteria enable row level security;
create policy rank_criteria_select on public.rank_criteria for select to authenticated using (app.is_active());
revoke all on public.rank_criteria from public, anon, authenticated;
grant select on public.rank_criteria to authenticated;
create trigger rank_criteria_audit after insert or update on public.rank_criteria for each row execute function app.audit_row_change('rank_id');


-- Loads the client's Commission Structure sheet (Table 7 / 8) as DATA, only where a value is still empty (idempotent). Called below for databases that already
-- hold the nine ranks (hosted DEV / production) and by the comprehensive seed. A fresh database gets its ranks from supabase/seed.sql AFTER the migrations,
-- which deliberately keeps the Week-1 baseline (empty values); run `select app.load_rank_sheet();` there to load the sheet.
create function app.load_rank_sheet() returns void
language plpgsql security definer set search_path = ''
as $fn$
begin
update public.ranks r set direct_pct = v.d, leadership_pct = v.l, review_period_months = v.m
from (values (1, 4.00::numeric, null::numeric, 6), (2, 6.00, 2.00, 6), (3, 7.00, 1.00, 6), (4, 8.00, 1.00, 6), (5, 8.50, 0.50, 6),
             (6, 8.75, 0.25, 6), (7, 9.00, 0.25, 6), (8, null, 0.25, 12), (9, null, 0.25, 12)) as v(lvl, d, l, m)
where r.level = v.lvl and r.direct_pct is null and r.leadership_pct is null and r.review_period_months is null;
insert into public.rank_criteria (rank_id, sales_target, achieve_percent, team_required, active_required, eligible_required, approval_required)
select r.id, v.t, v.a, v.tr, v.ar, v.er, v.ap
from public.ranks r
join (values (1, 10, 100.00, null::int, null::int, null::int, false),
             (2, 60, 60.00, 10, 8, 5, false),
             (3, null, 60.00, 5, 5, 5, false),
             (4, null, 60.00, 5, 5, 3, false),
             (5, null, 60.00, 3, 3, 3, false),
             (6, null, 60.00, 3, 3, 3, false),
             (7, null, 60.00, 3, null, null, true),
             (8, null, null, null, null, null, true),
             (9, null, null, null, null, null, true)) as v(lvl, t, a, tr, ar, er, ap) on v.lvl = r.level
on conflict (rank_id) do nothing;
end;
$fn$;
revoke all on function app.load_rank_sheet() from public;
grant execute on function app.load_rank_sheet() to service_role;
select app.load_rank_sheet();

-- ---- editing rules (Settings › Commission Rules P37 / Promotion Targets P38): Super Admin only ----------------------------------------------------
create function public.rpc_update_rank_rules(
  p_rank_id uuid, p_direct_pct numeric, p_leadership_pct numeric, p_review_months integer,
  p_sales_target integer, p_achieve_percent numeric, p_team_required integer, p_active_required integer, p_eligible_required integer
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_super_admin() then
    raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can change commission and promotion rules' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ranks r where r.id = p_rank_id) then
    raise exception 'SIGNATURE_NOT_FOUND: rank not found' using errcode = 'P0002';
  end if;
  if (p_direct_pct is not null and p_direct_pct not between 0 and 100) or (p_leadership_pct is not null and p_leadership_pct not between 0 and 100) then
    raise exception 'SIGNATURE_INVALID: a percentage must be between 0 and 100' using errcode = '22023';
  end if;
  if p_review_months is not null and p_review_months not between 1 and 120 then
    raise exception 'SIGNATURE_INVALID: the review period must be 1 to 120 months' using errcode = '22023';
  end if;
  if (p_sales_target is not null and p_sales_target < 1) or (p_team_required is not null and p_team_required < 0)
     or (p_active_required is not null and p_active_required < 0) or (p_eligible_required is not null and p_eligible_required < 0)
     or (p_achieve_percent is not null and p_achieve_percent not between 1 and 100) then
    raise exception 'SIGNATURE_INVALID: targets must be whole numbers above zero (counts zero or more); percent 1 to 100' using errcode = '22023';
  end if;
  update public.ranks set direct_pct = p_direct_pct, leadership_pct = p_leadership_pct, review_period_months = p_review_months where id = p_rank_id;
  insert into public.rank_criteria (rank_id, sales_target, achieve_percent, team_required, active_required, eligible_required, updated_by)
  values (p_rank_id, p_sales_target, p_achieve_percent, p_team_required, p_active_required, p_eligible_required, auth.uid())
  on conflict (rank_id) do update set sales_target = excluded.sales_target, achieve_percent = excluded.achieve_percent, team_required = excluded.team_required,
         active_required = excluded.active_required, eligible_required = excluded.eligible_required, updated_by = auth.uid(), updated_at = now();
  return jsonb_build_object('rankId', p_rank_id);
end;
$$;

-- Numeric commission / career settings (allow-list; Super Admin only). Updating clears the placeholder flag only if the caller says so.
create function public.rpc_update_commission_setting(p_key text, p_value numeric) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_super_admin() then
    raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can change commission settings' using errcode = '42501';
  end if;
  if p_key not in ('commission.incentive_per_plot', 'commission.incentive_achieve_percent', 'commission.active_associate_days',
                   'commission.sponsor_investor_pct', 'associates.sponsor_code_min_rank_level') then
    raise exception 'SIGNATURE_INVALID: this setting cannot be edited here' using errcode = '22023';
  end if;
  if p_value is null or p_value < 0 or (p_key in ('commission.incentive_achieve_percent', 'commission.sponsor_investor_pct') and p_value > 100)
     or (p_key = 'associates.sponsor_code_min_rank_level' and (p_value < 1 or p_value > 9 or p_value <> trunc(p_value)))
     or (p_key = 'commission.active_associate_days' and (p_value < 1 or p_value <> trunc(p_value))) then
    raise exception 'SIGNATURE_INVALID: enter a valid value for this setting' using errcode = '22023';
  end if;
  update public.settings set value = to_jsonb(p_value), updated_by = auth.uid() where key = p_key;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: setting not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('key', p_key);
end;
$$;

-- ---- commissions ------------------------------------------------------------------------------------------------------------------------------
create table public.commissions (
  id                    uuid primary key default gen_random_uuid(),
  booking_id            uuid references public.bookings (id) on delete restrict,
  associate_id          uuid not null references public.associates (id) on delete restrict,   -- who EARNS it
  source_associate_id   uuid references public.associates (id) on delete restrict,             -- the seller (leadership) / sponsored investor's sponsor
  type                  text not null check (type in ('direct', 'leadership', 'incentive', 'sponsor')),
  rank_id               uuid references public.ranks (id) on delete restrict,                  -- the earner's rank when generated
  pct                   numeric(6,3) check (pct is null or pct between 0 and 100),
  base                  numeric(14,2) check (base is null or base >= 0),
  amount                numeric(14,2) not null check (amount >= 0),
  status                text not null default 'generated' check (status in ('generated', 'in_payout', 'paid')),
  payout_id             uuid,                                                                   -- FK added with the payout tables (4F)
  investment_id         uuid,                                                                   -- FK added with the investor tables (4H)
  review                boolean not null default false,                                         -- unpaid line of a cancelled booking: look at it (Q-W4-25)
  review_note           text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check ((type in ('direct', 'leadership', 'incentive')) = (booking_id is not null)),
  check ((type = 'sponsor') = (investment_id is not null)),
  check (type in ('incentive', 'sponsor') or (pct is not null and base is not null))
);
create unique index commissions_booking_unique on public.commissions (booking_id, associate_id, type) where booking_id is not null;
create unique index commissions_investment_unique on public.commissions (investment_id) where investment_id is not null;
create index commissions_associate_idx on public.commissions (associate_id, created_at desc);
create index commissions_status_idx on public.commissions (status);

create function app.commissions_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: commission lines are never deleted' using errcode = '42501';
  end if;
  if new.booking_id is distinct from old.booking_id or new.associate_id is distinct from old.associate_id or new.type is distinct from old.type
     or new.pct is distinct from old.pct or new.base is distinct from old.base or new.amount is distinct from old.amount
     or new.source_associate_id is distinct from old.source_associate_id or new.rank_id is distinct from old.rank_id
     or new.investment_id is distinct from old.investment_id or new.created_at is distinct from old.created_at then
    raise exception 'SIGNATURE_INVALID: a generated commission line cannot be changed' using errcode = '42501';
  end if;
  if new.status is distinct from old.status
     and not ((old.status = 'generated' and new.status = 'in_payout') or (old.status = 'in_payout' and new.status in ('generated', 'paid'))) then
    raise exception 'SIGNATURE_INVALID: invalid commission status change' using errcode = '42501';
  end if;
  if old.status = 'paid' and (new.review is distinct from old.review or new.payout_id is distinct from old.payout_id) then
    raise exception 'SIGNATURE_INVALID: a paid commission line is never changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger commissions_guard before update or delete on public.commissions for each row execute function app.commissions_guard();
create function app.commissions_guard_truncate() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: commission lines are never deleted' using errcode = '42501';
end;
$$;
create trigger commissions_no_truncate before truncate on public.commissions for each statement execute function app.commissions_guard_truncate();
create trigger commissions_touch before update on public.commissions for each row execute function app.touch_updated_at();
create trigger commissions_audit after insert or update on public.commissions for each row execute function app.audit_row_change('id');

-- ---- helpers --------------------------------------------------------------------------------------------------------------------------------
create function app.setting_numeric(p_key text, p_default numeric) returns numeric
language sql stable security definer set search_path = ''
as $$ select coalesce((select (s.value #>> '{}')::numeric from public.settings s where s.key = p_key and jsonb_typeof(s.value) = 'number'), p_default) $$;

-- Eligible sale (OI-7 placeholder): a booking of the associate that is BOOKED (a cancelled booking no longer counts) with a confirmation date in the window.
create function app.associate_sales(p_associate uuid, p_from date, p_to date) returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer from public.bookings b
  where b.associate_id = p_associate and b.status = 'booked'
    and (b.booked_at at time zone 'Asia/Kolkata')::date between p_from and p_to
$$;

-- Current review window: rolling from the latest rank-effective date (or the joining date) in steps of the rank's review period (Q-W4-35 placeholder).
create function app.review_window(p_associate uuid, p_as_of date) returns table (w_start date, w_end date, months integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_start0 date;
  v_months integer;
  v_k      integer;
begin
  select coalesce((select (max(h.effective_at) at time zone 'Asia/Kolkata')::date from public.associate_rank_history h where h.associate_id = a.id), a.joining_date),
         r.review_period_months
    into v_start0, v_months
  from public.associates a join public.ranks r on r.id = a.rank_id where a.id = p_associate;
  if v_start0 is null or v_months is null then
    return;
  end if;
  v_k := greatest(0, ((extract(year from age(p_as_of, v_start0)) * 12 + extract(month from age(p_as_of, v_start0)))::integer) / v_months);
  w_start := (v_start0 + make_interval(months => v_k * v_months))::date;
  w_end := (w_start + make_interval(months => v_months))::date - 1;
  months := v_months;
  return next;
end;
$$;

-- Incentive (FR-COM-009): once the individual target of the associate's rank is reached inside the window, every eligible plot of the window earns the
-- incentive. Idempotent (one line per booking and associate).
create function app.evaluate_incentive(p_associate uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  a        public.associates;
  v_target integer;
  v_pct    numeric;
  v_amount numeric := app.setting_numeric('commission.incentive_per_plot', 3000);
  v_need   integer;
  w        record;
  n        integer := 0;
  b        record;
begin
  select * into a from public.associates x where x.id = p_associate;
  if not found or a.status <> 'active' or a.approval_status <> 'approved' then
    return 0;
  end if;
  select c.sales_target into v_target from public.rank_criteria c where c.rank_id = a.rank_id;
  v_pct := app.setting_numeric('commission.incentive_achieve_percent', 100);
  if v_target is null then
    return 0;                                            -- target marked * (not set by the company yet): nothing is invented
  end if;
  v_need := ceil(v_target * v_pct / 100.0)::integer;
  select * into w from app.review_window(p_associate, (now() at time zone 'Asia/Kolkata')::date);
  if w.w_start is null or app.associate_sales(p_associate, w.w_start, w.w_end) < v_need then
    return 0;
  end if;
  for b in select bk.id from public.bookings bk
           where bk.associate_id = p_associate and bk.status = 'booked'
             and (bk.booked_at at time zone 'Asia/Kolkata')::date between w.w_start and w.w_end loop
    insert into public.commissions (booking_id, associate_id, source_associate_id, type, rank_id, amount)
    values (b.id, p_associate, p_associate, 'incentive', a.rank_id, v_amount)
    on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Direct + leadership commission for ONE booking (called from the confirmation, same transaction). Idempotent.
create function app.generate_commission(p_booking_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  b      public.bookings;
  s      public.associates;
  sr     public.ranks;
  v_base numeric(14,2);
  v_max  integer;
  a      record;
begin
  select * into b from public.bookings x where x.id = p_booking_id;
  if not found or b.status <> 'booked' or b.associate_id is null or b.rate is null then
    return;                                                -- company sale / not confirmed: no commission
  end if;
  v_base := round(greatest(b.rate - coalesce(b.discount, 0), 0), 2);
  select * into s from public.associates x where x.id = b.associate_id;
  select * into sr from public.ranks r where r.id = s.rank_id;
  if sr.direct_pct is not null then
    insert into public.commissions (booking_id, associate_id, source_associate_id, type, rank_id, pct, base, amount)
    values (b.id, s.id, s.id, 'direct', sr.id, sr.direct_pct, v_base, round(v_base * sr.direct_pct / 100, 2))
    on conflict do nothing;
  end if;
  v_max := sr.level;
  for a in
    select an.id, an.status, an.rank_id, rk.level, rk.leadership_pct
    from public.associate_closure c
    join public.associates an on an.id = c.ancestor_id
    join public.ranks rk on rk.id = an.rank_id
    where c.descendant_id = s.id and c.depth > 0
    order by c.depth
  loop
    if a.status = 'active' and a.level > v_max and a.leadership_pct is not null then
      insert into public.commissions (booking_id, associate_id, source_associate_id, type, rank_id, pct, base, amount)
      values (b.id, a.id, s.id, 'leadership', a.rank_id, a.leadership_pct, v_base, round(v_base * a.leadership_pct / 100, 2))
      on conflict do nothing;
      v_max := a.level;
    end if;
  end loop;
  perform app.evaluate_incentive(s.id);
end;
$$;

-- Booking confirmation now generates the commission (same transaction: no half state).
do $$
declare
  def text;
  patched text;
begin
  select pg_get_functiondef('public.rpc_confirm_booking(uuid, numeric, numeric, text)'::regprocedure) into def;
  patched := regexp_replace(def, 'booked_at = now\(\)\s+where id = p_booking_id;', E'booked_at = now()
   where id = p_booking_id;
  perform app.generate_commission(p_booking_id);');
  if patched = def then
    raise exception 'rpc_confirm_booking changed shape: cannot add commission generation';
  end if;
  execute patched;
end $$;

-- Cancelled booking: UNPAID commission lines are flagged for review; paid lines are never touched (FR-COM-006).
create function app.flag_commission_on_cancel() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.commissions set review = true, review_note = 'Booking cancelled: check this unpaid line'
   where booking_id = new.id and status <> 'paid' and review = false;
  return null;
end;
$$;
create trigger bookings_commission_review after update of status on public.bookings
  for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled') execute function app.flag_commission_on_cancel();

-- Staff can reassign the seller only while no commission exists for the booking.
create or replace function public.rpc_set_booking_associate(p_booking_id uuid, p_associate_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare b public.bookings;
begin
  if auth.uid() is null or not app.has_permission('bookings', 'edit') or coalesce(app.data_scope('bookings'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to change the selling associate' using errcode = '42501';
  end if;
  select * into b from public.bookings x where x.id = p_booking_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if b.status not in ('reserved', 'booked') then
    raise exception 'SIGNATURE_CONFLICT: the selling associate can only be changed on a live booking' using errcode = '55000';
  end if;
  if exists (select 1 from public.commissions c where c.booking_id = p_booking_id) then
    raise exception 'SIGNATURE_CONFLICT: commission was already generated for this booking, so the selling associate is locked' using errcode = '55000';
  end if;
  if p_associate_id is not null and not exists (
       select 1 from public.associates a where a.id = p_associate_id and a.approval_status = 'approved' and a.status = 'active') then
    raise exception 'SIGNATURE_INVALID: choose an active associate' using errcode = '22023';
  end if;
  if b.associate_id is not distinct from p_associate_id then
    return jsonb_build_object('id', p_booking_id, 'changed', false);
  end if;
  update public.bookings set associate_id = p_associate_id where id = p_booking_id;
  -- a reassigned CONFIRMED booking earns its commission for the new seller at once
  perform app.generate_commission(p_booking_id);
  return jsonb_build_object('id', p_booking_id, 'changed', true);
end;
$$;

-- ---- RLS --------------------------------------------------------------------------------------------------------------------------------------
create function app.commission_visible(p_associate_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('commission_payout')
    when 'all' then true
    when 'own' then p_associate_id is not null and p_associate_id = app.current_associate_id()
    when 'self_downline' then app.associate_in_downline(p_associate_id)
    else false
  end
$$;
alter table public.commissions enable row level security;
create policy commissions_select on public.commissions for select to authenticated
  using (app.has_permission('commission_payout', 'view') and app.commission_visible(associate_id));
revoke all on public.commissions from public, anon, authenticated;
grant select on public.commissions to authenticated;

update public.permission_modules set released = true where key = 'commission_payout';

revoke all on function app.setting_numeric(text, numeric) from public;
revoke all on function app.associate_sales(uuid, date, date) from public;
revoke all on function app.review_window(uuid, date) from public;
revoke all on function app.evaluate_incentive(uuid) from public;
revoke all on function app.generate_commission(uuid) from public;
revoke all on function app.flag_commission_on_cancel() from public;
revoke all on function app.commissions_guard() from public;
revoke all on function app.commissions_guard_truncate() from public;
revoke all on function app.commission_visible(uuid) from public;
grant execute on function app.commission_visible(uuid) to authenticated, service_role;
grant execute on function app.setting_numeric(text, numeric) to authenticated, service_role;
revoke all on function public.rpc_update_rank_rules(uuid, numeric, numeric, integer, integer, numeric, integer, integer, integer) from public;
revoke all on function public.rpc_update_commission_setting(text, numeric) from public;
revoke all on function public.rpc_set_booking_associate(uuid, uuid) from public;
grant execute on function public.rpc_update_rank_rules(uuid, numeric, numeric, integer, integer, numeric, integer, integer, integer) to authenticated;
grant execute on function public.rpc_update_commission_setting(text, numeric) to authenticated;
grant execute on function public.rpc_set_booking_associate(uuid, uuid) to authenticated;
