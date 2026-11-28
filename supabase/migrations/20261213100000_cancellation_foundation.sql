-- SIGNATURE · Week 3 / Sub-milestone 3D-A — CANCELLATION / REFUND DATA FOUNDATION. LOCAL; not pushed.
-- Refs: FR-CAN-001/002/003, FR-EMI-004 (linkage only), UC10, Table 14 P13/P14; docs/WEEK_3D_CANCELLATION_REFUND_PLAN.md (frozen spec v2);
--       the client's official P0 answers (Super Admin only; Reserved + Booked; plot Available only after the process is completed and approved;
--       Red approval only authorises; manual commission; per-case GST snapshot; multiple government fees / other deductions;
--       deductions > paid => on hold; refund approved by the Super Admin; complete audit trail).
-- WHAT THIS DOES NOT DO:
--   * No workflow function yet (3D-B opens/approves/withdraws; 3D-C executes). Nothing here lets a user cancel anything.
--   * NO refund payments (3D-D is blocked on question Q2: who may record a refund part). No refund_payments table, no ledger posting, no
--     refund receipt, no gateway refund. cancellation_refund_summary shows only the CALCULATED / APPROVED refund (no paid / remaining / status).
--   * No outstanding, no price, no penalty, no commission lookup (commission is typed in until Week 4), no GST rate / rounding rule.
--   * No existing row is modified or backfilled.
-- The generic booking / plot lifecycle is NOT widened: 'cancelled' and the two plot releases are reachable only while a TRANSACTION-LOCAL
-- trusted marker (set by the 3D-C function) is present.

-- ---- bookings: the 'cancelled' status (additive) ----------------------------------------------------------------------------------------
-- (the existing checks are located by their definition, then replaced by named equivalents that also allow 'cancelled')
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.bookings'::regclass and contype = 'c'
      and (pg_get_constraintdef(oid) like '%ARRAY[''reserved''::text, ''booked''::text, ''released''::text]%'
           or pg_get_constraintdef(oid) = 'CHECK (((status = ''booked''::text) = (booked_at IS NOT NULL)))')
  loop
    execute format('alter table public.bookings drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.bookings add constraint bookings_status_check check (status in ('reserved', 'booked', 'released', 'cancelled'));
-- booked_at: a booked booking has it; a reserved / released one has none; a cancelled one may have it (it was booked) or not (it was reserved)
alter table public.bookings add constraint bookings_booked_at_check check (
  (status = 'booked' and booked_at is not null) or (status in ('reserved', 'released') and booked_at is null) or status = 'cancelled');
alter table public.bookings add column cancelled_at timestamptz;
alter table public.bookings add column cancelled_by uuid references public.users (id) on delete restrict;
alter table public.bookings add constraint bookings_cancelled_check check ((status = 'cancelled') = (cancelled_at is not null) and (cancelled_at is null) = (cancelled_by is null));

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
  -- a cancelled booking is final
  if old.status = 'cancelled' and (to_jsonb(new) - 'updated_at' - 'updated_by') is distinct from (to_jsonb(old) - 'updated_at' - 'updated_by') then
    raise exception 'SIGNATURE_INVALID: a cancelled booking cannot be changed' using errcode = '22023';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'reserved' and new.status in ('booked', 'released') then
      null;   -- the two moves that have always existed
    elsif old.status in ('reserved', 'booked') and new.status = 'cancelled'
          and coalesce(current_setting('app.booking_status_via', true), '') = 'cancellation' then
      null;   -- ONLY inside the trusted Cancel & Release function (3D-C)
    else
      raise exception 'SIGNATURE_INVALID: a booking cannot change from % to %', old.status, new.status using errcode = '22023';
    end if;
  end if;
  if old.status in ('booked', 'released', 'cancelled') and (
       new.rate is distinct from old.rate or new.discount is distinct from old.discount
       or new.payment_plan is distinct from old.payment_plan) then
    raise exception 'SIGNATURE_INVALID: a confirmed or released booking cannot be edited' using errcode = '22023';
  end if;
  return new;
end;
$$;

-- ---- plots: the two trusted release transitions (the generic manual / booking paths do not gain them) ------------------------------------
insert into public.plot_status_transitions (from_status, to_status, via, srs_ref) values
  ('reserved', 'available', 'cancellation', 'Client P0 (Week 3D): cancel a Reserved booking, plot Available once the process is completed and approved'),
  ('booked',   'available', 'cancellation', 'FR-CAN-001; Client P0 (Week 3D): plot Available once the process is completed and approved');

-- ---- amount paid: the ONE definition ----------------------------------------------------------------------------------------------------
-- Sum of the POSTED CRM payment rows of the booking (manual + successfully posted gateway). Gateway transactions are NOT read: one that
-- never produced a payment row (created / pending / failed / needs_review) is not money received. No price, no EMI schedule, no outstanding.
create function app.booking_paid_basis(p_booking_id uuid)
returns table (paid_manual numeric, paid_gateway numeric, paid_total numeric, paid_count integer)
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(p.amount) filter (where p.source = 'manual'), 0)::numeric(14,2),
         coalesce(sum(p.amount) filter (where p.source = 'gateway'), 0)::numeric(14,2),
         coalesce(sum(p.amount), 0)::numeric(14,2),
         count(*)::integer
  from public.payments p where p.booking_id = p_booking_id
