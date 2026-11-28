-- TEST-ONLY. Minimal stand-in for the parts of Supabase that our migrations depend on, so the
-- migrations can be executed in PGlite when Docker / the real local Supabase stack is unavailable.
-- It is NOT a migration and is never applied to a real database. It does not prove anything about
-- GoTrue, PostgREST or the real Supabase role configuration — see supabase/README.md.
create schema if not exists extensions;
create schema if not exists auth;

create table auth.users (
  id         uuid primary key default gen_random_uuid(),
  email      text,
  created_at timestamptz not null default now()
);

-- Same definition Supabase uses (reads the JWT claim PostgREST sets per request).
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

grant usage on schema public, auth, extensions to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Supabase's default privileges on new public objects (our migration 1 then revokes them again).
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- Supabase Storage stand-in (metadata tables only; no object storage is emulated — see supabase/README.md).
create schema if not exists storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
