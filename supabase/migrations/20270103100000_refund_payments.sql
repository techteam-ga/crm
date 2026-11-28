-- SIGNATURE · Week 3 / Sub-milestone 3D-D — Refund payments (client decisions Q2 and Q3 are FINAL).
-- Q2: the refund may be recorded by the Super Admin AND by Accounts (explicit special action, least privilege); every other role is denied.
-- Q3: every recorded refund part creates a DEBIT entry in the customer ledger (the existing ledger is extended, no second ledger).
--
-- Additive only. No existing booking, plot, payment, ledger entry, receipt, receipt counter, EMI row, gateway row, expense or cancellation case
-- is modified or backfilled. Reference data added by this migration (all justified by Q2 / Q3):
--   * permission_actions: 'cancellation.record_refund' (module accounts)               -- Q2: an explicit grantable action
--   * role_action_grants: that action granted to the role named 'Accounts' (if present)  -- Q2: Accounts may record; Super Admin has it implicitly
--   * ledger_entry_types: 'refund' = debit                                              -- Q3: the refund Debit mapping
-- A refund payment is NOT an incoming CRM payment: no row in `payments`, no Money Receipt, no receipt number, no gateway call.
-- Hardening: app.booking_paid_basis no longer executes for `authenticated` (its SECURITY DEFINER callers keep working).

-- ---- hardening: the amount-paid helper is for the workflow functions only --------------------------------------------------------
revoke execute on function app.booking_paid_basis(uuid) from authenticated;

-- ---- Q2: the explicit permission -----------------------------------------------------------------------------------------------------
-- On a fresh database the module and the roles do not exist yet at migration time (seed.sql adds the same rows); on an existing database this inserts them.
insert into public.permission_actions (key, module_key, label, srs_refs)
select 'cancellation.record_refund', m.key, 'Record refund payment',
       'Client decision Q2 (Super Admin and Accounts); refund recording after Cancel & Release'
from public.permission_modules m where m.key = 'accounts'
on conflict (key) do nothing;
insert into public.role_action_grants (role_id, action_key)
select r.id, 'cancellation.record_refund' from public.roles r where r.name = 'Accounts'
on conflict (role_id, action_key) do nothing;

-- ---- Q3: ledger extension (type mapping + source) ---------------------------------------------------------------------------------------
insert into public.ledger_entry_types (entry_type, side, is_placeholder, description) values
  ('refund', 'debit', false,
   'Client decision Q3 (final): a recorded refund payment is a DEBIT in the customer ledger. Existing credits (payments) are untouched.')
on conflict (entry_type) do nothing;

-- ledger_entries.source_type may now also be 'refund_payment' (the existing check is located by its definition, then replaced by a named one).
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.ledger_entries'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) = 'CHECK ((source_type = ''payment''::text))'
  loop
    execute format('alter table public.ledger_entries drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.ledger_entries add constraint ledger_entries_source_type_check check (source_type in ('payment', 'refund_payment'));

-- ---- refund_payments: append-only parts of ONE refund (the completed cancellation case) -------------------------------------------------------
-- Fields are exactly those frozen for 3D-D: amount, date, manual transfer reference (optional), the per-request key, the recorder and the time.
-- No payment mode / bank details: the client has not defined them (question Q10), so nothing is invented as a mandatory rule.
create table public.refund_payments (
  id               uuid primary key default gen_random_uuid(),
  case_id          uuid not null references public.cancellation_cases (id) on delete restrict,
  amount           numeric(14,2) not null check (amount > 0),
  paid_on          date not null,
  reference        text check (reference is null or (reference = btrim(reference) and length(reference) between 1 and 100)),
  idempotency_key  uuid not null,
  recorded_by      uuid not null references public.users (id) on delete restrict,
  recorded_at      timestamptz not null default now()
);
create unique index refund_payments_idempotency_idx on public.refund_payments (recorded_by, idempotency_key);
create index refund_payments_case_idx on public.refund_payments (case_id, recorded_at, id);

-- The cap and the state rule are DATABASE rules for every writer: the case must be completed, a refund must be due, and the parts can never add up to
-- more than the approved refund. The case row is locked first, so two concurrent parts cannot both pass the check.
create function app.refund_payments_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare c public.cancellation_cases; v_paid numeric(14,2);
begin
  select * into c from public.cancellation_cases x where x.id = new.case_id for update;
  if not found or c.state <> 'completed' then
    raise exception 'SIGNATURE_CONFLICT: refund payments can only be recorded for a completed cancellation case' using errcode = '55000';
  end if;
  if c.refund_amount is null or c.refund_amount <= 0 then
    raise exception 'SIGNATURE_CONFLICT: no refund is due for this cancellation case' using errcode = '55000';
  end if;
  select coalesce(sum(r.amount), 0) into v_paid from public.refund_payments r where r.case_id = new.case_id;
  if v_paid + new.amount > c.refund_amount then
    raise exception 'SIGNATURE_INVALID: refund payments cannot exceed the approved refund' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger refund_payments_a_guard before insert on public.refund_payments for each row execute function app.refund_payments_guard();
create trigger refund_payments_no_change before update or delete on public.refund_payments for each row execute function app.deny_financial_change();
create trigger refund_payments_no_truncate before truncate on public.refund_payments for each statement execute function app.deny_financial_change();
create trigger refund_payments_audit after insert on public.refund_payments for each row execute function app.audit_row_change('id');

-- A refund part can never be committed without its ledger Debit (checked at COMMIT, so no writer can skip it) ...
create function app.refund_requires_ledger() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.ledger_entries l where l.source_type = 'refund_payment' and l.source_id = new.id and l.leg = 'main') then
    raise exception 'SIGNATURE_INVALID: a refund payment must have its ledger entry' using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger refund_payments_ledger_required after insert on public.refund_payments
  deferrable initially deferred for each row execute function app.refund_requires_ledger();