$$;
revoke all on function app.booking_paid_basis(uuid) from public;
grant execute on function app.booking_paid_basis(uuid) to authenticated, service_role;

-- ---- cancellation_cases: the immutable business snapshot of one cancellation attempt --------------------------------------------------
-- States: awaiting_approval | on_hold | approved | completed | withdrawn. completed and withdrawn are terminal. (No draft / rejected /
-- refunded states: refund payment status belongs to 3D-D.) All money is NUMERIC(14,2); the GST rate has 4 decimals.
create table public.cancellation_cases (
  id                     uuid primary key default gen_random_uuid(),
  booking_id             uuid not null,
  customer_id            uuid not null,
  plot_id                uuid not null references public.plots (id) on delete restrict,          -- snapshot of the plot to be released
  booking_status_at_open text not null check (booking_status_at_open in ('reserved', 'booked')),
  origin                 text not null check (origin in ('manual', 'emi_red')),
  red_approval_id        uuid references public.emi_red_approvals (id) on delete restrict,        -- linked, never copied or changed
  state                  text not null check (state in ('awaiting_approval', 'on_hold', 'approved', 'completed', 'withdrawn')),
  reason                 text not null check (reason = btrim(reason) and length(reason) between 1 and 1000),
  -- amount-paid basis snapshot (app.booking_paid_basis at opening)
  paid_manual            numeric(14,2) not null check (paid_manual >= 0),
  paid_gateway           numeric(14,2) not null check (paid_gateway >= 0),
  paid_total             numeric(14,2) not null check (paid_total >= 0),
  paid_count             integer not null check (paid_count >= 0),
  -- commission: MANUAL until the Week-4 module exists
  commission_amount      numeric(14,2) not null default 0 check (commission_amount >= 0),
  commission_reason      text check (commission_reason is null or (commission_reason = btrim(commission_reason) and length(commission_reason) between 1 and 500)),
  -- GST: per-case snapshot. The FINAL deduction (gst_amount) is typed by the Super Admin (provisional, question Q5); rate / base are the case's own record
  gst_applicable         boolean not null,
  gst_rate               numeric(7,4) check (gst_rate is null or (gst_rate >= 0 and gst_rate <= 100)),
  gst_base_amount        numeric(14,2) check (gst_base_amount is null or gst_base_amount >= 0),
  gst_amount             numeric(14,2) not null default 0 check (gst_amount >= 0),
  total_deductions       numeric(14,2) not null check (total_deductions >= 0),
  -- refund = paid_total - total_deductions when >= 0; otherwise NULL and the shortfall explains the hold. Never negative, never clamped.
  refund_amount          numeric(14,2) check (refund_amount is null or refund_amount >= 0),
  shortfall_amount       numeric(14,2) check (shortfall_amount is null or shortfall_amount > 0),
  input_fingerprint      text not null,                                                           -- idempotent-replay comparison of the submitted inputs
  initiated_by           uuid not null references public.users (id) on delete restrict,
  initiated_at           timestamptz not null default now(),
  idempotency_key        uuid not null,
  approved_by            uuid references public.users (id) on delete restrict,
  approved_at            timestamptz,
  approval_remark        text check (approval_remark is null or (approval_remark = btrim(approval_remark) and length(approval_remark) between 1 and 500)),
  executed_by            uuid references public.users (id) on delete restrict,                    -- Cancel & Release
  executed_at            timestamptz,
  withdrawn_by           uuid references public.users (id) on delete restrict,
  withdrawn_at           timestamptz,
  withdrawn_reason       text check (withdrawn_reason is null or (withdrawn_reason = btrim(withdrawn_reason) and length(withdrawn_reason) between 1 and 500)),
  foreign key (booking_id, customer_id) references public.bookings (id, customer_id) on delete restrict,
  check (paid_total = paid_manual + paid_gateway),
  check (origin = 'emi_red' and red_approval_id is not null or origin = 'manual' and red_approval_id is null),
  check (commission_amount = 0 or commission_reason is not null),
  check (gst_applicable or (gst_amount = 0 and gst_rate is null and gst_base_amount is null)),
  check (total_deductions >= commission_amount + gst_amount),
  check ((refund_amount is null) <> (shortfall_amount is null)),
  check ((refund_amount is null and shortfall_amount = total_deductions - paid_total)
      or (shortfall_amount is null and refund_amount = paid_total - total_deductions)),
  check (state <> 'on_hold' or refund_amount is null),
  check (state not in ('awaiting_approval', 'approved', 'completed') or refund_amount is not null),
  check ((approved_by is null) = (approved_at is null)),
  check (state not in ('approved', 'completed') or approved_at is not null),
  check (state not in ('awaiting_approval', 'on_hold') or approved_at is null),
  check ((executed_by is null) = (executed_at is null)),
  check ((state = 'completed') = (executed_at is not null)),
  check ((withdrawn_by is null) = (withdrawn_at is null)),
  check ((state = 'withdrawn') = (withdrawn_at is not null)),
  check (withdrawn_at is null or withdrawn_reason is not null)
);
create unique index cancellation_cases_idempotency_idx on public.cancellation_cases (initiated_by, idempotency_key);
-- at most one ACTIVE case per booking, at most one COMPLETED case per booking (a withdrawn case never blocks a replacement)
create unique index cancellation_cases_one_active_idx on public.cancellation_cases (booking_id) where state in ('awaiting_approval', 'on_hold', 'approved');
create unique index cancellation_cases_one_completed_idx on public.cancellation_cases (booking_id) where state = 'completed';
-- one Red approval may back at most ONE live or completed case (a withdrawn case may be replaced)
create unique index cancellation_cases_one_red_idx on public.cancellation_cases (red_approval_id) where red_approval_id is not null and state <> 'withdrawn';
create index cancellation_cases_booking_idx on public.cancellation_cases (booking_id, initiated_at desc);
create index cancellation_cases_state_idx on public.cancellation_cases (state, initiated_at desc);

