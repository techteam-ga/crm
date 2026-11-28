-- SIGNATURE · Finance Phase 2 / G5 — PROJECT EXPENSE LIFECYCLE: date + description, EDIT, VOID (BRD P32 "Add Expense · Edit · Delete", FR-ACC-001, SEC-13).
-- Resolves CD-16a/16b(c) WITH PLACEHOLDERS (the user approved building client-blocked items with placeholders; every choice is listed in
-- docs/IMPLEMENTATION_PLAN.md §9 and docs/CLIENT_DECISIONS_REQUIRED.md):
--   * "Delete" means VOID: a soft, reasoned, audited state. A row is NEVER hard-deleted (a trigger refuses DELETE for every writer).
--   * Voided rows stay visible (greyed) but are excluded from project_expense_totals.
--   * Edit changes head / amount / date / description only; the project, creator and idempotency key are immutable; a voided row is final.
--   * PLACEHOLDER grants: Accounts may edit (expenses.edit); void (expenses.delete) is left to the Super Admin until the client decides (CD-16d).
-- Additive: no existing expense row is modified (legacy rows keep expense_date NULL; the generated effective_date falls back to the recorded day in IST).

alter table public.project_expenses
  add column expense_date date,
  add column description  text check (description is null or (description = btrim(description) and length(description) between 1 and 500)),
  add column status       text not null default 'active' check (status in ('active', 'voided')),
  add column updated_at   timestamptz,
  add column updated_by   uuid references public.users (id) on delete restrict,
  add column voided_at    timestamptz,
  add column voided_by    uuid references public.users (id) on delete restrict,
  add column void_reason  text check (void_reason is null or (void_reason = btrim(void_reason) and length(void_reason) between 3 and 500)),
  add constraint project_expenses_void_check check (
    (status = 'voided') = (voided_at is not null and voided_by is not null and void_reason is not null)
  );
-- the day an expense belongs to: its own date, else the day it was recorded (India time) - used by the date filter and the exports
alter table public.project_expenses
  add column effective_date date generated always as (coalesce(expense_date, (created_at at time zone 'Asia/Kolkata')::date)) stored;
create index project_expenses_effective_date_idx on public.project_expenses (effective_date desc);

-- ---- audit registry -----------------------------------------------------------------------------------------------------------------------
insert into app.audit_actions (action, description) values
  ('expense.voided', 'A project expense was voided (soft; reason recorded)');

-- ---- guard: no hard delete ever; updates only inside the trusted lifecycle functions -----------------------------------------------------------
drop trigger project_expenses_no_change on public.project_expenses;
create function app.project_expenses_change_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: project expenses cannot be edited or removed directly (expenses are voided, never deleted)' using errcode = '42501';
  end if;
  if coalesce(current_setting('app.expense_via', true), '') <> 'lifecycle' then
    raise exception 'SIGNATURE_INVALID: project expenses cannot be edited or removed directly (use the edit / void functions)' using errcode = '42501';
  end if;
  if new.project_id is distinct from old.project_id or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'SIGNATURE_INVALID: the project, creator and request key of an expense cannot be changed' using errcode = '22023';
  end if;
  if old.status = 'voided' then
    raise exception 'SIGNATURE_INVALID: a voided expense is final' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger project_expenses_change_guard before update or delete on public.project_expenses for each row execute function app.project_expenses_change_guard();
-- the edit trail: before / after of every change (the insert is already audited)
create trigger project_expenses_audit_update after update on public.project_expenses for each row execute function app.audit_row_change('id');

