-- SIGNATURE · Week 4 / Milestone 4B-2 — SALES ATTRIBUTION (selling associate on bookings, introducing associate on customers, hierarchy-aware scope).
-- Refs: Table 20 (bookings: plot, customer, ASSOCIATE, …), FR-ROL-003 (own data vs downline data), Table 9 (Advisor: Bookings "Create + own",
--       Customer CRM "Own customers"), Table 12 (Advisor: My Customers · My Bookings), Fig. 6 (receipt carries the associate), CD-21 / Q-W4-17,18.
--
-- BUGS FIXED (found by the audit):
--   * An Advisor could see NO customers: "own" compared the customer's PORTAL login with the advisor. An Advisor now owns the customers that
--     carry his associate (introducing associate), created by him, or (scope self_downline) of his downline. The customer picker works again.
--   * An Advisor could not add a customer, so could not book. Property Advisor gets customers.add (own); the new customer is stamped with his associate.
--   * "Own" bookings were "created by me" only: a booking made by staff FOR an advisor was invisible to him. Bookings now carry the SELLING associate.
-- PLACEHOLDER DEFAULTS (client to confirm; see the open-items register): a booking made by an Advisor carries his own associate; staff choose the seller
--   (optional: no seller = company sale, no commission); self_downline = own + downline; an Advisor login that is not linked to an associate cannot book.
-- Existing rows keep associate_id NULL (company / legacy sale).

alter table public.bookings  add column associate_id uuid references public.associates (id) on delete restrict;
alter table public.customers add column associate_id uuid references public.associates (id) on delete restrict;
create index bookings_associate_idx  on public.bookings  (associate_id) where associate_id is not null;
create index customers_associate_idx on public.customers (associate_id) where associate_id is not null;

