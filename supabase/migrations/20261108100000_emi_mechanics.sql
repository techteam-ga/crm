-- SIGNATURE · Week 3 / Sub-milestone 3C — EMI MECHANICS (explicit schedule only).
-- Refs: FR-EMI-001, 002, 004 (request step only), 005, 006, 007; Table 20 (`emi_instalments`, `emi_red_approvals`), Table 14 P16/P17,
--       Fig. 12 (daily check), Table 18 (missed-EMI example), SEC-09, SEC-13, docs/WEEK_3_FINANCE_PLAN.md.
-- WHAT THIS DOES NOT DO (open client decisions — nothing below resolves them):
--   CD-2  no booking price, no outstanding balance, instalments are NOT checked against any price;
--   CD-6  NO schedule generator: an authorised user supplies every instalment explicitly; nothing is derived or inferred;
--   CD-8  no rule for how a later payment "resets" a missed count: colours are computed only where the SRS is unambiguous and the
--         other situations are reported as "needs a rule" (colour NULL); the raw facts and every transition are kept immutably;
--   CD-9  no penalty, no interest;   CD-20  no notifications (EMI-003 not implemented).
--   3D    approving a Red case does NOT cancel the booking, release the plot or compute a refund; it stops at 'approved'.
-- Existing bookings / payments / ledger / receipts are untouched; no schedule is created by this migration.

-- ---- helpers --------------------------------------------------------------------------------------------------------------
-- "Due date has passed" is evaluated against the India calendar date (CD-8 proposed; flagged in docs).
create function app.today_ist() returns date
language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;


-- EMI system events (the daily check has no signed-in user) join the explicit audit events. Metadata never holds links or credentials.
create or replace function app.write_audit(
  p_action text, p_actor uuid, p_login text, p_outcome text,
  p_entity_type text, p_entity_id text, p_meta jsonb, p_ip inet, p_ua text
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_action not in (
    'auth.login_success', 'auth.login_failed', 'auth.logout', 'auth.password_changed', 'auth.password_reset',
    'auth.account_locked', 'auth.account_unlocked', 'auth.session_expired',
    'users.deactivated', 'users.reactivated',
    'customer_documents.accessed',
    'receipts.accessed',
    'emi.status_changed', 'emi.red_requested', 'emi.daily_check_completed'
  ) then
    raise exception 'SIGNATURE_INVALID: unsupported audit action %', p_action using errcode = '22023';
  end if;
  if p_outcome not in ('success', 'failure') then
    raise exception 'SIGNATURE_INVALID: bad audit outcome' using errcode = '22023';
  end if;
  if p_meta is not null and p_meta::text ~* '"[^"]*(password|passwd|pwd|token|secret|api_?key|url|path)[^"]*"\s*:' then
    raise exception 'SIGNATURE_INVALID: audit metadata must not contain credentials, links or storage paths' using errcode = '22023';
  end if;

  insert into public.audit_logs (actor_id, actor_login, action, entity_type, entity_id, outcome, after, ip, user_agent)
  values (
    p_actor,
    nullif(left(regexp_replace(coalesce(p_login, ''), '[^A-Za-z0-9._@-]', '', 'g'), 64), ''),
    p_action, p_entity_type, p_entity_id, p_outcome, p_meta, p_ip, left(p_ua, 200)
  );
end;
$$;

-- ---- emi_instalments (Table 20: booking, due_date, amount; paid/status/colour are DERIVED, never typed in) ------------------------
-- APPEND-ONLY. The SRS defines no way to amend a schedule, so none exists: it is created once, in one transaction.
create table public.emi_instalments (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid not null,
  customer_id  uuid not null,
  seq          integer not null check (seq between 1 and 360),   -- 360 = technical safeguard, not a business rule
  due_date     date not null,
  amount       numeric(14,2) not null check (amount > 0),
  created_by   uuid not null references public.users (id) on delete restrict,
  created_at   timestamptz not null default now(),
  unique (booking_id, seq),
  unique (id, booking_id, customer_id),
  foreign key (booking_id, customer_id) references public.bookings (id, customer_id) on delete restrict
);
create index emi_instalments_due_idx on public.emi_instalments (due_date, booking_id);
create index emi_instalments_customer_idx on public.emi_instalments (customer_id);

-- ---- emi_allocations: which instalment a payment was applied to (explicit; the SRS names no allocation order) -------------------
-- One payment applies to at most ONE instalment, for the payment's full amount (the SRS describes paying "an EMI due"; splitting a
-- payment across instalments is not defined). The composite foreign keys make the database prove booking, customer and amount match.
create table public.emi_allocations (
  id             uuid primary key default gen_random_uuid(),
  payment_id     uuid not null unique,
  instalment_id  uuid not null,
  booking_id     uuid not null,
  customer_id    uuid not null,
  amount         numeric(14,2) not null check (amount > 0),
  payment_date   date not null,            -- copied from the payment by the guard (so "paid on time" needs no payments access)
  created_at     timestamptz not null default now(),
  foreign key (payment_id, booking_id, customer_id, amount)
    references public.payments (id, booking_id, customer_id, amount) on delete restrict,
  foreign key (instalment_id, booking_id, customer_id)
    references public.emi_instalments (id, booking_id, customer_id) on delete restrict
);
create index emi_allocations_instalment_idx on public.emi_allocations (instalment_id);

