-- SIGNATURE · Week 1 · Migration 1/7 — extensions, schema `app`, generic trigger helpers.
-- Refs: DATABASE_SCHEMA_PLAN §1, §5.

create extension if not exists citext with schema extensions;

-- Internal helper schema. Functions here are SECURITY DEFINER with a pinned search_path.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- Least privilege: tables created by later migrations are NOT automatically readable by
-- anon/authenticated (Supabase's default privileges would grant them). Each migration
-- grants exactly what its RLS policies need. service_role keeps Supabase's defaults.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

create function app.touch_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Stamps created_by / updated_by from the caller's JWT. A NULL auth.uid() (service role,
-- migrations, seeds) leaves the columns as supplied.
create function app.stamp_actor() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
    new.updated_by := coalesce(new.updated_by, auth.uid());
  else
    new.created_by := old.created_by;
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  end if;
  return new;
end;
$$;