-- ---- visibility -----------------------------------------------------------------------------------------------------------------------------
create function app.customer_visible(p_user_id uuid, p_associate_id uuid, p_created_by uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('customers')
    when 'all' then true
    when 'own' then (p_user_id is not null and p_user_id = auth.uid())
                    or (p_associate_id is not null and p_associate_id = app.current_associate_id())
                    or (p_created_by is not null and p_created_by = auth.uid())
    when 'self_downline' then (p_user_id is not null and p_user_id = auth.uid())
                    or app.associate_in_downline(p_associate_id)
                    or (p_created_by is not null and p_created_by = auth.uid())
    else false
  end
$$;

create function app.booking_in_scope(p_created_by uuid, p_customer_id uuid, p_associate_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('bookings')
    when 'all' then true
    when 'own' then (p_created_by is not null and p_created_by = auth.uid())
                    or (p_associate_id is not null and p_associate_id = app.current_associate_id())
                    or exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
    when 'self_downline' then (p_created_by is not null and p_created_by = auth.uid())
                    or app.associate_in_downline(p_associate_id)
                    or exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
    else false
  end
$$;

-- Every existing function that tested `app.booking_in_scope(b.created_by, b.customer_id)` is re-created with the 3-argument form (mechanical, same text
-- otherwise), so payments, receipts, EMI, gateway and refund reads follow the same associate scope as the booking itself.
do $$
declare
  r   record;
  def text;
begin
  for r in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'app') and p.prosrc like '%app.booking_in_scope(b.created_by, b.customer_id)%'
  loop
    def := replace(pg_get_functiondef(r.oid), 'app.booking_in_scope(b.created_by, b.customer_id)',
                   'app.booking_in_scope(b.created_by, b.customer_id, b.associate_id)');
    execute def;
  end loop;
end $$;

drop policy bookings_select on public.bookings;
create policy bookings_select on public.bookings for select to authenticated
  using (app.has_permission('bookings', 'view') and app.booking_in_scope(created_by, customer_id, associate_id));
drop function app.booking_in_scope(uuid, uuid);

create or replace function app.can_see_customer(p_customer_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_permission('customers', 'view')
     and exists (select 1 from public.customers c where c.id = p_customer_id and app.customer_visible(c.user_id, c.associate_id, c.created_by))
$$;

-- ---- customer policies --------------------------------------------------------------------------------------------------------------------
drop policy customers_select on public.customers;
drop policy customers_insert on public.customers;
drop policy customers_update on public.customers;
create policy customers_select on public.customers for select to authenticated
  using (app.has_permission('customers', 'view') and app.customer_visible(user_id, associate_id, created_by));
create policy customers_insert on public.customers for insert to authenticated
  with check (
    app.has_permission('customers', 'add')
    and (app.data_scope('customers') = 'all'
         or (app.data_scope('customers') in ('own', 'self_downline') and associate_id is not null and associate_id = app.current_associate_id())));
create policy customers_update on public.customers for update to authenticated
  using (app.has_permission('customers', 'edit') and app.customer_visible(user_id, associate_id, created_by))
  with check (app.has_permission('customers', 'edit') and app.customer_visible(user_id, associate_id, created_by));

-- A customer added by an Advisor is stamped with his associate (before the policy check); the owner can change it only with scope 'all'.
create function app.customers_associate_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_a public.associates;
begin
  if tg_op = 'INSERT' and new.associate_id is null and coalesce(app.data_scope('customers'), '') in ('own', 'self_downline') then
    new.associate_id := app.current_associate_id();
  end if;
  if tg_op = 'UPDATE' and new.associate_id is distinct from old.associate_id
     and auth.uid() is not null and coalesce(app.data_scope('customers'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: only staff with full customer access can change the introducing associate' using errcode = '42501';
  end if;
  if new.associate_id is not null and (tg_op = 'INSERT' or new.associate_id is distinct from old.associate_id) then
    select * into v_a from public.associates a where a.id = new.associate_id;
    if not found or v_a.approval_status <> 'approved' or v_a.status <> 'active' then
      raise exception 'SIGNATURE_INVALID: choose an active associate' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
create trigger customers_associate_guard before insert or update on public.customers
  for each row execute function app.customers_associate_guard();

-- ---- booking write paths ---------------------------------------------------------------------------------------------------------------------
drop function public.rpc_reserve_plot(uuid, uuid);
create function public.rpc_reserve_plot(p_plot_id uuid, p_customer_id uuid, p_associate_id uuid default null) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_hours  numeric;
  v_id     uuid;
  v_scope  text := coalesce(app.data_scope('bookings'), '');
  v_assoc  uuid;
begin
  if not app.has_permission('bookings', 'add') or v_scope not in ('all', 'own', 'self_downline') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to reserve plots' using errcode = '42501';
  end if;
  if not app.can_see_plot() then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to reserve plots' using errcode = '42501';
  end if;
  if not app.can_see_customer(p_customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: customer not found' using errcode = 'P0002';
  end if;

  if v_scope = 'all' then
    v_assoc := p_associate_id;                         -- staff choose the seller; NULL = company sale
  else
    v_assoc := app.current_associate_id();              -- an Advisor always sells as himself
    if v_assoc is null then
      raise exception 'SIGNATURE_FORBIDDEN: your login is not linked to an associate profile, so it cannot book plots' using errcode = '42501';
    end if;
    if p_associate_id is not null and p_associate_id <> v_assoc then
      raise exception 'SIGNATURE_FORBIDDEN: you can only book as yourself' using errcode = '42501';
    end if;
  end if;
  if v_assoc is not null and not exists (
       select 1 from public.associates a where a.id = v_assoc and a.approval_status = 'approved' and a.status = 'active') then
    raise exception 'SIGNATURE_INVALID: choose an active associate' using errcode = '22023';
  end if;

  select (s.value #>> '{}')::numeric into v_hours from public.settings s
   where s.key = 'bookings.reservation_hold_hours' and jsonb_typeof(s.value) = 'number' and (s.value #>> '{}')::numeric > 0;
  if v_hours is null then
    raise exception 'SIGNATURE_INVALID: the reservation period is not configured' using errcode = '22023';
  end if;

  select p.status into v_status from public.plots p where p.id = p_plot_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: plot not found' using errcode = 'P0002';
  end if;
  if v_status <> 'available' then
    raise exception 'SIGNATURE_CONFLICT: this plot is not available (it is %)', v_status using errcode = '55000';
  end if;

  perform set_config('app.plot_status_via', 'booking', true);
  update public.plots set status = 'reserved' where id = p_plot_id;
  perform set_config('app.plot_status_via', '', true);

  insert into public.bookings (plot_id, customer_id, associate_id, reserved_until)
  values (p_plot_id, p_customer_id, v_assoc, now() + (v_hours * interval '1 hour'))
  returning id into v_id;
  return v_id;
end;
$$;

-- Staff can set / change the selling associate while the booking is live (reserved or booked). 4E locks it once commission exists.
create function public.rpc_set_booking_associate(p_booking_id uuid, p_associate_id uuid) returns jsonb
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
  if p_associate_id is not null and not exists (
       select 1 from public.associates a where a.id = p_associate_id and a.approval_status = 'approved' and a.status = 'active') then
    raise exception 'SIGNATURE_INVALID: choose an active associate' using errcode = '22023';
  end if;
  if b.associate_id is not distinct from p_associate_id then
    return jsonb_build_object('id', p_booking_id, 'changed', false);
  end if;
  update public.bookings set associate_id = p_associate_id where id = p_booking_id;
  return jsonb_build_object('id', p_booking_id, 'changed', true);
end;
$$;

-- Booking confirmation / release must follow the same scope (they test booking_in_scope with the booking row; rewritten above by the DO block when they
-- used `b.` — these two used the 2-argument form with the local variable `b`, which the DO block covered).

-- ---- receipts: the Fig. 6 "associate" field is now filled (new receipts only; stored snapshots are immutable) -----------------------------------
do $$
declare def text;
begin
  select pg_get_functiondef('app.build_receipt_snapshot(uuid)'::regprocedure) into def;
  execute replace(def, '''associate'', null,',
    '''associate'', (select a.full_name from public.associates a where a.id = b.associate_id),');
end $$;

-- ---- Table 9 default: an Advisor may add (own) customers (needed to book; the Super Admin can still change it) --------------------------------------
update public.role_permissions rp set can_add = true
 where rp.module_key = 'customers' and rp.can_add = false
   and rp.role_id = (select r.id from public.roles r where r.name = 'Property Advisor' and not r.is_system);

revoke all on function app.customer_visible(uuid, uuid, uuid) from public;
revoke all on function app.booking_in_scope(uuid, uuid, uuid) from public;
revoke all on function app.customers_associate_guard() from public;
grant execute on function app.customer_visible(uuid, uuid, uuid) to authenticated, service_role;
grant execute on function app.booking_in_scope(uuid, uuid, uuid) to authenticated, service_role;
revoke all on function public.rpc_reserve_plot(uuid, uuid, uuid) from public;
revoke all on function public.rpc_set_booking_associate(uuid, uuid) from public;
grant execute on function public.rpc_reserve_plot(uuid, uuid, uuid) to authenticated;
grant execute on function public.rpc_set_booking_associate(uuid, uuid) to authenticated;