-- ---- ADD (now with date + description; the 4-argument form keeps working through the defaults) ----------------------------------------------
drop function public.rpc_add_project_expense(uuid, uuid, numeric, uuid);
create function public.rpc_add_project_expense(
  p_project_id uuid, p_expense_head_id uuid, p_amount numeric, p_idempotency_key uuid,
  p_expense_date date default null, p_description text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  e       public.project_expenses;
  v_desc  text := nullif(btrim(coalesce(p_description, '')), '');
  v_date  date := coalesce(p_expense_date, app.today_ist());
begin
  if v_actor is null or not app.has_permission('expenses', 'add') or coalesce(app.data_scope('expenses'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to add project expenses' using errcode = '42501';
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
  if v_desc is not null and length(v_desc) > 500 then
    raise exception 'SIGNATURE_INVALID: the description is too long' using errcode = '22023';
  end if;
  if v_date > app.today_ist() then
    raise exception 'SIGNATURE_INVALID: the expense date cannot be in the future' using errcode = '22023';
  end if;
  if not app.has_permission('plots', 'view') or not exists (select 1 from public.projects p where p.id = p_project_id) then
    raise exception 'SIGNATURE_NOT_FOUND: project not found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('expense:' || v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into e from public.project_expenses x where x.created_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if e.project_id = p_project_id and e.expense_head_id = p_expense_head_id and e.amount = p_amount
       and e.expense_date is not distinct from v_date and e.description is not distinct from v_desc then
      return jsonb_build_object('id', e.id, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different expense' using errcode = '55000';
  end if;

  insert into public.project_expenses (project_id, expense_head_id, amount, idempotency_key, created_by, expense_date, description)
  values (p_project_id, p_expense_head_id, p_amount, p_idempotency_key, v_actor, v_date, v_desc)
  returning * into e;
  return jsonb_build_object('id', e.id, 'replayed', false);
end;
$$;
revoke all on function public.rpc_add_project_expense(uuid, uuid, numeric, uuid, date, text) from public;
grant execute on function public.rpc_add_project_expense(uuid, uuid, numeric, uuid, date, text) to authenticated;

-- ---- EDIT (expenses.edit, scope all). Head / amount / date / description. ------------------------------------------------------------------
create function public.rpc_edit_project_expense(
  p_id uuid, p_expense_head_id uuid, p_amount numeric, p_expense_date date, p_description text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  e       public.project_expenses;
  v_desc  text := nullif(btrim(coalesce(p_description, '')), '');
  v_ok    boolean;
begin
  if v_actor is null or not app.has_permission('expenses', 'edit') or coalesce(app.data_scope('expenses'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to edit project expenses' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) or p_amount > 999999999999.99 then
    raise exception 'SIGNATURE_INVALID: the amount must be above zero with at most 2 decimal places' using errcode = '22023';
  end if;
  if v_desc is not null and length(v_desc) > 500 then
    raise exception 'SIGNATURE_INVALID: the description is too long' using errcode = '22023';
  end if;
  if p_expense_date is null or p_expense_date > app.today_ist() then
    raise exception 'SIGNATURE_INVALID: the expense date is required and cannot be in the future' using errcode = '22023';
  end if;
  select * into e from public.project_expenses x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: expense not found' using errcode = 'P0002';
  end if;
  if e.status = 'voided' then
    raise exception 'SIGNATURE_CONFLICT: a voided expense cannot be edited' using errcode = '55000';
  end if;
  if p_expense_head_id is distinct from e.expense_head_id then
    select (m.master_type = 'expense_head' and m.is_active) into v_ok from public.master_items m where m.id = p_expense_head_id;
    if not coalesce(v_ok, false) then
      raise exception 'SIGNATURE_INVALID: the expense head must be an active Expense Head' using errcode = '22023';
    end if;
  end if;
  perform set_config('app.expense_via', 'lifecycle', true);
  update public.project_expenses
     set expense_head_id = p_expense_head_id, amount = p_amount, expense_date = p_expense_date, description = v_desc,
         updated_at = now(), updated_by = v_actor
   where id = p_id;
  perform set_config('app.expense_via', '', true);
  return jsonb_build_object('id', p_id);
end;
$$;
revoke all on function public.rpc_edit_project_expense(uuid, uuid, numeric, date, text) from public;
grant execute on function public.rpc_edit_project_expense(uuid, uuid, numeric, date, text) to authenticated;

-- ---- VOID (expenses.delete, scope all). Soft; reason required; irreversible; excluded from totals. -------------------------------------------
create function public.rpc_void_project_expense(p_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  e        public.project_expenses;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_login  text;
begin
  if v_actor is null or not app.has_permission('expenses', 'delete') or coalesce(app.data_scope('expenses'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to void project expenses' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'SIGNATURE_INVALID: a reason of 3 to 500 characters is required' using errcode = '22023';
  end if;
  select * into e from public.project_expenses x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: expense not found' using errcode = 'P0002';
  end if;
  if e.status = 'voided' then
    return jsonb_build_object('id', p_id, 'already_voided', true);
  end if;
  perform set_config('app.expense_via', 'lifecycle', true);
  update public.project_expenses
     set status = 'voided', voided_at = now(), voided_by = v_actor, void_reason = v_reason, updated_at = now(), updated_by = v_actor
   where id = p_id;
  perform set_config('app.expense_via', '', true);
  select u.user_id::text into v_login from public.users u where u.id = v_actor;
  perform app.write_audit('expense.voided', v_actor, v_login, 'success', 'project_expenses', p_id::text,
                          jsonb_build_object('amount', e.amount, 'reason_length', length(v_reason)), null, null);
  return jsonb_build_object('id', p_id, 'already_voided', false);
end;
$$;
revoke all on function public.rpc_void_project_expense(uuid, text) from public;
grant execute on function public.rpc_void_project_expense(uuid, text) to authenticated;

-- ---- voided rows leave the totals -----------------------------------------------------------------------------------------------------------
create or replace view public.project_expense_totals with (security_invoker = true) as
  select project_id, count(*)::integer as expense_count, sum(amount)::numeric(14,2) as total_amount
  from public.project_expenses where status = 'active' group by project_id;

-- ---- PLACEHOLDER grants (CD-16d): Accounts may edit; void is Super-Admin-only until decided. (seed.sql carries the same for fresh databases.) --
update public.role_permissions rp set can_edit = true
from public.roles r where r.id = rp.role_id and r.name = 'Accounts' and rp.module_key = 'expenses';
