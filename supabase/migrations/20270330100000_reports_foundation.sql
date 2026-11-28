-- Phase 5 (G14 + G15): Reports & Dashboard module + Online Payments reconciliation (PGW-005).
-- Refs: FR-RPT-001..005 (BRD 9.15, Table 9 "Reports"), FR-PGW-005 (reconcile with gateway settlements), FR-PGW-006 (Test Connection audit).
--
-- PLACEHOLDER DEFAULTS (client to confirm): BRD Table 9 states Reports cells as text ("Accounts reports", "Sales / inventory", "Own / team") that
-- cannot be expressed as View / Add / Edit / Delete without guessing. They are expressed here as three narrow special actions on top of the
-- `reports` module view grant:
--   report.financial  Collection, Outstanding and Accounts reports      -> Management, Accounts (and Super Admin implicitly)
--   report.payout     Payout report                                      -> Management, Accounts
--   report.sales      Sales / inventory report                           -> Management, Sales Admin
-- Advisor ("Own / team") and Investor ("Own") get NO reports grant: they keep their own dashboard widgets only (no cross-person report).
-- Report DATA is always read through the caller's own RLS-scoped client from existing tables / views: no new table feeds a report, so a report
-- can never show a row the caller could not already see on the underlying list. (On a fresh database supabase/seed.sql carries the same rows.)

update public.permission_modules set released = true where key = 'reports';

insert into public.permission_actions (key, module_key, label, srs_refs)
select v.key, v.module_key, v.label, v.srs_refs
from (values
  ('report.financial', 'reports', 'View / export Collection, Outstanding and Accounts reports', 'FR-RPT-001, 002; Table 9 (Accounts reports); PLACEHOLDER'),
  ('report.payout',    'reports', 'View / export the Payout report',                            'FR-RPT-001, 002; PLACEHOLDER'),
  ('report.sales',     'reports', 'View / export the Sales and Inventory report',               'FR-RPT-001, 002; Table 9 (Sales / inventory); PLACEHOLDER')
) as v(key, module_key, label, srs_refs)
where exists (select 1 from public.permission_modules m where m.key = v.module_key)
on conflict (key) do nothing;

insert into public.role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope)
select r.id, 'reports', true, false, false, false, 'all'
from public.roles r
where r.name in ('Accounts', 'Sales Admin') and not r.is_system
  and exists (select 1 from public.permission_modules m where m.key = 'reports')
on conflict (role_id, module_key) do nothing;

insert into public.role_action_grants (role_id, action_key)
select r.id, v.action_key
from (values
  ('Management', 'report.financial'), ('Management', 'report.payout'), ('Management', 'report.sales'),
  ('Accounts', 'report.financial'), ('Accounts', 'report.payout'),
  ('Sales Admin', 'report.sales')
) as v(role_name, action_key)
join public.roles r on r.name = v.role_name and not r.is_system
where exists (select 1 from public.permission_actions a where a.key = v.action_key)
on conflict (role_id, action_key) do nothing;

-- Audit registry (SEC-09): one insert per action, write_audit is NOT redefined.
insert into app.audit_actions (action, description) values
  ('pg.reconciled', 'An online payment was marked reconciled against the gateway settlement'),
  ('gateway.connection_tested', 'Settings > Payment Gateway: Test Connection was run');

-- ---- Online Payments reconciliation (FR-PGW-005) -------------------------------------------------------------------------------------------
-- A reconciliation is a NOTE that Accounts compared a transaction with the gateway settlement. It changes no money and no transaction status
-- (the CRM never posts a payment on this path; late / ambiguous successes stay needs_review, CD-23). Append-only, one per transaction.
create table public.pg_reconciliations (
  id                 uuid primary key default gen_random_uuid(),
  pg_transaction_id  uuid not null unique references public.pg_transactions (id) on delete restrict,
  note               text not null check (note = btrim(note) and length(note) between 3 and 500),
  status_at_time     text not null,
  reconciled_by      uuid not null references public.users (id) on delete restrict,
  reconciled_at      timestamptz not null default now()
);
create trigger pg_reconciliations_no_change before update or delete on public.pg_reconciliations
  for each row execute function app.deny_financial_change();
create trigger pg_reconciliations_no_truncate before truncate on public.pg_reconciliations
  for each statement execute function app.deny_financial_change();

alter table public.pg_reconciliations enable row level security;
create policy pg_reconciliations_select on public.pg_reconciliations for select to authenticated
  using (app.has_permission('online_payments', 'view') and coalesce(app.data_scope('online_payments'), '') = 'all');
grant select on public.pg_reconciliations to authenticated;   -- SELECT only: the function below is the only write path

create function public.rpc_reconcile_pg_transaction(p_transaction_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_status text; v_row public.pg_reconciliations; v_login text;
begin
  if auth.uid() is null or not app.has_action('payment.reconcile') or not app.has_permission('online_payments', 'view')
     or coalesce(app.data_scope('online_payments'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to reconcile online payments' using errcode = '42501';
  end if;
  if p_note is null or btrim(p_note) = '' or length(btrim(p_note)) < 3 or length(btrim(p_note)) > 500 then
    raise exception 'SIGNATURE_INVALID: enter a reconciliation note of 3 to 500 characters' using errcode = '22023';
  end if;
  select t.status into v_status from public.pg_transactions t where t.id = p_transaction_id;
  if v_status is null then
    raise exception 'SIGNATURE_NOT_FOUND: online payment not found' using errcode = 'P0002';
  end if;
  if v_status = 'created' then
    raise exception 'SIGNATURE_INVALID: an order that has not been attempted cannot be reconciled' using errcode = '22023';
  end if;
  if exists (select 1 from public.pg_reconciliations r where r.pg_transaction_id = p_transaction_id) then
    raise exception 'SIGNATURE_CONFLICT: this online payment is already reconciled' using errcode = '55000';
  end if;
  insert into public.pg_reconciliations (pg_transaction_id, note, status_at_time, reconciled_by)
  values (p_transaction_id, btrim(p_note), v_status, auth.uid())
  returning * into v_row;
  select u.user_id::text into v_login from public.users u where u.id = auth.uid();
  perform app.write_audit('pg.reconciled', auth.uid(), v_login, 'success', 'pg_transactions', p_transaction_id::text,
                          jsonb_build_object('status', v_status, 'note_length', length(v_row.note)), null, null);
  return jsonb_build_object('id', v_row.id, 'reconciled_at', v_row.reconciled_at, 'status', v_status);
end;
$$;
revoke all on function public.rpc_reconcile_pg_transaction(uuid, text) from public;
grant execute on function public.rpc_reconcile_pg_transaction(uuid, text) to authenticated;

-- Test Connection (G15): the server runs the adapter health check and records WHO ran it and the outcome. No credential is ever passed.
create function public.rpc_audit_gateway_test(p_actor uuid, p_adapter text, p_ok boolean, p_ip inet, p_ua text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_login text;
begin
  if p_adapter not in ('fake', 'razorpay', 'none') then
    raise exception 'SIGNATURE_INVALID: bad adapter' using errcode = '22023';
  end if;
  select u.user_id::text into v_login from public.users u where u.id = p_actor;
  perform app.write_audit('gateway.connection_tested', p_actor, v_login, case when p_ok then 'success' else 'failure' end,
                          'settings', 'payments.gateway', jsonb_build_object('adapter', p_adapter, 'ok', p_ok), p_ip, p_ua);
end;
$$;
revoke all on function public.rpc_audit_gateway_test(uuid, text, boolean, inet, text) from public;
grant execute on function public.rpc_audit_gateway_test(uuid, text, boolean, inet, text) to service_role;