-- ---- deduction rows (normalised, insert-only; one row per fee / deduction, never an aggregate) ---------------------------------------------
create table public.cancellation_government_fees (
  id           uuid primary key default gen_random_uuid(),
  case_id      uuid not null references public.cancellation_cases (id) on delete restrict,
  amount       numeric(14,2) not null check (amount > 0),
  description  text not null check (description = btrim(description) and length(description) between 1 and 300),
  reference    text check (reference is null or (reference = btrim(reference) and length(reference) between 1 and 100))   -- supporting reference "where applicable" (question Q6)
);
create index cancellation_government_fees_case_idx on public.cancellation_government_fees (case_id);
create table public.cancellation_other_deductions (
  id       uuid primary key default gen_random_uuid(),
  case_id  uuid not null references public.cancellation_cases (id) on delete restrict,
  amount   numeric(14,2) not null check (amount > 0),
  reason   text not null check (reason = btrim(reason) and length(reason) between 1 and 300)                            -- no categories are invented
);
create index cancellation_other_deductions_case_idx on public.cancellation_other_deductions (case_id);

-- ---- guards -------------------------------------------------------------------------------------------------------------------------------
-- State machine + immutability of the case. After creation the whole calculated snapshot is frozen; only the state and the set-once
-- approval / execution / withdrawal details may change, and only along the legal transitions.
create function app.cancellation_cases_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: cancellation cases cannot be removed' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if new.state not in ('awaiting_approval', 'on_hold') or new.approved_by is not null or new.executed_by is not null or new.withdrawn_by is not null then
      raise exception 'SIGNATURE_INVALID: a cancellation case starts as awaiting approval or on hold' using errcode = '22023';
    end if;
    return new;
  end if;
  if old.state in ('completed', 'withdrawn') then
    raise exception 'SIGNATURE_INVALID: a finalised cancellation case cannot be changed' using errcode = '22023';
  end if;
  if new.id is distinct from old.id or new.booking_id is distinct from old.booking_id or new.customer_id is distinct from old.customer_id
     or new.plot_id is distinct from old.plot_id or new.booking_status_at_open is distinct from old.booking_status_at_open
     or new.origin is distinct from old.origin or new.red_approval_id is distinct from old.red_approval_id or new.reason is distinct from old.reason
     or new.paid_manual is distinct from old.paid_manual or new.paid_gateway is distinct from old.paid_gateway
     or new.paid_total is distinct from old.paid_total or new.paid_count is distinct from old.paid_count
     or new.commission_amount is distinct from old.commission_amount or new.commission_reason is distinct from old.commission_reason
     or new.gst_applicable is distinct from old.gst_applicable or new.gst_rate is distinct from old.gst_rate
     or new.gst_base_amount is distinct from old.gst_base_amount or new.gst_amount is distinct from old.gst_amount
     or new.total_deductions is distinct from old.total_deductions or new.refund_amount is distinct from old.refund_amount
     or new.shortfall_amount is distinct from old.shortfall_amount or new.input_fingerprint is distinct from old.input_fingerprint
     or new.initiated_by is distinct from old.initiated_by or new.initiated_at is distinct from old.initiated_at
     or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'SIGNATURE_INVALID: the calculated snapshot of a cancellation case cannot be changed (withdraw it and open a new case)' using errcode = '22023';
  end if;
  if new.state is distinct from old.state and not (
       (old.state = 'awaiting_approval' and new.state in ('approved', 'withdrawn'))
    or (old.state = 'on_hold' and new.state = 'withdrawn')
    or (old.state = 'approved' and new.state in ('completed', 'withdrawn'))
  ) then
    raise exception 'SIGNATURE_INVALID: a cancellation case cannot change from % to %', old.state, new.state using errcode = '22023';
  end if;
  if (new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at
      or new.approval_remark is distinct from old.approval_remark) and not (old.state = 'awaiting_approval' and new.state = 'approved') then
    raise exception 'SIGNATURE_INVALID: the approval details are written once, at approval' using errcode = '22023';
  end if;
  if (new.executed_by is distinct from old.executed_by or new.executed_at is distinct from old.executed_at) and not (old.state = 'approved' and new.state = 'completed') then
    raise exception 'SIGNATURE_INVALID: the execution details are written once, by Cancel & Release' using errcode = '22023';
  end if;
  if (new.withdrawn_by is distinct from old.withdrawn_by or new.withdrawn_at is distinct from old.withdrawn_at
      or new.withdrawn_reason is distinct from old.withdrawn_reason) and new.state <> 'withdrawn' then
    raise exception 'SIGNATURE_INVALID: the withdrawal details are written once, at withdrawal' using errcode = '22023';
  end if;
  -- a case can only complete together with the booking cancellation (same transaction; the booking guard needs the trusted marker)
  if new.state = 'completed' and not exists (select 1 from public.bookings b where b.id = new.booking_id and b.status = 'cancelled') then
    raise exception 'SIGNATURE_INVALID: a case can only be completed together with the booking cancellation' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger cancellation_cases_a_guard before insert or update or delete on public.cancellation_cases for each row execute function app.cancellation_cases_guard();
