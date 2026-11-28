-- SIGNATURE · Finance Phase 2 / G7 — LATE PAYMENT PENALTY (FR-ACC-005, FR-SET-004, BRD P39 "Settings › Late Penalty", CD-9).
-- BRD: "Late payment penalty is optional; the Admin enables/disables and configures it from Settings." / "applied only if enabled in Settings".
-- PLACEHOLDER (client to confirm, CD-9): the rule is OFF by default; the rule shapes offered are 'flat' (a fixed rupee amount per late instalment)
-- and 'percent_of_instalment' (a percentage of the instalment amount); one penalty per late instalment, charged once, after a grace period
-- (default 0 days). None of these values is a business rule the client has stated.
--   * The penalty is applied ONLY by the daily EMI check, and only while finance.penalty_enabled is true.
--   * It is recorded as a ledger DEBIT of type 'penalty' (a charge to the customer; PLACEHOLDER convention CD-19) in an append-only table.
--   * Nothing existing is changed: instalments, payments, receipts and earlier ledger rows are untouched; EMI colours do not depend on penalties.
-- System-generated ledger rows have no human poster, so ledger_entries.posted_by becomes NULLable (the existing rows are unchanged).

alter table public.ledger_entries alter column posted_by drop not null;

-- ---- settings (all PLACEHOLDER) --------------------------------------------------------------------------------------------------------------
insert into public.settings (key, value, category, description, is_placeholder) values
  ('finance.penalty_enabled', 'false'::jsonb, 'finance',
   'PLACEHOLDER – client to confirm (CD-9). Late payment penalty on/off (FR-ACC-005). OFF by default: nothing is charged until the Super Admin enables it.', true),
  ('finance.penalty_rule_type', '"flat"'::jsonb, 'finance',
   'PLACEHOLDER – client to confirm (CD-9). Penalty rule: "flat" (fixed rupees per late instalment) or "percent_of_instalment".', true),
  ('finance.penalty_value', '0'::jsonb, 'finance',
   'PLACEHOLDER – client to confirm (CD-9). Rupees (flat) or percent (percent_of_instalment). 0 = nothing is charged even when enabled.', true),
  ('finance.penalty_grace_days', '0'::jsonb, 'finance',
   'PLACEHOLDER – client to confirm (CD-9). Whole days after the due date before an instalment is considered late for the penalty.', true)
on conflict (key) do nothing;

-- ---- permission module for the Settings page (view / edit; nobody but the Super Admin by default) -----------------------------------------------
insert into public.permission_modules (key, label, sort_order, released, srs_refs)
values ('settings_penalty', 'Settings - Late Penalty', 246, true, 'FR-ACC-005, FR-SET-004; P39 (Settings: Super Admin by default)')
on conflict (key) do nothing;

insert into app.audit_actions (action, description) values ('finance.penalty_applied', 'The daily check charged late-payment penalties');

-- ---- ledger extension --------------------------------------------------------------------------------------------------------------------------
insert into public.ledger_entry_types (entry_type, side, is_placeholder, description) values
  ('penalty', 'debit', true,
   'PLACEHOLDER - AWAITING CLIENT CONFIRMATION (CD-9, CD-19). A late-payment penalty is a charge to the customer, so it is a debit on the customer-account view.');
alter table public.ledger_entries drop constraint ledger_entries_source_type_check;
alter table public.ledger_entries add constraint ledger_entries_source_type_check
  check (source_type in ('payment', 'refund_payment', 'payment_reversal', 'late_penalty'));