-- ---- emi_status_history: immutable record of every EMI-health transition the daily check observed -------------------------------
-- colour NULL = "needs a rule" (CD-8): missed instalments exist but do not form one run ending at the latest past-due instalment.
create table public.emi_status_history (
  id             uuid primary key default gen_random_uuid(),
  booking_id     uuid not null references public.bookings (id) on delete restrict,
  as_of          date not null,
  colour         text check (colour is null or colour in ('green', 'orange', 'yellow', 'red')),
  missed_run     integer not null check (missed_run >= 0),
  missed_total   integer not null check (missed_total >= 0),
  recorded_at    timestamptz not null default now()
);
create index emi_status_history_booking_idx on public.emi_status_history (booking_id, as_of desc, recorded_at desc);

-- ---- emi_check_runs: one row per processed date (idempotency + visibility of the daily job) ----------------------------------------
create table public.emi_check_runs (
  run_date            date primary key,
  bookings_evaluated  integer not null check (bookings_evaluated >= 0),
  transitions         integer not null check (transitions >= 0),
  red_requests        integer not null check (red_requests >= 0),
  completed_at        timestamptz not null default now()
);

-- ---- emi_red_approvals (Table 20) — FR-EMI-004 request step, FR-EMI-006/007 decision --------------------------------------------
-- 'approved' is where 3C STOPS: the plot release / cancellation / refund that follows an approval belongs to 3D.
create table public.emi_red_approvals (
  id                 uuid primary key default gen_random_uuid(),
  booking_id         uuid not null references public.bookings (id) on delete restrict,
  customer_id        uuid not null references public.customers (id) on delete restrict,
  requested_at       timestamptz not null default now(),
  requested_for_date date not null,
  decision           text not null default 'pending' check (decision in ('pending', 'approved', 'rejected')),
  decided_by         uuid references public.users (id) on delete restrict,
  decided_at         timestamptz,
  remark             text check (remark is null or (remark = btrim(remark) and length(remark) between 1 and 500)),
  check ((decision = 'pending') = (decided_by is null and decided_at is null and remark is null))
);
create unique index emi_red_one_pending_idx on public.emi_red_approvals (booking_id) where decision = 'pending';
create index emi_red_status_idx on public.emi_red_approvals (decision, requested_at desc);

-- ---- guards -----------------------------------------------------------------------------------------------------------------------
-- A schedule belongs to a confirmed EMI booking, is numbered 1..n without gaps, with strictly increasing due dates, and is created
-- once (in one transaction): any later insert for the same booking is refused. Gap-free numbering and ordered dates are what make
-- "consecutive" meaningful at all; they are integrity rules, not financial formulas.
create function app.emi_instalments_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  b public.bookings;
  prev public.emi_instalments;
begin
  select * into b from public.bookings x where x.id = new.booking_id;
  if b.status <> 'booked' or b.payment_plan is distinct from 'emi' then
    raise exception 'SIGNATURE_INVALID: an EMI schedule needs a confirmed booking with the EMI payment plan' using errcode = '22023';
  end if;
  if exists (select 1 from public.emi_instalments e where e.booking_id = new.booking_id and e.created_at <> now()) then
    raise exception 'SIGNATURE_CONFLICT: this booking already has an EMI schedule and amendments are not defined' using errcode = '55000';
  end if;
  if new.seq > 1 then
    select * into prev from public.emi_instalments e where e.booking_id = new.booking_id and e.seq = new.seq - 1;
    if not found then
      raise exception 'SIGNATURE_INVALID: instalments must be numbered 1, 2, 3 ... without gaps' using errcode = '22023';
    end if;
    if new.due_date <= prev.due_date then
      raise exception 'SIGNATURE_INVALID: due dates must increase with the instalment number' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
