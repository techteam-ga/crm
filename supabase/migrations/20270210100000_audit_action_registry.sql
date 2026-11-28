-- Phase 0 / B5: ONE audit-action registry (SEC-09). Until now every migration that added an audit action re-created app.write_audit with a
-- hard-coded allow-list (four copies), so a careless copy could silently DROP an earlier action. From here on write_audit reads the allow-list
-- from app.audit_actions; a future migration adds an action with a single `insert into app.audit_actions` and never redefines the function.
-- The seeded set is EXACTLY the union allowed by the latest definition (20270103100000_refund_payments) - nothing added, nothing removed -
-- plus the new 'export.generated' action used by the Phase 1 list exports.
-- app.audit_actions is not exposed to PostgREST (schema app) and has RLS enabled with NO policy and NO grant: invisible to every end user.

create table app.audit_actions (
  action      text primary key check (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  description text,
  added_at    timestamptz not null default now()
);
alter table app.audit_actions enable row level security;
revoke all on app.audit_actions from public;

insert into app.audit_actions (action) values
  ('auth.login_success'), ('auth.login_failed'), ('auth.logout'), ('auth.password_changed'), ('auth.password_reset'),
  ('auth.account_locked'), ('auth.account_unlocked'), ('auth.session_expired'),
  ('users.deactivated'), ('users.reactivated'),
  ('customer_documents.accessed'),
  ('receipts.accessed'),
  ('emi.status_changed'), ('emi.red_requested'), ('emi.daily_check_completed'),
  ('pg.status_changed'), ('pg.payment_posted'), ('pg.rechecked'),
  ('cancellation.executed'),
  ('cancellation.refund_recorded');
insert into app.audit_actions (action, description) values
  ('export.generated', 'A list / ledger export (Excel or PDF) was generated');

create or replace function app.write_audit(
  p_action text, p_actor uuid, p_login text, p_outcome text,
  p_entity_type text, p_entity_id text, p_meta jsonb, p_ip inet, p_ua text
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from app.audit_actions a where a.action = p_action) then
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

-- Export audit (called by the server AFTER the caller passed the list's own permission check). Metadata keeps only the export name,
-- format and row count - never filter values that could carry personal data beyond what the list already shows.
create function public.rpc_audit_export(p_actor uuid, p_export text, p_format text, p_rows integer, p_ip inet, p_ua text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_login text;
begin
  if p_export !~ '^[a-z_]{1,40}$' or p_format not in ('xlsx', 'pdf') then
    raise exception 'SIGNATURE_INVALID: bad export request' using errcode = '22023';
  end if;
  select u.user_id::text into v_login from public.users u where u.id = p_actor;
  perform app.write_audit('export.generated', p_actor, v_login, 'success', 'export', p_export,
                          jsonb_build_object('export', p_export, 'format', p_format, 'rows', p_rows), p_ip, p_ua);
end;
$$;
revoke all on function public.rpc_audit_export(uuid, text, text, integer, inet, text) from public;
grant execute on function public.rpc_audit_export(uuid, text, text, integer, inet, text) to service_role;
