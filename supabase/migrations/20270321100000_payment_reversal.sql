-- SIGNATURE · Finance Phase 2 / G8 — PAYMENT REVERSAL (SEC-13: "corrections by reversal entries", CD-11, BRD §9.5).
-- A recorded payment is never edited or deleted. A reversal is a NEW, append-only record that compensates it:
--   * public.payment_reversals  (one per payment; reason REQUIRED; who / when)
--   * one ledger entry of type 'payment_reversal' (a DEBIT; PLACEHOLDER convention, see CD-19) that cancels the payment's credit
--   * the original payment, its ledger credit and its receipt are untouched; the receipt is "marked" reversed by the link (receipt_id).
-- Effects that follow from the facts (no stored balance is changed): booking "total paid" is net of reversals, an EMI instalment funded by a
-- reversed payment becomes unpaid again (the EMI views / health ignore reversed allocations), and the cancellation refund basis is net.
-- PLACEHOLDER rules (client to confirm, CD-11): who may reverse = the explicit action payment.reverse (Accounts by default; Super Admin implicit);
-- gateway-sourced payments cannot be reversed here (a gateway refund is CD-17); a payment of a CANCELLED booking cannot be reversed (the refund flow
-- owns that money); a reversal is final (it cannot itself be reversed or undone).

-- ---- permission + audit registry -------------------------------------------------------------------------------------------------------------
insert into public.permission_actions (key, module_key, label, srs_refs)
select 'payment.reverse', m.key, 'Reverse a recorded payment', 'SEC-13, CD-11; PLACEHOLDER grant: Accounts (client to confirm)'
from public.permission_modules m where m.key = 'accounts'
on conflict (key) do nothing;
insert into public.role_action_grants (role_id, action_key)
select r.id, 'payment.reverse' from public.roles r
where r.name = 'Accounts' and exists (select 1 from public.permission_actions a where a.key = 'payment.reverse')
on conflict (role_id, action_key) do nothing;
insert into app.audit_actions (action, description) values ('payment.reversed', 'A recorded payment was reversed by a compensating entry');

-- ---- ledger extension -------------------------------------------------------------------------------------------------------------------------
insert into public.ledger_entry_types (entry_type, side, is_placeholder, description) values
  ('payment_reversal', 'debit', true,
   'PLACEHOLDER - AWAITING CLIENT CONFIRMATION (CD-19). A reversal cancels the credit of the payment it reverses, so it is a debit on the customer-account view.');
alter table public.ledger_entries drop constraint ledger_entries_source_type_check;
alter table public.ledger_entries add constraint ledger_entries_source_type_check check (source_type in ('payment', 'refund_payment', 'payment_reversal'));

-- ---- payment_reversals (append-only) ----------------------------------------------------------------------------------------------------------
create table public.payment_reversals (
  id           uuid primary key default gen_random_uuid(),
  payment_id   uuid not null unique,                         -- ONE reversal per payment (database level)
  booking_id   uuid not null,
  customer_id  uuid not null,
  amount       numeric(14,2) not null check (amount > 0),
  receipt_id   uuid references public.receipts (id) on delete restrict,   -- the receipt that is now marked reversed (if one was issued)
  reason       text not null check (reason = btrim(reason) and length(reason) between 3 and 500),
  reversed_by  uuid not null references public.users (id) on delete restrict,
  reversed_at  timestamptz not null default now(),
  foreign key (payment_id, booking_id, customer_id, amount) references public.payments (id, booking_id, customer_id, amount) on delete restrict
);
create index payment_reversals_booking_idx on public.payment_reversals (booking_id);
create index payment_reversals_customer_idx on public.payment_reversals (customer_id, reversed_at desc);

create trigger payment_reversals_no_change before update or delete on public.payment_reversals for each row execute function app.deny_financial_change();
create trigger payment_reversals_no_truncate before truncate on public.payment_reversals for each statement execute function app.deny_financial_change();
create trigger payment_reversals_audit after insert on public.payment_reversals for each row execute function app.audit_row_change('id');

create function app.reversal_requires_ledger() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.ledger_entries l where l.source_type = 'payment_reversal' and l.source_id = new.id and l.leg = 'main') then
    raise exception 'SIGNATURE_INVALID: a payment reversal must have its ledger entry' using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger payment_reversals_ledger_required after insert on public.payment_reversals
  deferrable initially deferred for each row execute function app.reversal_requires_ledger();