create trigger emi_instalments_a_guard before insert on public.emi_instalments for each row execute function app.emi_instalments_guard();

-- An allocation can never exceed what an instalment still needs (no carry-forward, no over-allocation: the SRS defines none).
create function app.emi_allocations_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  i public.emi_instalments;
  v_paid numeric(14,2);
  v_date date;
begin
  select * into i from public.emi_instalments e where e.id = new.instalment_id for update;   -- serialises allocations per instalment
  select coalesce(sum(a.amount), 0) into v_paid from public.emi_allocations a where a.instalment_id = new.instalment_id;
  if v_paid + new.amount > i.amount then
    raise exception 'SIGNATURE_INVALID: the payment exceeds the amount still due on this instalment' using errcode = '22023';
  end if;
  select p.payment_date into v_date from public.payments p where p.id = new.payment_id;
  new.payment_date := v_date;
  return new;
end;
$$;
create trigger emi_allocations_a_guard before insert on public.emi_allocations for each row execute function app.emi_allocations_guard();

-- A decision moves a request from 'pending' to 'approved' / 'rejected' exactly once; nothing else may change.
create function app.emi_red_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: approval requests cannot be removed' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if new.decision <> 'pending' then
      raise exception 'SIGNATURE_INVALID: a request starts as pending' using errcode = '22023';
    end if;
    return new;
  end if;
  if old.decision <> 'pending' then
    raise exception 'SIGNATURE_INVALID: a decided request cannot be changed' using errcode = '42501';
  end if;
  if new.booking_id is distinct from old.booking_id or new.customer_id is distinct from old.customer_id
     or new.requested_at is distinct from old.requested_at or new.requested_for_date is distinct from old.requested_for_date
     or new.decision = 'pending' then
    raise exception 'SIGNATURE_INVALID: only a decision may be recorded on a pending request' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger emi_red_a_guard before insert or update or delete on public.emi_red_approvals for each row execute function app.emi_red_guard();
create trigger emi_red_no_truncate before truncate on public.emi_red_approvals for each statement execute function app.deny_financial_change();

-- Financial history is append-only for EVERY writer.
create trigger emi_instalments_no_change before update or delete on public.emi_instalments for each row execute function app.deny_financial_change();
create trigger emi_instalments_no_truncate before truncate on public.emi_instalments for each statement execute function app.deny_financial_change();
create trigger emi_allocations_no_change before update or delete on public.emi_allocations for each row execute function app.deny_financial_change();
create trigger emi_allocations_no_truncate before truncate on public.emi_allocations for each statement execute function app.deny_financial_change();
create trigger emi_status_history_no_change before update or delete on public.emi_status_history for each row execute function app.deny_financial_change();
create trigger emi_status_history_no_truncate before truncate on public.emi_status_history for each statement execute function app.deny_financial_change();
create trigger emi_check_runs_no_change before update or delete on public.emi_check_runs for each row execute function app.deny_financial_change();
create trigger emi_check_runs_no_truncate before truncate on public.emi_check_runs for each statement execute function app.deny_financial_change();

-- Audit (established row-change convention) for actions a SIGNED-IN user performs. The daily check has no signed-in user, so it writes
-- explicit events below; row triggers on its tables would be silently skipped for a null actor.
create trigger emi_instalments_audit after insert on public.emi_instalments for each row execute function app.audit_row_change('id');
create trigger emi_allocations_audit after insert on public.emi_allocations for each row execute function app.audit_row_change('id');
create trigger emi_red_audit after update on public.emi_red_approvals for each row execute function app.audit_row_change('id');