create trigger cancellation_cases_no_truncate before truncate on public.cancellation_cases for each statement execute function app.deny_financial_change();

-- Children: insert-only, and only while the case has not been approved; never updated or removed.
create function app.cancellation_children_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_state text; v_approved timestamptz;
begin
  select c.state, c.approved_at into v_state, v_approved from public.cancellation_cases c where c.id = new.case_id;
  if v_state is null or v_state not in ('awaiting_approval', 'on_hold') or v_approved is not null then
    raise exception 'SIGNATURE_INVALID: deductions can only be recorded while the case is being opened' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger cancellation_fees_a_guard before insert on public.cancellation_government_fees for each row execute function app.cancellation_children_guard();
create trigger cancellation_others_a_guard before insert on public.cancellation_other_deductions for each row execute function app.cancellation_children_guard();
create trigger cancellation_fees_no_change before update or delete on public.cancellation_government_fees for each row execute function app.deny_financial_change();
create trigger cancellation_fees_no_truncate before truncate on public.cancellation_government_fees for each statement execute function app.deny_financial_change();
create trigger cancellation_others_no_change before update or delete on public.cancellation_other_deductions for each row execute function app.deny_financial_change();
create trigger cancellation_others_no_truncate before truncate on public.cancellation_other_deductions for each statement execute function app.deny_financial_change();

