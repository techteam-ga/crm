-- SIGNATURE · Week 3 / Sub-milestone 3F-A1 — PROJECT EXPENSES FOUNDATION: add + list + view ONLY. LOCAL; not pushed.
-- Refs: FR-ACC-001 ("... project expenses"), Table 14 P32 (Expenses › Project Expenses), Table 20 (`project_expenses`: project, head, amount),
--       Table 9 (no Expenses row: grants below are PROVISIONAL), SEC-09, SEC-13; docs/WEEK_3F_FINANCE_CLOSURE_PLAN.md.
-- WHAT THIS DOES NOT DO (open client decisions — nothing below resolves them):
--   CD-16a  NO edit, NO delete, NO void: the SRS lists Edit/Delete (P32) but not their semantics. Until the client answers, rows cannot be
--           changed or removed by anybody (a trigger refuses it, also for the table owner); the later lifecycle is a new migration.
--   CD-16b  NO expense-head values are seeded (the master type exists, EMPTY). The client supplies the list.
--   CD-16c  NO date / description / reference / payment mode / attachment / approval: the SRS gives only project, head, amount.
--   CD-16d  the role grants below are PROVISIONAL defaults (data, editable by the Super Admin), not a client-confirmed matrix.
--   CD-2/CD-9  no price, outstanding or penalty. Expenses are PROJECT accounting: they never touch payments, ledger entries, receipts,
--           the receipt counter, EMI allocations, the customer ledger, booking totals or gateway transactions.
-- Additive only: no existing row is modified; no backfill.

-- ---- master type (data): the heads come from the client --------------------------------------------------------------------------------
insert into public.master_types (key, label) values ('expense_head', 'Expense Heads') on conflict (key) do nothing;

-- ---- permission module (data) ------------------------------------------------------------------------------------------------------------
-- Released now (view + add exist). edit / delete are NOT implemented: no code path, UI or API uses them in 3F-A1.
insert into public.permission_modules (key, label, sort_order, released, srs_refs)
values ('expenses', 'Project Expenses', 45, true, 'FR-ACC-001; Table 14 P32 (no Table 9 row: provisional grants, CD-16d)')
on conflict (key) do nothing;
update public.permission_modules set released = true where key = 'expenses';
-- PROVISIONAL grants (CD-16d pending): Accounts may view + add, Management may view. Super Admin has implicit access. Edit/Delete are
-- granted to nobody because they are not implemented. On a fresh database the roles do not exist yet at migration time (seed.sql adds
-- the same rows); on an existing database this inserts them. Idempotent.
insert into public.role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope)
select r.id, 'expenses', true, (r.name = 'Accounts'), false, false, 'all'
from public.roles r where r.name in ('Accounts', 'Management')
on conflict (role_id, module_key) do nothing;

-- ---- project_expenses ---------------------------------------------------------------------------------------------------------------------
create table public.project_expenses (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects (id) on delete restrict,         -- Table 20: project
  expense_head_id  uuid not null references public.master_items (id) on delete restrict,      -- Table 20: head (an expense_head master item)
  amount           numeric(14,2) not null check (amount > 0),                                 -- Table 20: amount; exact INR, never rounded
  -- technical: per-request key so a double submit / retry can never create a second row (same idea as payments)
  idempotency_key  uuid not null,
  created_by       uuid not null references public.users (id) on delete restrict,
  created_at       timestamptz not null default now()
);
create unique index project_expenses_idempotency_idx on public.project_expenses (created_by, idempotency_key);
create index project_expenses_project_idx on public.project_expenses (project_id, created_at desc);
create index project_expenses_head_idx on public.project_expenses (expense_head_id);

-- The head must be an ACTIVE expense_head master item WHEN THE EXPENSE IS CREATED. Only INSERT is checked: a head deactivated later does not
-- invalidate (or change) the historical rows that reference it.
create function app.project_expenses_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_ok boolean;
begin
  select (m.master_type = 'expense_head' and m.is_active) into v_ok from public.master_items m where m.id = new.expense_head_id;
  if not coalesce(v_ok, false) then
    raise exception 'SIGNATURE_INVALID: the expense head must be an active Expense Head' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger project_expenses_a_guard before insert on public.project_expenses for each row execute function app.project_expenses_guard();

-- No edit / delete / void exists yet (CD-16a): refuse them for EVERY writer, including the table owner and the service role.
create function app.project_expenses_no_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: project expenses cannot be edited or removed yet (the edit / delete rule is awaiting a client decision)' using errcode = '42501';
end;
$$;
create trigger project_expenses_no_change before update or delete on public.project_expenses for each row execute function app.project_expenses_no_change();
create trigger project_expenses_no_truncate before truncate on public.project_expenses for each statement execute function app.project_expenses_no_change();

-- Audit (established row-change convention): the creating user is the actor.
create trigger project_expenses_audit after insert on public.project_expenses for each row execute function app.audit_row_change('id');

-- ---- the ONE creation path -----------------------------------------------------------------------------------------------------------------
-- Needs expenses.add with scope 'all' (fails closed otherwise) and plots.view (the project must be visible to the caller, as for bookings).
-- Every project that exists is eligible: the project model has no status / active flag, so no such rule is invented here.
create function public.rpc_add_project_expense(p_project_id uuid, p_expense_head_id uuid, p_amount numeric, p_idempotency_key uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  e       public.project_expenses;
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
  if not app.has_permission('plots', 'view') or not exists (select 1 from public.projects p where p.id = p_project_id) then
    raise exception 'SIGNATURE_NOT_FOUND: project not found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('expense:' || v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into e from public.project_expenses x where x.created_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if e.project_id = p_project_id and e.expense_head_id = p_expense_head_id and e.amount = p_amount then
      return jsonb_build_object('id', e.id, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different expense' using errcode = '55000';
  end if;

  -- (head validity is enforced by the insert trigger, in the same transaction)
  insert into public.project_expenses (project_id, expense_head_id, amount, idempotency_key, created_by)
  values (p_project_id, p_expense_head_id, p_amount, p_idempotency_key, v_actor)
  returning * into e;
  return jsonb_build_object('id', e.id, 'replayed', false);
end;
$$;
revoke all on function public.rpc_add_project_expense(uuid, uuid, numeric, uuid) from public;
grant execute on function public.rpc_add_project_expense(uuid, uuid, numeric, uuid) to authenticated;

-- ---- derived total per project (never stored) -----------------------------------------------------------------------------------------------
-- expense_count = number of rows; total_amount = their exact sum. There is no void state yet, so every row counts.
create view public.project_expense_totals with (security_invoker = true) as
  select project_id, count(*)::integer as expense_count, sum(amount)::numeric(14,2) as total_amount
  from public.project_expenses group by project_id;

-- ---- RLS (default deny) and grants -----------------------------------------------------------------------------------------------------------
alter table public.project_expenses enable row level security;
create policy project_expenses_select on public.project_expenses for select to authenticated
  using (app.has_permission('expenses', 'view') and coalesce(app.data_scope('expenses'), '') = 'all');
-- SELECT only. No INSERT / UPDATE / DELETE for end users: the one write path is rpc_add_project_expense.
grant select on public.project_expenses to authenticated;
grant select on public.project_expense_totals to authenticated;