-- a gateway payment / a cancelled booking cannot be reversed here (database rule for every writer)
create function app.payment_reversals_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare p public.payments; b public.bookings;
begin
  select * into p from public.payments x where x.id = new.payment_id;
  if p.source <> 'manual' then
    raise exception 'SIGNATURE_CONFLICT: only manually recorded payments can be reversed here (an online payment needs a gateway refund)' using errcode = '55000';
  end if;
  select * into b from public.bookings x where x.id = p.booking_id;
  if b.status = 'cancelled' then
    raise exception 'SIGNATURE_CONFLICT: a payment of a cancelled booking is handled by the refund process and cannot be reversed' using errcode = '55000';
  end if;
  return new;
end;
$$;
create trigger payment_reversals_a_guard before insert on public.payment_reversals for each row execute function app.payment_reversals_guard();

-- ---- the ledger guard: a third source ---------------------------------------------------------------------------------------------------------
create or replace function app.ledger_matches_source() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.source_type = 'payment' then
    if new.entry_type in ('refund', 'payment_reversal') or not exists (
      select 1 from public.payments p
      where p.id = new.source_id and p.booking_id = new.booking_id and p.customer_id = new.customer_id and p.amount = new.amount
    ) then
      raise exception 'SIGNATURE_INVALID: a ledger entry must match its payment' using errcode = '22023';
    end if;
  elsif new.source_type = 'refund_payment' then
    if new.entry_type <> 'refund' or not exists (
      select 1 from public.refund_payments rp join public.cancellation_cases c on c.id = rp.case_id
      where rp.id = new.source_id and c.booking_id = new.booking_id and c.customer_id = new.customer_id and rp.amount = new.amount
    ) then
      raise exception 'SIGNATURE_INVALID: a ledger entry must match its refund payment' using errcode = '22023';
    end if;
  elsif new.source_type = 'payment_reversal' then
    if new.entry_type <> 'payment_reversal' or not exists (
      select 1 from public.payment_reversals r
      where r.id = new.source_id and r.booking_id = new.booking_id and r.customer_id = new.customer_id and r.amount = new.amount
    ) then
      raise exception 'SIGNATURE_INVALID: a ledger entry must match its payment reversal' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

-- ---- helper + net effects ---------------------------------------------------------------------------------------------------------------------
create function app.payment_is_reversed(p_payment_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.payment_reversals r where r.payment_id = p_payment_id) $$;
revoke all on function app.payment_is_reversed(uuid) from public;
grant execute on function app.payment_is_reversed(uuid) to authenticated, service_role;

-- paid "so far" is net of reversals (same columns as before; identical results while nothing is reversed)
create or replace view public.booking_payment_totals with (security_invoker = true) as
  select p.booking_id, count(*) filter (where r.id is null)::integer as payment_count,
         coalesce(sum(p.amount) filter (where r.id is null), 0)::numeric(14,2) as total_paid
  from public.payments p left join public.payment_reversals r on r.payment_id = p.id
  group by p.booking_id;

create or replace function app.booking_paid_basis(p_booking_id uuid)
returns table (paid_manual numeric, paid_gateway numeric, paid_total numeric, paid_count integer)
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(p.amount) filter (where p.source = 'manual'), 0)::numeric(14,2),
         coalesce(sum(p.amount) filter (where p.source = 'gateway'), 0)::numeric(14,2),
         coalesce(sum(p.amount), 0)::numeric(14,2),
         count(*)::integer
  from public.payments p
  where p.booking_id = p_booking_id and not exists (select 1 from public.payment_reversals r where r.payment_id = p.id)
$$;

-- EMI: an allocation of a reversed payment no longer pays its instalment (the allocation row itself is history and stays)
create or replace function app.emi_allocations_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  i public.emi_instalments;
  v_paid numeric(14,2);
  v_date date;
begin
  select * into i from public.emi_instalments e where e.id = new.instalment_id for update;
  select coalesce(sum(a.amount), 0) into v_paid from public.emi_allocations a
   where a.instalment_id = new.instalment_id and not app.payment_is_reversed(a.payment_id);
  if v_paid + new.amount > i.amount then
    raise exception 'SIGNATURE_INVALID: the payment exceeds the amount still due on this instalment' using errcode = '22023';
  end if;
  select p.payment_date into v_date from public.payments p where p.id = new.payment_id;
  new.payment_date := v_date;
  return new;
end;
$$;

create or replace view public.emi_instalment_state with (security_invoker = true) as
  select i.id, i.booking_id, i.customer_id, i.seq, i.due_date, i.amount,
         coalesce(a.paid, 0)::numeric(14,2) as paid_amount,
         (i.amount - coalesce(a.paid, 0))::numeric(14,2) as remaining_amount,
         case when coalesce(a.paid, 0) >= i.amount then 'paid'
              when app.booking_is_cancelled(i.booking_id) then 'closed'
              when i.due_date < app.today_ist() then 'overdue'
              when coalesce(a.paid, 0) > 0 then 'partial'
              else 'pending' end as status,
         (coalesce(a.paid, 0) < i.amount and i.due_date < app.today_ist() and not app.booking_is_cancelled(i.booking_id)) as is_missed,
         (coalesce(a.paid, 0) >= i.amount and a.last_paid <= i.due_date) as paid_on_time,
         app.booking_is_cancelled(i.booking_id) as is_closed
  from public.emi_instalments i
  left join (select instalment_id, sum(amount) as paid, max(payment_date) as last_paid
             from public.emi_allocations where not app.payment_is_reversed(payment_id) group by instalment_id) a on a.instalment_id = i.id;