-- Integrity at COMMIT: the stored total must equal commission + GST + every government fee + every other deduction. No code path can
-- commit a case whose figures do not add up (the children are inserted after the case row in the same transaction).
create function app.cancellation_case_consistent(p_case_id uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
declare c public.cancellation_cases; v_fees numeric; v_others numeric;
begin
  select * into c from public.cancellation_cases x where x.id = p_case_id;
  if not found then return; end if;
  select coalesce(sum(f.amount), 0) into v_fees from public.cancellation_government_fees f where f.case_id = p_case_id;
  select coalesce(sum(o.amount), 0) into v_others from public.cancellation_other_deductions o where o.case_id = p_case_id;
  if c.total_deductions <> c.commission_amount + c.gst_amount + v_fees + v_others then
    raise exception 'SIGNATURE_INVALID: the deductions of this cancellation case do not add up' using errcode = '22023';
  end if;
end;
$$;
create function app.cancellation_consistency_trg() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'cancellation_cases' then
    perform app.cancellation_case_consistent(new.id);
  else
    perform app.cancellation_case_consistent(new.case_id);
  end if;
  return null;
end;
$$;
create constraint trigger cancellation_cases_consistent after insert on public.cancellation_cases
  deferrable initially deferred for each row execute function app.cancellation_consistency_trg();
create constraint trigger cancellation_fees_consistent after insert on public.cancellation_government_fees
  deferrable initially deferred for each row execute function app.cancellation_consistency_trg();
create constraint trigger cancellation_others_consistent after insert on public.cancellation_other_deductions
  deferrable initially deferred for each row execute function app.cancellation_consistency_trg();

-- A booking can be cancelled only together with a COMPLETED case (deferred: the case is completed after the booking row in the same transaction).
create function app.booking_cancel_has_case() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.cancellation_cases c where c.booking_id = new.id and c.state = 'completed') then
    raise exception 'SIGNATURE_INVALID: a booking can only be cancelled through a completed cancellation case' using errcode = '22023';
  end if;
  return null;
end;
$$;
create constraint trigger bookings_cancel_needs_case after update of status on public.bookings
  deferrable initially deferred for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function app.booking_cancel_has_case();

-- ---- audit (established row-change convention: the signed-in Super Admin is the actor) ---------------------------------------------------------
create trigger cancellation_cases_audit after insert or update on public.cancellation_cases for each row execute function app.audit_row_change('id');
create trigger cancellation_fees_audit after insert on public.cancellation_government_fees for each row execute function app.audit_row_change('id');
create trigger cancellation_others_audit after insert on public.cancellation_other_deductions for each row execute function app.audit_row_change('id');

-- ---- derived refund summary (CALCULATED / APPROVED refund only: paid / remaining / status arrive with 3D-D) ------------------------------------
create view public.cancellation_refund_summary with (security_invoker = true) as
  select c.id as case_id, c.booking_id, c.customer_id, c.state,
         c.paid_total as amount_paid, c.total_deductions,
         c.refund_amount as calculated_refund_amount,
         case when c.state in ('approved', 'completed') then c.refund_amount end as approved_refund_amount,
         c.shortfall_amount
  from public.cancellation_cases c;

-- ---- RLS (default deny) and grants ---------------------------------------------------------------------------------------------------------------
-- View: the Super Admin, or a holder of accounts.view (scope all) who can also see the booking under the existing bookings RLS. Customers,
-- advisors and investors see nothing. Writes: none for end users (the 3D-B / 3D-C functions are the only write path).
alter table public.cancellation_cases enable row level security;
alter table public.cancellation_government_fees enable row level security;
alter table public.cancellation_other_deductions enable row level security;
create policy cancellation_cases_select on public.cancellation_cases for select to authenticated
  using (app.is_super_admin() or (
    app.has_permission('accounts', 'view') and coalesce(app.data_scope('accounts'), '') = 'all'
    and exists (select 1 from public.bookings b where b.id = cancellation_cases.booking_id)));
create policy cancellation_fees_select on public.cancellation_government_fees for select to authenticated
  using (exists (select 1 from public.cancellation_cases c where c.id = cancellation_government_fees.case_id));
create policy cancellation_others_select on public.cancellation_other_deductions for select to authenticated
  using (exists (select 1 from public.cancellation_cases c where c.id = cancellation_other_deductions.case_id));
grant select on public.cancellation_cases, public.cancellation_government_fees, public.cancellation_other_deductions to authenticated;
grant select on public.cancellation_refund_summary to authenticated;
