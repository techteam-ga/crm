-- SIGNATURE · Week 2 / Milestone 7 — Plot reservations and bookings.
-- Refs: FR-BKG-001..004, 006, 007; SRS Table 20 (`bookings`), Table 9 (module "Bookings & Sales"), Table 14 P06/P11/P12/P13,
--       §14 (Bookings API: reserve / confirm / release / list), Figure 5 (booking workflow).
-- Scope boundary: NO payment, receipt, EMI schedule, refund, cancellation settlement, commission or associate objects are
-- created here (Weeks 3–4). `payment_plan` records only the CHOICE (EMI / Full Payment) required by FR-BKG-004.
-- Unresolved rules (reservation period, "required payment", rate/discount units, early release) are listed in
-- docs/WEEK_2_BOOKINGS.md and CLIENT_DECISIONS_REQUIRED.md; nothing is invented beyond a flagged PLACEHOLDER setting.

-- ---- bookings (Table 20: plot, customer, associate*, rate, discount, plan, status, reserved_until) ------------------
-- *associate: the associate/team tables do not exist before Week 4. We record the ACTING USER (created_by) only.
create table public.bookings (
  id              uuid primary key default gen_random_uuid(),
  plot_id         uuid not null references public.plots (id) on delete restrict,
  customer_id     uuid not null references public.customers (id) on delete restrict,
  -- reserved = holds the plot; booked = confirmed (plot Booked); released = an expired reservation given back.
  -- completed / cancelled belong to Week 3 (sale completion, cancellation + refund) and are added by that migration.
  status          text not null default 'reserved' check (status in ('reserved', 'booked', 'released')),
  -- FR-BKG-003: captured at booking, per plot and per customer. Units/basis are NOT defined by the SRS (amount vs %, per area
  -- vs total): stored exactly as entered, never combined into a derived price.
  rate            numeric(14,2) check (rate is null or rate >= 0),
  discount        numeric(14,2) check (discount is null or discount >= 0),
  -- FR-BKG-004
  payment_plan    text check (payment_plan is null or payment_plan in ('emi', 'full')),
  reserved_at     timestamptz not null default now(),
  reserved_until  timestamptz not null,
  booked_at       timestamptz,
  released_at     timestamptz,
  released_by     uuid references public.users (id) on delete restrict,
  created_by      uuid references public.users (id) on delete restrict,
  updated_by      uuid references public.users (id) on delete restrict,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (reserved_until > reserved_at),
  check ((status = 'booked') = (booked_at is not null)),
  check ((status = 'released') = (released_at is not null)),
  check (status <> 'booked' or (rate is not null and discount is not null and payment_plan is not null))
);
-- Database-level double-booking protection: a plot can have at most ONE active (reserved or booked) booking.
create unique index bookings_one_active_per_plot on public.bookings (plot_id) where status in ('reserved', 'booked');
create index bookings_plot_idx on public.bookings (plot_id, created_at desc);
create index bookings_customer_idx on public.bookings (customer_id);
create index bookings_status_idx on public.bookings (status, reserved_until);
create index bookings_created_by_idx on public.bookings (created_by);

-- Defence in depth (applies to every writer, including trusted functions): identity columns are immutable and only the two
-- legal status moves exist. Everything else is refused.
create function app.bookings_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'reserved' then
      raise exception 'SIGNATURE_INVALID: a booking always starts as a reservation' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.plot_id is distinct from old.plot_id or new.customer_id is distinct from old.customer_id
     or new.reserved_at is distinct from old.reserved_at or new.reserved_until is distinct from old.reserved_until
     or new.created_by is distinct from old.created_by then
    raise exception 'SIGNATURE_INVALID: the plot, customer and reservation period of a booking cannot be changed' using errcode = '22023';
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'reserved' and new.status in ('booked', 'released')) then
    raise exception 'SIGNATURE_INVALID: a booking cannot change from % to %', old.status, new.status using errcode = '22023';
  end if;
  if old.status in ('booked', 'released') and (
       new.rate is distinct from old.rate or new.discount is distinct from old.discount
       or new.payment_plan is distinct from old.payment_plan) then
    raise exception 'SIGNATURE_INVALID: a confirmed or released booking cannot be edited' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger bookings_a_guard before insert or update on public.bookings for each row execute function app.bookings_guard();