-- ---- late_penalties (append-only; ONE per instalment) -------------------------------------------------------------------------------------------
create table public.late_penalties (
  id           uuid primary key default gen_random_uuid(),
  instalment_id uuid not null unique,
  booking_id   uuid not null,
  customer_id  uuid not null,
  amount       numeric(14,2) not null check (amount > 0),
  as_of        date not null,
  rule_type    text not null check (rule_type in ('flat', 'percent_of_instalment')),
  rule_value   numeric(14,2) not null check (rule_value > 0),   -- snapshot of the setting used, so history never depends on a later change
  created_at   timestamptz not null default now(),
  unique (id, booking_id, customer_id, amount),
  foreign key (instalment_id, booking_id, customer_id) references public.emi_instalments (id, booking_id, customer_id) on delete restrict
);
create index late_penalties_booking_idx on public.late_penalties (booking_id);
create trigger late_penalties_no_change before update or delete on public.late_penalties for each row execute function app.deny_financial_change();
create trigger late_penalties_no_truncate before truncate on public.late_penalties for each statement execute function app.deny_financial_change();

create function app.penalty_requires_ledger() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.ledger_entries l where l.source_type = 'late_penalty' and l.source_id = new.id and l.leg = 'main') then
    raise exception 'SIGNATURE_INVALID: a late penalty must have its ledger entry' using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger late_penalties_ledger_required after insert on public.late_penalties
  deferrable initially deferred for each row execute function app.penalty_requires_ledger();

