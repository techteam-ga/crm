-- SIGNATURE · Finance Phase 2 / G10 — BOOKING COMPLETION "Mark Registration Complete" (BRD P13 / FR-BKG-006, API POST /bookings/{id}/complete).
-- A booked booking becomes 'completed' (final) and its plot becomes 'sold' (plot transition booked -> sold, via 'completion', only inside the trusted function).
-- PLACEHOLDER – client to confirm: completion is allowed only when the outstanding amount is exactly 0 (finance.completion_requires_zero_outstanding = true).
-- With the setting false any booked booking may be completed. A booking whose price is unknown (outstanding NULL) cannot be completed while the setting is true.
-- Allowed to: holders of bookings.edit with the 'all' scope (BRD P13: "Mark Registration Complete (Edit)"). Audit row + booking row-change audit.
-- Nothing existing is edited: no existing booking changes status here.

insert into public.settings (key, value, category, description, is_placeholder) values
  ('finance.completion_requires_zero_outstanding', 'true'::jsonb, 'finance',
   'PLACEHOLDER – client to confirm. true = "Mark Registration Complete" needs outstanding = 0; false = any booked booking may be completed.', true)
on conflict (key) do nothing;
insert into app.audit_actions (action, description) values ('booking.completed', 'A booking was marked Registration Complete');

-- ---- bookings: the 'completed' status + columns ----------------------------------------------------------------------------------------------
alter table public.bookings drop constraint bookings_status_check;
alter table public.bookings add constraint bookings_status_check check (status in ('reserved', 'booked', 'released', 'cancelled', 'completed'));
alter table public.bookings drop constraint bookings_booked_at_check;
alter table public.bookings add constraint bookings_booked_at_check check (
  (status in ('booked', 'completed') and booked_at is not null) or (status in ('reserved', 'released') and booked_at is null) or status = 'cancelled');
alter table public.bookings add column completed_at timestamptz;
alter table public.bookings add column completed_by uuid references public.users (id) on delete restrict;
alter table public.bookings add constraint bookings_completed_check check ((status = 'completed') = (completed_at is not null) and (completed_at is null) = (completed_by is null));
-- a completed booking still holds its plot: one active booking per plot
drop index public.bookings_one_active_per_plot;
create unique index bookings_one_active_per_plot on public.bookings (plot_id) where status in ('reserved', 'booked', 'completed');

create or replace function app.bookings_guard() returns trigger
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
  if old.status in ('cancelled', 'completed') and (to_jsonb(new) - 'updated_at' - 'updated_by') is distinct from (to_jsonb(old) - 'updated_at' - 'updated_by') then
    raise exception 'SIGNATURE_INVALID: a % booking cannot be changed', old.status using errcode = '22023';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'reserved' and new.status in ('booked', 'released') then
      null;
    elsif old.status in ('reserved', 'booked') and new.status = 'cancelled'
          and coalesce(current_setting('app.booking_status_via', true), '') = 'cancellation' then
      null;
    elsif old.status = 'booked' and new.status = 'completed'
          and coalesce(current_setting('app.booking_status_via', true), '') = 'completion' then
      null;   -- ONLY inside the trusted completion function
    else
      raise exception 'SIGNATURE_INVALID: a booking cannot change from % to %', old.status, new.status using errcode = '22023';
    end if;
  end if;
  if old.status in ('booked', 'released', 'cancelled', 'completed') and (
       new.rate is distinct from old.rate or new.discount is distinct from old.discount
       or new.payment_plan is distinct from old.payment_plan) then
    raise exception 'SIGNATURE_INVALID: a confirmed or released booking cannot be edited' using errcode = '22023';
  end if;
  return new;
end;
$$;

insert into public.plot_status_transitions (from_status, to_status, via, srs_ref) values
  ('booked', 'sold', 'completion', 'FR-BKG-006 (Mark Registration Complete); PLACEHOLDER: plot becomes Sold');

-- ---- THE write path ----------------------------------------------------------------------------------------------------------------------------
create function public.rpc_complete_booking(p_booking_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  b       public.bookings;
  v_req   boolean;
  v_out   numeric;
  v_login text;
begin
  if v_actor is null or not app.has_permission('bookings', 'edit') or coalesce(app.data_scope('bookings'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to complete bookings' using errcode = '42501';
  end if;
  select * into b from public.bookings x where x.id = p_booking_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if b.status = 'completed' then
    return jsonb_build_object('id', b.id, 'replayed', true);
  end if;
  if b.status <> 'booked' then
    raise exception 'SIGNATURE_CONFLICT: only a confirmed (booked) booking can be completed; this one is %', b.status using errcode = '55000';
  end if;
  if exists (select 1 from public.cancellation_cases c where c.booking_id = b.id and c.state in ('awaiting_approval', 'on_hold', 'approved')) then
    raise exception 'SIGNATURE_CONFLICT: a cancellation case is open for this booking' using errcode = '55000';
  end if;
  select coalesce((select s.value = 'true'::jsonb from public.settings s where s.key = 'finance.completion_requires_zero_outstanding'), true) into v_req;
  if v_req then
    select app.booking_total_price(b.plot_id, b.rate, b.discount)
           - coalesce((select sum(p.amount) from public.payments p where p.booking_id = b.id and not app.payment_is_reversed(p.id)), 0)
           + coalesce((select sum(lp.amount) from public.late_penalties lp where lp.booking_id = b.id), 0)
      into v_out;
    if v_out is null then
      raise exception 'SIGNATURE_CONFLICT: the booking price is not set, so the outstanding amount is unknown' using errcode = '55000';
    end if;
    if v_out <> 0 then
      raise exception 'SIGNATURE_CONFLICT: the outstanding amount must be 0 before registration can be marked complete (outstanding: %)', v_out using errcode = '55000';
    end if;
  end if;

  perform set_config('app.booking_status_via', 'completion', true);
  update public.bookings set status = 'completed', completed_at = now(), completed_by = v_actor where id = b.id;
  perform set_config('app.booking_status_via', '', true);
  perform set_config('app.plot_status_via', 'completion', true);
  update public.plots set status = 'sold' where id = b.plot_id and status = 'booked';
  perform set_config('app.plot_status_via', '', true);

  select u.user_id::text into v_login from public.users u where u.id = v_actor;
  perform app.write_audit('booking.completed', v_actor, v_login, 'success', 'bookings', b.id::text, jsonb_build_object('plot_id', b.plot_id), null, null);
  return jsonb_build_object('id', b.id, 'replayed', false);
end;
$$;
revoke all on function public.rpc_complete_booking(uuid) from public;
grant execute on function public.rpc_complete_booking(uuid) to authenticated;