create trigger bookings_touch before update on public.bookings for each row execute function app.touch_updated_at();
create trigger bookings_stamp before insert or update on public.bookings for each row execute function app.stamp_actor();
-- Audit via the established row-change convention: bookings.created / bookings.updated (status changes show before/after).
create trigger bookings_audit after insert or update on public.bookings
  for each row execute function app.audit_row_change('id');

-- ---- plot status: the booking path (the ONLY way to reach Reserved / Booked) ------------------------------
-- Rows are used by the trusted functions below, which set app.plot_status_via = 'booking' for their transaction.
-- Manual (UI/API) editing still has exactly Available <-> Blocked.
insert into public.plot_status_transitions (from_status, to_status, via, srs_ref) values
  ('available', 'reserved',  'booking', 'FR-BKG-001 (reserve)'),
  ('reserved',  'booked',    'booking', 'Figure 5 step 8 (Plot Status: Booked)'),
  ('reserved',  'available', 'booking', 'FR-BKG-002 (release an expired reservation)');

-- ---- reservation period: a flagged PLACEHOLDER (the SRS gives none) ---------------------------------------
insert into public.settings (key, value, category, description, is_placeholder) values
  ('bookings.reservation_hold_hours', '48'::jsonb, 'bookings',
   'PLACEHOLDER - AWAITING CLIENT CONFIRMATION. The SRS does not state how long a reservation holds a plot (reserved_until, FR-BKG-001/002). Not a confirmed business rule.', true)
on conflict (key) do nothing;