create or replace function app.ledger_matches_source() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.source_type = 'payment' then
    if new.entry_type in ('refund', 'payment_reversal', 'penalty') or not exists (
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
  elsif new.source_type = 'late_penalty' then
    if new.entry_type <> 'penalty' or not exists (
      select 1 from public.late_penalties l
      where l.id = new.source_id and l.booking_id = new.booking_id and l.customer_id = new.customer_id and l.amount = new.amount
    ) then
      raise exception 'SIGNATURE_INVALID: a ledger entry must match its late penalty' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

-- ---- applying the penalty (called by the daily check; no-op while disabled) ------------------------------------------------------------------------
create function app.apply_late_penalties(p_as_of date) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_enabled boolean; v_type text; v_value numeric; v_grace integer;
  i record; v_amt numeric(14,2); v_id uuid; v_n integer := 0;
begin
  select coalesce(s.value = 'true'::jsonb, false) into v_enabled from public.settings s where s.key = 'finance.penalty_enabled';
  if not coalesce(v_enabled, false) then return 0; end if;
  select s.value #>> '{}' into v_type from public.settings s where s.key = 'finance.penalty_rule_type';
  select coalesce((s.value #>> '{}')::numeric, 0) into v_value from public.settings s where s.key = 'finance.penalty_value';
  select coalesce((s.value #>> '{}')::numeric, 0)::integer into v_grace from public.settings s where s.key = 'finance.penalty_grace_days';
  if v_type not in ('flat', 'percent_of_instalment') or coalesce(v_value, 0) <= 0 then return 0; end if;

  for i in
    select e.id, e.booking_id, e.customer_id, e.amount
    from public.emi_instalments e
    left join (select instalment_id, sum(amount) as paid from public.emi_allocations
               where not app.payment_is_reversed(payment_id) group by instalment_id) a on a.instalment_id = e.id
    where e.due_date + greatest(coalesce(v_grace, 0), 0) < p_as_of
      and coalesce(a.paid, 0) < e.amount
      and not exists (select 1 from public.bookings b where b.id = e.booking_id and b.status = 'cancelled')
      and not exists (select 1 from public.late_penalties lp where lp.instalment_id = e.id)
    order by e.booking_id, e.seq
  loop
    v_amt := case v_type when 'flat' then round(v_value, 2) else round(i.amount * v_value / 100, 2) end;
    continue when v_amt <= 0;
    insert into public.late_penalties (instalment_id, booking_id, customer_id, amount, as_of, rule_type, rule_value)
    values (i.id, i.booking_id, i.customer_id, v_amt, p_as_of, v_type, round(v_value, 2))
    returning id into v_id;
    insert into public.ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by)
    values (i.customer_id, i.booking_id, 'penalty', v_amt, 'late_penalty', v_id, null);
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    perform app.write_audit('finance.penalty_applied', null, null, 'success', 'emi_check_runs', p_as_of::text,
                            jsonb_build_object('run_date', p_as_of, 'penalties', v_n), null, null);
  end if;
  return v_n;
end;
$$;
revoke all on function app.apply_late_penalties(date) from public;

-- The daily check = the 3C check (unchanged, copied) + the penalty step, in the same transaction. The returned document is unchanged.
create or replace function app.run_emi_daily_check(p_as_of date) returns jsonb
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

  perform app.apply_late_penalties(p_as_of);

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

-- ---- Settings > Late Penalty (P39): the ONLY read / write path --------------------------------------------------------------------------------------
create function public.rpc_penalty_settings() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v jsonb;
begin
  if auth.uid() is null or not app.has_permission('settings_penalty', 'view') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to view the late penalty settings' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'enabled', coalesce((select s.value = 'true'::jsonb from public.settings s where s.key = 'finance.penalty_enabled'), false),
    'ruleType', coalesce((select s.value #>> '{}' from public.settings s where s.key = 'finance.penalty_rule_type'), 'flat'),
    'value', coalesce((select (s.value #>> '{}')::numeric from public.settings s where s.key = 'finance.penalty_value'), 0),
    'graceDays', coalesce((select (s.value #>> '{}')::integer from public.settings s where s.key = 'finance.penalty_grace_days'), 0),
    'isPlaceholder', true) into v;
  return v;
end;
$$;
revoke all on function public.rpc_penalty_settings() from public;
grant execute on function public.rpc_penalty_settings() to authenticated;

create function public.rpc_update_penalty_settings(p_enabled boolean, p_rule_type text, p_value numeric, p_grace_days integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not app.has_permission('settings_penalty', 'edit') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to change the late penalty settings' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'SIGNATURE_INVALID: choose whether the late penalty is enabled' using errcode = '22023';
  end if;
  if p_rule_type is null or p_rule_type not in ('flat', 'percent_of_instalment') then
    raise exception 'SIGNATURE_INVALID: the rule must be flat or percent_of_instalment' using errcode = '22023';
  end if;
  if p_value is null or p_value < 0 or p_value <> round(p_value, 2) or p_value > 999999999999.99 then
    raise exception 'SIGNATURE_INVALID: the value must be zero or more with at most 2 decimal places' using errcode = '22023';
  end if;
  if p_rule_type = 'percent_of_instalment' and p_value > 100 then
    raise exception 'SIGNATURE_INVALID: a percentage cannot exceed 100' using errcode = '22023';
  end if;
  if p_enabled and p_value <= 0 then
    raise exception 'SIGNATURE_INVALID: set a value above zero before enabling the penalty' using errcode = '22023';
  end if;
  if p_grace_days is null or p_grace_days < 0 or p_grace_days > 365 then
    raise exception 'SIGNATURE_INVALID: grace days must be between 0 and 365' using errcode = '22023';
  end if;
  -- (the settings row trigger audits actor, key, old and new value; unchanged values write nothing)
  update public.settings set value = to_jsonb(p_enabled) where key = 'finance.penalty_enabled' and value is distinct from to_jsonb(p_enabled);
  update public.settings set value = to_jsonb(p_rule_type) where key = 'finance.penalty_rule_type' and value is distinct from to_jsonb(p_rule_type);
  update public.settings set value = to_jsonb(p_value) where key = 'finance.penalty_value' and value is distinct from to_jsonb(p_value);
  update public.settings set value = to_jsonb(p_grace_days) where key = 'finance.penalty_grace_days' and value is distinct from to_jsonb(p_grace_days);
  return public.rpc_penalty_settings();
end;
$$;
revoke all on function public.rpc_update_penalty_settings(boolean, text, numeric, integer) from public;
grant execute on function public.rpc_update_penalty_settings(boolean, text, numeric, integer) to authenticated;

-- ---- RLS ---------------------------------------------------------------------------------------------------------------------------------------
alter table public.late_penalties enable row level security;
create policy late_penalties_select on public.late_penalties for select to authenticated
  using (app.has_permission('accounts', 'view') and app.customer_in_accounts_scope(customer_id));
grant select on public.late_penalties to authenticated;