create or replace function app.emi_health_as_of(p_as_of date)
returns table (booking_id uuid, customer_id uuid, instalment_count integer, missed_total integer, missed_run integer, colour text)
language sql stable security definer set search_path = ''
as $$
  with st as (
    select i.booking_id, i.customer_id, i.seq,
           (i.due_date < p_as_of) as past,
           (coalesce(a.paid, 0) < i.amount) as unpaid
    from public.emi_instalments i
    left join (select instalment_id, sum(amount) as paid from public.emi_allocations
               where not app.payment_is_reversed(payment_id) group by instalment_id) a on a.instalment_id = i.id
    where not exists (select 1 from public.bookings bk where bk.id = i.booking_id and bk.status = 'cancelled')
  ),
  pd as (
    select s.*, row_number() over (partition by s.booking_id order by s.seq desc) as rn from st s where s.past
  ),
  agg as (
    select pd.booking_id,
           count(*) filter (where pd.unpaid)::integer as missed_total,
           count(*)::integer as past_due_count,
           min(pd.rn) filter (where not pd.unpaid) as first_ok
    from pd group by pd.booking_id
  ),
  base as (
    select s.booking_id, max(s.customer_id::text)::uuid as customer_id, count(*)::integer as n from st s group by s.booking_id
  )
  select b.booking_id, b.customer_id, b.n,
         coalesce(g.missed_total, 0),
         case when g.booking_id is null then 0 else coalesce(g.first_ok - 1, g.past_due_count)::integer end,
         case
           when coalesce(g.missed_total, 0) = 0 then 'green'
           when g.missed_total = coalesce(g.first_ok - 1, g.past_due_count) then
             case coalesce(g.first_ok - 1, g.past_due_count) when 1 then 'orange' when 2 then 'yellow' else 'red' end
           else null
         end
  from base b left join agg g on g.booking_id = b.booking_id
$$;

-- ---- THE write path ---------------------------------------------------------------------------------------------------------------------------
create function public.rpc_reverse_payment(p_payment_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  p        public.payments;
  b        public.bookings;
  r        public.payment_reversals;
  rc       uuid;
  v_id     uuid;
  v_login  text;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_actor is null or not app.has_action('payment.reverse') or not app.has_permission('accounts', 'view')
     or coalesce(app.data_scope('accounts'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to reverse payments' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'SIGNATURE_INVALID: a reason of 3 to 500 characters is required' using errcode = '22023';
  end if;
  select * into p from public.payments x where x.id = p_payment_id;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: payment not found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('reverse:' || p_payment_id::text, 0));
  select * into r from public.payment_reversals x where x.payment_id = p_payment_id;
  if found then
    return jsonb_build_object('id', r.id, 'replayed', true);
  end if;
  select * into b from public.bookings x where x.id = p.booking_id for share;
  select x.id into rc from public.receipts x where x.payment_id = p_payment_id;

  insert into public.payment_reversals (payment_id, booking_id, customer_id, amount, receipt_id, reason, reversed_by)
  values (p.id, p.booking_id, p.customer_id, p.amount, rc, v_reason, v_actor)
  returning id into v_id;
  insert into public.ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by)
  values (p.customer_id, p.booking_id, 'payment_reversal', p.amount, 'payment_reversal', v_id, v_actor);

  select u.user_id::text into v_login from public.users u where u.id = v_actor;
  perform app.write_audit('payment.reversed', v_actor, v_login, 'success', 'payments', p_payment_id::text,
                          jsonb_build_object('reversal_id', v_id, 'amount', p.amount, 'booking_id', p.booking_id), null, null);
  return jsonb_build_object('id', v_id, 'replayed', false);
end;
$$;
revoke all on function public.rpc_reverse_payment(uuid, text) from public;
grant execute on function public.rpc_reverse_payment(uuid, text) to authenticated;

-- ---- RLS (default deny): staff with the accounts "all" scope see reversals (the reason is internal) -----------------------------------------------
alter table public.payment_reversals enable row level security;
create policy payment_reversals_select on public.payment_reversals for select to authenticated
  using (app.has_permission('accounts', 'view') and coalesce(app.data_scope('accounts'), '') = 'all');
grant select on public.payment_reversals to authenticated;