-- ---- visibility -------------------------------------------------------------------------------------------
-- 'all' sees every booking; 'own' = bookings the caller created (Advisor "Create + own") OR bookings of the customer record
-- linked to the caller's own login (Customer "Own (view)"); every other scope (incl. self_downline) FAILS CLOSED until the
-- associate hierarchy exists (Week 4).
create function app.booking_in_scope(p_created_by uuid, p_customer_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('bookings')
    when 'all' then true
    when 'own' then (p_created_by is not null and p_created_by = auth.uid())
                    or exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
    else false
  end
$$;

-- Can the caller see this plot / customer through their own permissions? (the trusted functions below bypass RLS, so the
-- same rules are re-applied explicitly)
create function app.can_see_plot() returns boolean
language sql stable security definer set search_path = ''
as $$ select app.has_permission('plots', 'view') and app.data_scope('plots') = 'all' $$;

create function app.can_see_customer(p_customer_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_permission('customers', 'view')
     and exists (select 1 from public.customers c where c.id = p_customer_id and app.row_in_scope('customers', c.user_id))
$$;

-- ---- trusted operations (SECURITY DEFINER; permission re-checked inside; locks plot FIRST, then booking) ------
create function public.rpc_reserve_plot(p_plot_id uuid, p_customer_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_hours  numeric;
  v_id     uuid;
begin
  if not app.has_permission('bookings', 'add') or coalesce(app.data_scope('bookings'), '') not in ('all', 'own') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to reserve plots' using errcode = '42501';
  end if;
  if not app.can_see_plot() then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to reserve plots' using errcode = '42501';
  end if;
  if not app.can_see_customer(p_customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: customer not found' using errcode = 'P0002';
  end if;

  select (s.value #>> '{}')::numeric into v_hours from public.settings s
   where s.key = 'bookings.reservation_hold_hours' and jsonb_typeof(s.value) = 'number' and (s.value #>> '{}')::numeric > 0;
  if v_hours is null then
    raise exception 'SIGNATURE_INVALID: the reservation period is not configured' using errcode = '22023';
  end if;

  select p.status into v_status from public.plots p where p.id = p_plot_id for update;   -- serialises competing reservations
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: plot not found' using errcode = 'P0002';
  end if;
  if v_status <> 'available' then
    raise exception 'SIGNATURE_CONFLICT: this plot is not available (it is %)', v_status using errcode = '55000';
  end if;

  perform set_config('app.plot_status_via', 'booking', true);
  update public.plots set status = 'reserved' where id = p_plot_id;
  perform set_config('app.plot_status_via', '', true);

  insert into public.bookings (plot_id, customer_id, reserved_until)
  values (p_plot_id, p_customer_id, now() + (v_hours * interval '1 hour'))
  returning id into v_id;
  return v_id;
end;
$$;

-- Convert a reservation into a booking (FR-BKG-003/004): rate, discount and payment plan are captured here.
create function public.rpc_confirm_booking(p_booking_id uuid, p_rate numeric, p_discount numeric, p_plan text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  b public.bookings;
  v_plot_status text;
begin
  if not app.has_permission('bookings', 'add') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to confirm bookings' using errcode = '42501';
  end if;
  select * into b from public.bookings x where x.id = p_booking_id;
  if not found or not app.booking_in_scope(b.created_by, b.customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if p_rate is null or p_rate < 0 or p_discount is null or p_discount < 0 then
    raise exception 'SIGNATURE_INVALID: rate and discount must be zero or more' using errcode = '22023';
  end if;
  if p_plan is null or p_plan not in ('emi', 'full') then
    raise exception 'SIGNATURE_INVALID: choose EMI or Full Payment' using errcode = '22023';
  end if;

  select p.status into v_plot_status from public.plots p where p.id = b.plot_id for update;   -- plot first, then booking
  select * into b from public.bookings x where x.id = p_booking_id for update;
  if b.status <> 'reserved' then
    raise exception 'SIGNATURE_CONFLICT: only a reservation can be converted to a booking (this one is %)', b.status using errcode = '55000';
  end if;
  if b.reserved_until <= now() then
    raise exception 'SIGNATURE_CONFLICT: this reservation has expired; release the plot and reserve it again' using errcode = '55000';
  end if;
  if v_plot_status <> 'reserved' then
    raise exception 'SIGNATURE_CONFLICT: the plot is no longer reserved' using errcode = '55000';
  end if;

  perform set_config('app.plot_status_via', 'booking', true);
  update public.plots set status = 'booked' where id = b.plot_id;
  perform set_config('app.plot_status_via', '', true);

  update public.bookings
     set status = 'booked', rate = p_rate, discount = p_discount, payment_plan = p_plan, booked_at = now()
   where id = p_booking_id;
end;
$$;

-- FR-BKG-002 / Table 14 P12 "Release Plot (Edit)": only an EXPIRED reservation can be released.
create function public.rpc_release_reservation(p_booking_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  b public.bookings;
begin
  if not app.has_permission('bookings', 'edit') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to release reservations' using errcode = '42501';
  end if;
  select * into b from public.bookings x where x.id = p_booking_id;
  if not found or not app.booking_in_scope(b.created_by, b.customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;

  perform 1 from public.plots p where p.id = b.plot_id for update;   -- plot first, then booking
  select * into b from public.bookings x where x.id = p_booking_id for update;
  if b.status <> 'reserved' then
    raise exception 'SIGNATURE_CONFLICT: only a reservation can be released (this one is %)', b.status using errcode = '55000';
  end if;
  if b.reserved_until > now() then
    raise exception 'SIGNATURE_CONFLICT: this reservation has not expired yet' using errcode = '55000';
  end if;

  perform set_config('app.plot_status_via', 'booking', true);
  update public.plots set status = 'available' where id = b.plot_id;
  perform set_config('app.plot_status_via', '', true);

  update public.bookings set status = 'released', released_at = now(), released_by = auth.uid() where id = p_booking_id;
end;
$$;

revoke all on function public.rpc_reserve_plot(uuid, uuid) from public;
revoke all on function public.rpc_confirm_booking(uuid, numeric, numeric, text) from public;
revoke all on function public.rpc_release_reservation(uuid) from public;
grant execute on function public.rpc_reserve_plot(uuid, uuid) to authenticated;
grant execute on function public.rpc_confirm_booking(uuid, numeric, numeric, text) to authenticated;
grant execute on function public.rpc_release_reservation(uuid) to authenticated;

-- ---- RLS (default deny) ---------------------------------------------------------------------------------
alter table public.bookings enable row level security;
create policy bookings_select on public.bookings for select to authenticated
  using (app.has_permission('bookings', 'view') and app.booking_in_scope(created_by, customer_id));
-- No INSERT / UPDATE / DELETE policy or privilege: bookings change ONLY through the three functions above.
grant select on public.bookings to authenticated;

-- The `bookings` permission module (Table 9 "Bookings & Sales") now ships. Role grants were seeded in Week 1.
update public.permission_modules set released = true where key = 'bookings';
