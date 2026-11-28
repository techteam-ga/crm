-- SIGNATURE · Week 1 · Migration 5/7 — append-only audit log.
-- Refs: FR-AUT-007, SEC-09, SEC-13; SRS Table 20.

create table public.audit_logs (
  id           bigint generated always as identity primary key,
  occurred_at  timestamptz not null default now(),
  actor_id     uuid references public.users (id) on delete restrict,
  actor_login  text,
  action       text not null check (action ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  entity_type  text,
  entity_id    text,
  outcome      text not null default 'success' check (outcome in ('success', 'failure')),
  before       jsonb,
  after        jsonb,
  ip           inet,
  user_agent   text,
  request_id   text
);
create index audit_logs_occurred_idx on public.audit_logs (occurred_at desc);
create index audit_logs_actor_idx    on public.audit_logs (actor_id, occurred_at desc);
create index audit_logs_entity_idx   on public.audit_logs (entity_type, entity_id);
create index audit_logs_action_idx   on public.audit_logs (action, occurred_at desc);

-- Append-only: UPDATE / DELETE / TRUNCATE are rejected for every caller, including service role.
-- (A database superuser can still disable triggers; that is outside the application's reach.)
create function app.deny_audit_mutation() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_AUDIT_APPEND_ONLY: audit_logs rows cannot be % ', lower(tg_op)
    using errcode = '42501';
end;
$$;

create trigger audit_logs_no_update_delete before update or delete on public.audit_logs
  for each row execute function app.deny_audit_mutation();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function app.deny_audit_mutation();

alter table public.audit_logs enable row level security;

-- Table-change auditing for requests made with a user JWT (T-1). Writes with no JWT subject
-- (service role: create user, reset password, login events) are audited explicitly by the server.
-- Argument 0: comma-separated primary-key column names used to build entity_id.
create function app.audit_row_change() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := auth.uid();
  v_old      jsonb;
  v_new      jsonb;
  v_before   jsonb;
  v_after    jsonb;
  v_src      jsonb;
  v_pk       text;
  v_login    text;
  v_noise    text[] := array['updated_at', 'updated_by'];
begin
  if v_actor is null then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  v_src := coalesce(v_new, v_old);

  select string_agg(v_src ->> btrim(c), ':' order by ord) into v_pk
  from unnest(string_to_array(tg_argv[0], ',')) with ordinality as t(c, ord);

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(key, v_old -> key), jsonb_object_agg(key, v_new -> key)
      into v_before, v_after
    from jsonb_object_keys(v_new) as key
    where (v_old -> key) is distinct from (v_new -> key) and key <> all (v_noise);
    if v_after is null then
      return new;  -- only bookkeeping columns changed
    end if;
  elsif tg_op = 'INSERT' then
    v_after := v_new;
  else
    v_before := v_old;
  end if;

  select u.user_id::text into v_login from public.users u where u.id = v_actor;

  insert into public.audit_logs (actor_id, actor_login, action, entity_type, entity_id, before, after)
  values (
    v_actor, v_login,
    tg_table_name || '.' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    tg_table_name, v_pk, v_before, v_after
  );

  return case tg_op when 'DELETE' then old else new end;
end;
$$;

create trigger users_audit after insert or update or delete on public.users
  for each row execute function app.audit_row_change('id');
create trigger roles_audit after insert or update or delete on public.roles
  for each row execute function app.audit_row_change('id');
create trigger role_permissions_audit after insert or update or delete on public.role_permissions
  for each row execute function app.audit_row_change('role_id,module_key');
create trigger role_action_grants_audit after insert or update or delete on public.role_action_grants
  for each row execute function app.audit_row_change('role_id,action_key');
create trigger ranks_audit after insert or update or delete on public.ranks
  for each row execute function app.audit_row_change('id');
create trigger master_items_audit after insert or update or delete on public.master_items
  for each row execute function app.audit_row_change('id');
create trigger settings_audit after insert or update or delete on public.settings
  for each row execute function app.audit_row_change('key');
