-- SIGNATURE · Finance Phase 2 / G9 — FULL-PAYMENT PLAN DUE RECORD (FR-ACC-004, BRD §9.6: outstanding must work for plan = 'full' too).
-- An EMI booking has an explicit instalment schedule (3C). A booking with the Full Payment plan had NO due record at all, so it could never appear as
-- overdue. This migration gives every booked Full Payment booking exactly ONE due record: a due DATE (its amount is the booking's total price, derived
-- elsewhere). PLACEHOLDER – client to confirm (CD-6 / CD-2): the due date = the confirmation date + finance.full_payment_due_days (default 30 days).
-- Nothing existing is edited: existing booked full-plan bookings are BACKFILLED with a due row from their own booked_at (additive).
-- The record is append-only (a trigger refuses update / delete); EMI health and colours never read it.

insert into public.settings (key, value, category, description, is_placeholder) values
  ('finance.full_payment_due_days', '30'::jsonb, 'finance',
   'PLACEHOLDER – client to confirm (CD-6, CD-2). Days after a Full Payment booking is confirmed by which the whole price is due. Used only to derive the due date shown on Outstanding & Overdue.', true)
on conflict (key) do nothing;

create table public.full_payment_dues (
  booking_id   uuid primary key references public.bookings (id) on delete restrict,
  customer_id  uuid not null references public.customers (id) on delete restrict,
  due_date     date not null,
  created_at   timestamptz not null default now()
);
create index full_payment_dues_due_idx on public.full_payment_dues (due_date);
create function app.full_payment_dues_no_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: a full-payment due record cannot be changed or removed' using errcode = '42501';
end;
$$;
create trigger full_payment_dues_no_change before update or delete on public.full_payment_dues for each row execute function app.full_payment_dues_no_change();
create trigger full_payment_dues_no_truncate before truncate on public.full_payment_dues for each statement execute function app.full_payment_dues_no_change();

-- Created in the SAME transaction as the booking confirmation (trigger: reserved -> booked with the full plan).
create function app.booking_creates_full_due() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_days integer;
begin
  if new.status = 'booked' and old.status is distinct from 'booked' and new.payment_plan = 'full' then
    select coalesce((s.value #>> '{}')::integer, 30) into v_days from public.settings s where s.key = 'finance.full_payment_due_days';
    insert into public.full_payment_dues (booking_id, customer_id, due_date)
    values (new.id, new.customer_id, (coalesce(new.booked_at, now()) at time zone 'Asia/Kolkata')::date + coalesce(v_days, 30))
    on conflict (booking_id) do nothing;
  end if;
  return null;
end;
$$;
create trigger bookings_full_due after update on public.bookings for each row execute function app.booking_creates_full_due();

-- backfill: booked full-plan bookings that exist today (their own booked_at; nothing else is touched)
insert into public.full_payment_dues (booking_id, customer_id, due_date)
select b.id, b.customer_id,
       (b.booked_at at time zone 'Asia/Kolkata')::date + coalesce((select (s.value #>> '{}')::integer from public.settings s where s.key = 'finance.full_payment_due_days'), 30)
from public.bookings b where b.status = 'booked' and b.payment_plan = 'full' and b.booked_at is not null
on conflict (booking_id) do nothing;

alter table public.full_payment_dues enable row level security;
create policy full_payment_dues_select on public.full_payment_dues for select to authenticated
  using (app.has_permission('accounts', 'view') and app.customer_in_accounts_scope(customer_id));
grant select on public.full_payment_dues to authenticated;