-- ---- derived state (facts only; the SRS-defined colours are computed, never typed) ---------------------------------------------------
-- Instalment status: paid = fully paid; overdue ("missed") = due date has PASSED and not fully paid (Fig. 12; a part-payment is still
-- "not fully paid"); partial = part-paid and not yet past due; pending = nothing paid, not yet past due.
create view public.emi_instalment_state with (security_invoker = true) as
  select i.id, i.booking_id, i.customer_id, i.seq, i.due_date, i.amount,
         coalesce(a.paid, 0)::numeric(14,2) as paid_amount,
         (i.amount - coalesce(a.paid, 0))::numeric(14,2) as remaining_amount,
         case when coalesce(a.paid, 0) >= i.amount then 'paid'
              when i.due_date < app.today_ist() then 'overdue'
              when coalesce(a.paid, 0) > 0 then 'partial'
              else 'pending' end as status,
         (coalesce(a.paid, 0) < i.amount and i.due_date < app.today_ist()) as is_missed,
         (coalesce(a.paid, 0) >= i.amount and a.last_paid <= i.due_date) as paid_on_time
  from public.emi_instalments i
  left join (select instalment_id, sum(amount) as paid, max(payment_date) as last_paid
             from public.emi_allocations group by instalment_id) a on a.instalment_id = i.id;