-- ... and a ledger entry can only describe a real payment OR a real refund part (same booking, customer and amount). 'refund' entries exist only for
-- refund parts. The payment branch is exactly the 3A behaviour.
create or replace function app.ledger_matches_source() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.source_type = 'payment' then
    if new.entry_type = 'refund' or not exists (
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
  end if;
  return new;
end;
$$;

-- ---- audit: one explicit event per recorded refund part ----------------------------------------------------------------------------------------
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
    'emi.status_changed', 'emi.red_requested', 'emi.daily_check_completed',
    'pg.status_changed', 'pg.payment_posted', 'pg.rechecked',
    'cancellation.executed',
    'cancellation.refund_recorded'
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

-- ---- derived refund status (NO new lifecycle state, NO stored totals) ---------------------------------------------------------------------------
-- Only a COMPLETED case has a refund to pay: refunded / remaining / status are NULL for every other state.
--   approved refund = 0.00  -> refund_status 'paid' (the obligation is satisfied; no zero-value row exists or is allowed), remaining 0.00
--   refunded = 0             -> 'not_started'
--   0 < refunded < approved  -> 'partially_paid'
--   refunded = approved      -> 'paid'
-- (Columns are appended: the existing columns and their order are unchanged.)
create or replace view public.cancellation_refund_summary with (security_invoker = true) as
  select c.id as case_id, c.booking_id, c.customer_id, c.state,
         c.paid_total as amount_paid, c.total_deductions,
         c.refund_amount as calculated_refund_amount,
         case when c.state in ('approved', 'completed') then c.refund_amount end as approved_refund_amount,
         c.shortfall_amount,
         case when c.state = 'completed' then coalesce(r.paid, 0) end::numeric(14,2) as refunded_amount,
         case when c.state = 'completed' then c.refund_amount - coalesce(r.paid, 0) end::numeric(14,2) as remaining_amount,
         case when c.state <> 'completed' then null
              when c.refund_amount = 0 then 'paid'
              when coalesce(r.paid, 0) = 0 then 'not_started'
              when r.paid < c.refund_amount then 'partially_paid'
              else 'paid' end as refund_status,
         case when c.state = 'completed' then coalesce(r.n, 0) end::integer as refund_payment_count
  from public.cancellation_cases c
  left join (select rp.case_id, sum(rp.amount) as paid, count(*) as n from public.refund_payments rp group by rp.case_id) r on r.case_id = c.id;

-- ---- RLS (default deny) and grants -------------------------------------------------------------------------------------------------------------------
-- View: exactly who can view the case (the case's own policy applies inside the subquery). Writes: none for end users; the function below is the only path.
alter table public.refund_payments enable row level security;
create policy refund_payments_select on public.refund_payments for select to authenticated
  using (exists (select 1 from public.cancellation_cases c where c.id = refund_payments.case_id));
grant select on public.refund_payments to authenticated;

-- ---- THE write path: one transaction, all or nothing ---------------------------------------------------------------------------------------------
-- Returns {id, replayed, case_id, amount, refunded_amount, remaining_amount, refund_status}. A repeat of the same request (same recorder + key AND the
-- same details) returns the original part and writes nothing; the same key with different details is refused.
-- Lock order (global): plot -> booking -> case. Only the booking (share) and the case are needed here, in that order.
create function public.rpc_record_refund_payment(
  p_case_id uuid, p_amount numeric, p_paid_on date, p_reference text, p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_ref    text := nullif(btrim(coalesce(p_reference, '')), '');
  v_login  text;
  c        public.cancellation_cases;
  b        public.bookings;
  e        public.refund_payments;
  v_paid   numeric(14,2);
  v_id     uuid;
  v_total  numeric(14,2);
  v_remain numeric(14,2);
begin
  -- 1. who (Q2): the Super Admin, or a holder of the explicit action who can also see accounts (scope all) and bookings
  if v_actor is null or not (
       app.is_super_admin()
       or (app.has_action('cancellation.record_refund') and app.has_permission('accounts', 'view')
           and coalesce(app.data_scope('accounts'), '') = 'all' and app.has_permission('bookings', 'view'))
     ) then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to record refund payments' using errcode = '42501';
  end if;

  -- 2. what: the case must exist and be visible to the caller
  select * into c from public.cancellation_cases x where x.id = p_case_id;
  if found and not app.is_super_admin() then
    select * into b from public.bookings x where x.id = c.booking_id;
    if not found or not app.booking_in_scope(b.created_by, b.customer_id) then c := null; end if;
  end if;
  if c.id is null then
    raise exception 'SIGNATURE_NOT_FOUND: cancellation case not found' using errcode = 'P0002';
  end if;

  -- 3. input validation (never rounds: more than 2 decimals is refused)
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
  if p_paid_on is null then
    raise exception 'SIGNATURE_INVALID: the date the refund was paid is required' using errcode = '22023';
  end if;
  if v_ref is not null and length(v_ref) > 100 then
    raise exception 'SIGNATURE_INVALID: the reference is too long' using errcode = '22023';
  end if;

  -- 4. idempotency: serialise identical keys, then replay or refuse
  perform pg_advisory_xact_lock(hashtextextended('refund:' || v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into e from public.refund_payments x where x.recorded_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if e.case_id = p_case_id and e.amount = p_amount and e.paid_on = p_paid_on and e.reference is not distinct from v_ref then
      select coalesce(sum(r.amount), 0) into v_total from public.refund_payments r where r.case_id = p_case_id;
      return jsonb_build_object('id', e.id, 'replayed', true, 'case_id', p_case_id, 'amount', e.amount,
                                'refunded_amount', v_total, 'remaining_amount', c.refund_amount - v_total);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different refund payment' using errcode = '55000';
  end if;

  -- 5. state under the locks (booking share, then the case row): the case must be completed and a refund must be due
  select * into b from public.bookings x where x.id = c.booking_id for share;
  select * into c from public.cancellation_cases x where x.id = p_case_id for update;
  if c.state <> 'completed' then
    raise exception 'SIGNATURE_CONFLICT: refund payments can only be recorded for a completed cancellation case (this one is %)', c.state using errcode = '55000';
  end if;
  if c.refund_amount is null or c.refund_amount <= 0 then
    raise exception 'SIGNATURE_CONFLICT: no refund is due for this cancellation case' using errcode = '55000';
  end if;
  select coalesce(sum(r.amount), 0) into v_paid from public.refund_payments r where r.case_id = c.id;
  v_remain := c.refund_amount - v_paid;
  if v_remain <= 0 then
    raise exception 'SIGNATURE_CONFLICT: the refund has already been paid in full' using errcode = '55000';
  end if;
  if p_amount > v_remain then
    raise exception 'SIGNATURE_INVALID: the amount is more than the remaining refund (remaining %)', v_remain using errcode = '22023';
  end if;

  -- 6. write: the part, then its ledger Debit, then the audit event — one transaction; the deferred constraint proves part + Debit exist at commit
  insert into public.refund_payments (case_id, amount, paid_on, reference, idempotency_key, recorded_by)
  values (c.id, p_amount, p_paid_on, v_ref, p_idempotency_key, v_actor)
  returning id into v_id;

  insert into public.ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by)
  values (c.customer_id, c.booking_id, 'refund', p_amount, 'refund_payment', v_id, v_actor);

  v_total := v_paid + p_amount;
  select u.user_id::text into v_login from public.users u where u.id = v_actor;
  perform app.write_audit('cancellation.refund_recorded', v_actor, v_login, 'success', 'refund_payments', v_id::text,
    jsonb_build_object('case_id', c.id, 'booking_id', c.booking_id, 'customer_id', c.customer_id, 'refund_payment_id', v_id,
                       'amount', p_amount, 'paid_on', p_paid_on, 'approved_refund', c.refund_amount,
                       'cumulative_refunded', v_total, 'remaining_refund', c.refund_amount - v_total), null, null);

  return jsonb_build_object('id', v_id, 'replayed', false, 'case_id', c.id, 'amount', p_amount, 'refunded_amount', v_total,
                            'remaining_amount', c.refund_amount - v_total,
                            'refund_status', case when v_total = c.refund_amount then 'paid' else 'partially_paid' end);
end;
$$;
revoke all on function public.rpc_record_refund_payment(uuid, numeric, date, text, uuid) from public;
grant execute on function public.rpc_record_refund_payment(uuid, numeric, date, text, uuid) to authenticated;