-- EMI-health colour of a booking as of a date (FR-EMI-002, Fig. 12). Exact conditions:
--   past-due  = instalments with due_date < p_as_of;        missed = past-due and paid_amount < amount
--   missed_total = number of missed instalments;            tail_run = consecutive missed instalments counted back from the most
--                                                           recent past-due instalment (by number) until one that is fully paid
--   green  : missed_total = 0
--   orange : missed_total = tail_run = 1      yellow : missed_total = tail_run = 2      red : missed_total = tail_run >= 3
--   NULL   : missed_total > 0 but <> tail_run  -> the missed instalments are NOT one run ending at the latest past-due instalment
--            (e.g. a later instalment was paid but an earlier one was not). The SRS does not say how to colour this (CD-8): no guess.
-- A later payment is NOT given any special "reset" behaviour: the colour simply follows the facts as of the date (Fig. 12 re-evaluates
-- "not fully paid" every day).
create function app.emi_health_as_of(p_as_of date)
returns table (booking_id uuid, customer_id uuid, instalment_count integer, missed_total integer, missed_run integer, colour text)
language sql stable security definer set search_path = ''
as $$
  with st as (
    select i.booking_id, i.customer_id, i.seq,
           (i.due_date < p_as_of) as past,
           (coalesce(a.paid, 0) < i.amount) as unpaid
    from public.emi_instalments i
    left join (select instalment_id, sum(amount) as paid from public.emi_allocations group by instalment_id) a on a.instalment_id = i.id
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
revoke all on function app.emi_health_as_of(date) from public;
grant execute on function app.emi_health_as_of(date) to authenticated, service_role;

-- Live health per booking (visible only for bookings whose instalments the caller can see).
create view public.booking_emi_health with (security_invoker = true) as
  select h.booking_id, h.customer_id, h.instalment_count, h.missed_total, h.missed_run, h.colour
  from app.emi_health_as_of(app.today_ist()) h
  where exists (select 1 from public.emi_instalments e where e.booking_id = h.booking_id);

-- ---- visibility --------------------------------------------------------------------------------------------------------------------
-- 'all' sees everything; 'own' = the customer record linked to the caller's own login (Customer "own EMI"). Every other scope —
-- including the Advisor's undefined "own customers" and self_downline — FAILS CLOSED until the associate hierarchy exists.
create function app.customer_in_emi_scope(p_customer_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('emi')
    when 'all' then true
    when 'own' then exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
    else false
  end
$$;

-- ---- explicit schedule creation (the ONLY way a schedule comes to exist) ------------------------------------------------------------
-- p_instalments: JSON array of {"seq": n, "dueDate": "YYYY-MM-DD", "amount": 1234.50}, in order, supplied by the user.
-- Nothing is generated, defaulted or checked against a price (CD-2, CD-6). Returns {"count": n, "replayed": bool}.
create function public.rpc_create_emi_schedule(p_booking_id uuid, p_customer_id uuid, p_instalments jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  b public.bookings;
  e jsonb;
  n integer;
  i integer := 0;
  v_amt text;
  v_due text;
  v_existing integer;
begin
  if v_actor is null or not app.has_permission('emi', 'add') or coalesce(app.data_scope('emi'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to create EMI schedules' using errcode = '42501';
  end if;
  select * into b from public.bookings x where x.id = p_booking_id;
  if not found or not app.has_permission('bookings', 'view') or not app.booking_in_scope(b.created_by, b.customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if p_customer_id is null or b.customer_id <> p_customer_id then
    raise exception 'SIGNATURE_INVALID: the customer does not match the booking' using errcode = '22023';
  end if;
  if b.status <> 'booked' or b.payment_plan is distinct from 'emi' then
    raise exception 'SIGNATURE_CONFLICT: an EMI schedule needs a confirmed booking with the EMI payment plan' using errcode = '55000';
  end if;
  if p_instalments is null or jsonb_typeof(p_instalments) <> 'array' then
    raise exception 'SIGNATURE_INVALID: supply the instalments as a list' using errcode = '22023';
  end if;
  n := jsonb_array_length(p_instalments);
  if n < 1 or n > 360 then
    raise exception 'SIGNATURE_INVALID: a schedule needs between 1 and 360 instalments' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('emi_schedule:' || p_booking_id::text, 0));
  select count(*) into v_existing from public.emi_instalments x where x.booking_id = p_booking_id;
  if v_existing > 0 then
    -- identical request => idempotent replay; anything else => refused (amendments are not defined)
    if v_existing = n and not exists (
      select 1 from jsonb_array_elements(p_instalments) with ordinality as t(el, ord)
      left join public.emi_instalments x on x.booking_id = p_booking_id and x.seq = ord
      where x.id is null or (t.el ->> 'seq') is distinct from x.seq::text
         or (t.el ->> 'dueDate') is distinct from x.due_date::text
         or (t.el ->> 'amount') !~ '^\d{1,12}(\.\d{1,2})?$' or (t.el ->> 'amount')::numeric <> x.amount
    ) then
      return jsonb_build_object('count', n, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this booking already has an EMI schedule and amendments are not defined' using errcode = '55000';
  end if;

  for e in select * from jsonb_array_elements(p_instalments) loop
    i := i + 1;
    if jsonb_typeof(e) <> 'object' or (e ->> 'seq') is distinct from i::text then
      raise exception 'SIGNATURE_INVALID: instalment % must be numbered % in order', i, i using errcode = '22023';
    end if;
    v_amt := e ->> 'amount';
    v_due := e ->> 'dueDate';
    if v_amt is null or v_amt !~ '^\d{1,12}(\.\d{1,2})?$' or v_amt::numeric <= 0 then
      raise exception 'SIGNATURE_INVALID: instalment % needs an amount above 0 with at most 2 decimal places', i using errcode = '22023';
    end if;
    if v_due is null or v_due !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'SIGNATURE_INVALID: instalment % needs a due date (YYYY-MM-DD)', i using errcode = '22023';
    end if;
    begin
      insert into public.emi_instalments (booking_id, customer_id, seq, due_date, amount, created_by)
      values (p_booking_id, p_customer_id, i, v_due::date, v_amt::numeric, v_actor);
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'SIGNATURE_INVALID: instalment % has an invalid due date', i using errcode = '22023';
    end;
  end loop;
  return jsonb_build_object('count', n, 'replayed', false);
end;
$$;
revoke all on function public.rpc_create_emi_schedule(uuid, uuid, jsonb) from public;
grant execute on function public.rpc_create_emi_schedule(uuid, uuid, jsonb) to authenticated;

-- ---- rpc_record_payment: 3A + 3B behaviour preserved + OPTIONAL explicit instalment allocation, same transaction -------------------
-- p_instalment_id NULL = a payment that is not an instalment payment (e.g. a booking amount): unchanged behaviour.
-- A replay returns the original payment WITHOUT allocating again; the same key with a different instalment is a conflict.
drop function public.rpc_record_payment(uuid, uuid, numeric, uuid, uuid, text, date, uuid);
create function public.rpc_record_payment(
  p_booking_id uuid, p_customer_id uuid, p_amount numeric, p_payment_type_id uuid, p_payment_mode_id uuid,
  p_txn_ref text, p_payment_date date, p_idempotency_key uuid, p_instalment_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  b        public.bookings;
  v_ref    text := nullif(btrim(coalesce(p_txn_ref, '')), '');
  v_id     uuid;
  e        public.payments;
  v_rc     jsonb;
  rc       public.receipts;
  v_alloc  uuid;
  ins      public.emi_instalments;
begin
  if v_actor is null or not app.has_permission('accounts', 'add') or coalesce(app.data_scope('accounts'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to record payments' using errcode = '42501';
  end if;

  select * into b from public.bookings x where x.id = p_booking_id;
  if not found or not app.has_permission('bookings', 'view') or not app.booking_in_scope(b.created_by, b.customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if p_customer_id is null or b.customer_id <> p_customer_id then
    raise exception 'SIGNATURE_INVALID: the customer does not match the booking' using errcode = '22023';
  end if;

  if p_idempotency_key is null then
    raise exception 'SIGNATURE_INVALID: a request key is required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'SIGNATURE_INVALID: the amount must be greater than zero' using errcode = '22023';
  end if;
  if p_amount <> round(p_amount, 2) then
    raise exception 'SIGNATURE_INVALID: the amount can have at most 2 decimal places' using errcode = '22023';
  end if;
  if p_amount > 999999999999.99 then
    raise exception 'SIGNATURE_INVALID: the amount is too large' using errcode = '22023';
  end if;
  if p_payment_date is null then
    raise exception 'SIGNATURE_INVALID: the payment date is required' using errcode = '22023';
  end if;
  if v_ref is not null and length(v_ref) > 100 then
    raise exception 'SIGNATURE_INVALID: the transaction reference is too long' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into e from public.payments x where x.collected_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    select a.instalment_id into v_alloc from public.emi_allocations a where a.payment_id = e.id;
    if e.booking_id = p_booking_id and e.customer_id = p_customer_id and e.amount = p_amount
       and e.payment_type_id = p_payment_type_id and e.payment_mode_id = p_payment_mode_id
       and e.txn_ref is not distinct from v_ref and e.payment_date = p_payment_date
       and v_alloc is not distinct from p_instalment_id then
      select * into rc from public.receipts x where x.payment_id = e.id;
      return jsonb_build_object('id', e.id, 'replayed', true, 'receipt_id', rc.id, 'receipt_no', rc.receipt_no, 'instalment_id', v_alloc);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different payment' using errcode = '55000';
  end if;

  select * into b from public.bookings x where x.id = p_booking_id for share;
  if b.status <> 'booked' then
    raise exception 'SIGNATURE_CONFLICT: payments can only be recorded against a confirmed (booked) booking; this one is %', b.status using errcode = '55000';
  end if;

  if p_instalment_id is not null then
    -- explicit allocation: the caller must be allowed to record EMI payments and the instalment must belong to THIS booking
    if not app.has_permission('emi', 'add') or coalesce(app.data_scope('emi'), '') <> 'all' then
      raise exception 'SIGNATURE_FORBIDDEN: not allowed to apply a payment to an EMI instalment' using errcode = '42501';
    end if;
    select * into ins from public.emi_instalments x where x.id = p_instalment_id and x.booking_id = p_booking_id and x.customer_id = p_customer_id;
    if not found then
      raise exception 'SIGNATURE_NOT_FOUND: instalment not found for this booking' using errcode = 'P0002';
    end if;
  end if;

  insert into public.payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, txn_ref, payment_date, idempotency_key, collected_by)
  values (p_booking_id, p_customer_id, p_amount, p_payment_type_id, p_payment_mode_id, v_ref, p_payment_date, p_idempotency_key, v_actor)
  returning id into v_id;

  insert into public.ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by)
  values (p_customer_id, p_booking_id, 'payment', p_amount, 'payment', v_id, v_actor);

  v_rc := app.issue_receipt(v_id, 'payment');

  if p_instalment_id is not null then
    -- over-allocation raises inside the guard: payment, ledger entry and receipt roll back with it
    insert into public.emi_allocations (payment_id, instalment_id, booking_id, customer_id, amount)
    values (v_id, p_instalment_id, p_booking_id, p_customer_id, p_amount);
  end if;

  return jsonb_build_object('id', v_id, 'replayed', false, 'receipt_id', v_rc ->> 'id', 'receipt_no', v_rc ->> 'receipt_no', 'instalment_id', p_instalment_id);
end;
$$;
revoke all on function public.rpc_record_payment(uuid, uuid, numeric, uuid, uuid, text, date, uuid, uuid) from public;
grant execute on function public.rpc_record_payment(uuid, uuid, numeric, uuid, uuid, text, date, uuid, uuid) to authenticated;

-- ---- Red approval decision (FR-EMI-004 / 006 / 007) --------------------------------------------------------------------------------
-- Needs the special action emi_red.approve (Super Admin implicit). The remark is required for BOTH outcomes (UC09: "Approve / Reject with
-- remark"; EMI-007: recorded with user, date/time and remark). Approving does NOT cancel the booking or release the plot (3D).
create function public.rpc_decide_emi_red(p_request_id uuid, p_decision text, p_remark text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  r public.emi_red_approvals;
  v_remark text := nullif(btrim(coalesce(p_remark, '')), '');
begin
  if v_actor is null or not app.has_action('emi_red.approve') or not app.has_permission('emi', 'view') or coalesce(app.data_scope('emi'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to decide Red EMI cases' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'SIGNATURE_INVALID: the decision must be approved or rejected' using errcode = '22023';
  end if;
  if v_remark is null or length(v_remark) > 500 then
    raise exception 'SIGNATURE_INVALID: a remark of 1 to 500 characters is required' using errcode = '22023';
  end if;
  select * into r from public.emi_red_approvals x where x.id = p_request_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: approval request not found' using errcode = 'P0002';
  end if;
  if r.decision <> 'pending' then
    if r.decision = p_decision then
      return jsonb_build_object('id', r.id, 'decision', r.decision, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request was already decided (%)', r.decision using errcode = '55000';
  end if;
  update public.emi_red_approvals set decision = p_decision, decided_by = v_actor, decided_at = now(), remark = v_remark where id = p_request_id;
  return jsonb_build_object('id', p_request_id, 'decision', p_decision, 'replayed', false);
end;
$$;
revoke all on function public.rpc_decide_emi_red(uuid, text, text) from public;
grant execute on function public.rpc_decide_emi_red(uuid, text, text) to authenticated;

-- ---- the daily check (Fig. 12) -------------------------------------------------------------------------------------------------------
-- Idempotent per date: a date that has already been processed returns its summary and changes nothing. Each booking's health is
-- recorded in emi_status_history ONLY when it differs from the last recorded state (no duplicate history). A booking reaching Red gets
-- ONE pending approval request, and only if it has never had a request (re-requesting after a rejection is not defined: CD-8).
-- Future instalments and paid instalments are never touched (facts only). No notification (CD-20), no penalty (CD-9).
-- All side effects are audited with explicit system events, once.
create function app.run_emi_daily_check(p_as_of date) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  h record;
  v_last_colour text;
  v_found boolean;
  v_eval integer := 0;
  v_trans integer := 0;
  v_red integer := 0;
  v_run public.emi_check_runs;
  v_max date;
begin
  if p_as_of is null or p_as_of > app.today_ist() then
    raise exception 'SIGNATURE_INVALID: the processing date cannot be in the future' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('emi_daily_check', 0));
  select * into v_run from public.emi_check_runs where run_date = p_as_of;
  if found then
    return jsonb_build_object('run_date', v_run.run_date, 'already_processed', true, 'bookings_evaluated', v_run.bookings_evaluated,
                              'transitions', v_run.transitions, 'red_requests', v_run.red_requests);
  end if;
  select max(run_date) into v_max from public.emi_check_runs;
  if v_max is not null and p_as_of < v_max then
    raise exception 'SIGNATURE_INVALID: processing dates must move forward (last processed: %)', v_max using errcode = '22023';
  end if;

  for h in select * from app.emi_health_as_of(p_as_of) order by booking_id loop
    v_eval := v_eval + 1;
    select s.colour into v_last_colour from public.emi_status_history s where s.booking_id = h.booking_id order by s.as_of desc, s.recorded_at desc limit 1;
    v_found := found;
    if not v_found or v_last_colour is distinct from h.colour then
      insert into public.emi_status_history (booking_id, as_of, colour, missed_run, missed_total)
      values (h.booking_id, p_as_of, h.colour, h.missed_run, h.missed_total);
      v_trans := v_trans + 1;
      perform app.write_audit('emi.status_changed', null, null, 'success', 'bookings', h.booking_id::text,
        jsonb_build_object('as_of', p_as_of, 'from_colour', case when v_found then v_last_colour end, 'to_colour', h.colour,
                           'missed_run', h.missed_run, 'missed_total', h.missed_total), null, null);
      if h.colour = 'red' and not exists (select 1 from public.emi_red_approvals r where r.booking_id = h.booking_id) then
        insert into public.emi_red_approvals (booking_id, customer_id, requested_for_date) values (h.booking_id, h.customer_id, p_as_of);
        v_red := v_red + 1;
        perform app.write_audit('emi.red_requested', null, null, 'success', 'bookings', h.booking_id::text,
          jsonb_build_object('as_of', p_as_of), null, null);
      end if;
    end if;
  end loop;

  insert into public.emi_check_runs (run_date, bookings_evaluated, transitions, red_requests)
  values (p_as_of, v_eval, v_trans, v_red);
  if v_trans > 0 or v_red > 0 then
    perform app.write_audit('emi.daily_check_completed', null, null, 'success', 'emi_check_runs', p_as_of::text,
      jsonb_build_object('run_date', p_as_of, 'bookings_evaluated', v_eval, 'transitions', v_trans, 'red_requests', v_red), null, null);
  end if;
  return jsonb_build_object('run_date', p_as_of, 'already_processed', false, 'bookings_evaluated', v_eval, 'transitions', v_trans, 'red_requests', v_red);
end;
$$;
revoke all on function app.run_emi_daily_check(date) from public;

-- Server-only entry point (service role / the scheduler). p_as_of defaults to today in India.
create function public.rpc_run_emi_daily_check(p_as_of date default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  return app.run_emi_daily_check(coalesce(p_as_of, app.today_ist()));
end;
$$;
revoke all on function public.rpc_run_emi_daily_check(date) from public;
grant execute on function public.rpc_run_emi_daily_check(date) to service_role;

-- The schedule is a PLACEHOLDER: the SRS says only "daily, e.g. 12:30 AM" (an example, not a rule). pg_cron cron expressions run in UTC;
-- '0 19 * * *' = 00:30 India time. NOTHING is scheduled by this migration: activating the job is an explicit, separately approved step
-- (rpc_schedule_emi_daily_check) because pg_cron availability on the target project must be confirmed first.
insert into public.settings (key, value, category, description, is_placeholder) values
  ('emi.daily_check_cron', '"0 19 * * *"'::jsonb, 'emi',
   'PLACEHOLDER - AWAITING CLIENT CONFIRMATION. Cron expression (UTC) for the daily missed-EMI check; the default equals 00:30 India time, taken from the SRS example "12:30 AM", which is an example and not a confirmed rule. Not scheduled until activated explicitly.', true)
on conflict (key) do nothing;

create function public.rpc_schedule_emi_daily_check() returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_cron text;
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not available on this database; nothing was scheduled';
  end if;
  select s.value #>> '{}' into v_cron from public.settings s where s.key = 'emi.daily_check_cron';
  if v_cron is null then
    return 'the schedule setting is missing; nothing was scheduled';
  end if;
  perform cron.schedule('signature-emi-daily-check', v_cron, 'select public.rpc_run_emi_daily_check()');
  return 'scheduled: ' || v_cron;
end;
$$;
revoke all on function public.rpc_schedule_emi_daily_check() from public;
grant execute on function public.rpc_schedule_emi_daily_check() to service_role;

-- ---- RLS (default deny) and grants ------------------------------------------------------------------------------------------------------
alter table public.emi_instalments enable row level security;
alter table public.emi_allocations enable row level security;
alter table public.emi_status_history enable row level security;
alter table public.emi_check_runs enable row level security;
alter table public.emi_red_approvals enable row level security;

create policy emi_instalments_select on public.emi_instalments for select to authenticated
  using (app.has_permission('emi', 'view') and app.customer_in_emi_scope(customer_id));
create policy emi_allocations_select on public.emi_allocations for select to authenticated
  using (app.has_permission('emi', 'view') and app.customer_in_emi_scope(customer_id));
create policy emi_status_history_select on public.emi_status_history for select to authenticated
  using (app.has_permission('emi', 'view') and exists (select 1 from public.emi_instalments i where i.booking_id = emi_status_history.booking_id));
create policy emi_check_runs_select on public.emi_check_runs for select to authenticated
  using (app.has_permission('emi', 'view') and app.data_scope('emi') = 'all');
create policy emi_red_approvals_select on public.emi_red_approvals for select to authenticated
  using (app.has_permission('emi', 'view') and app.customer_in_emi_scope(customer_id));

-- SELECT only. No INSERT / UPDATE / DELETE for end users: every EMI write goes through the functions above.
grant select on public.emi_instalments, public.emi_allocations, public.emi_status_history, public.emi_check_runs, public.emi_red_approvals to authenticated;
grant select on public.emi_instalment_state, public.booking_emi_health to authenticated;

-- The `emi` permission module (Table 9 "EMI Tracking") now ships. Role grants and the emi_red.approve action were seeded in Week 1.
update public.permission_modules set released = true where key = 'emi';
