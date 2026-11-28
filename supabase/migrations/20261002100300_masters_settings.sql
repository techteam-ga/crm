-- SIGNATURE · Week 1 · Migration 4/7 — ranks, masters, settings.
-- Refs: FR-SET-008, FR-SET-001..003/006 (columns only), FR-AUT-005/006 (values); SRS Table 7, 20.
-- Percentage / target columns are created nullable and are NOT populated in Week 1.

create table public.ranks (
  id                    uuid primary key default gen_random_uuid(),
  level                 smallint not null unique check (level >= 1),
  code                  extensions.citext not null unique,
  name                  text not null,
  direct_pct            numeric(5,2) check (direct_pct is null or direct_pct between 0 and 100),
  leadership_pct        numeric(5,2) check (leadership_pct is null or leadership_pct between 0 and 100),
  review_period_months  smallint check (review_period_months is null or review_period_months > 0),
  is_active             boolean not null default true,
  created_by            uuid references public.users (id) on delete restrict,
  updated_by            uuid references public.users (id) on delete restrict,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table public.master_types (
  key         text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  label       text not null,
  created_at  timestamptz not null default now()
);

-- meta jsonb is explicitly approved (schema plan §3.7) for per-type attributes.
create table public.master_items (
  id           uuid primary key default gen_random_uuid(),
  master_type  text not null references public.master_types (key) on delete restrict,
  label        text not null check (length(btrim(label)) > 0),
  code         text,
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  meta         jsonb not null default '{}'::jsonb check (jsonb_typeof(meta) = 'object'),
  created_by   uuid references public.users (id) on delete restrict,
  updated_by   uuid references public.users (id) on delete restrict,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index master_items_type_label_idx on public.master_items (master_type, lower(label));
create index master_items_type_idx on public.master_items (master_type, sort_order);

-- Key/value configuration. is_placeholder = value is a temporary development default that is
-- awaiting client confirmation (it must not be treated as a business rule).
-- (Schema plan called the grouping column "group"; renamed `category` — "group" is a reserved word.)
create table public.settings (
  key             text primary key check (key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  value           jsonb not null,
  category        text,
  description     text,
  is_placeholder  boolean not null default false,
  created_by      uuid references public.users (id) on delete restrict,
  updated_by      uuid references public.users (id) on delete restrict,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create trigger ranks_touch before update on public.ranks
  for each row execute function app.touch_updated_at();
create trigger ranks_stamp before insert or update on public.ranks
  for each row execute function app.stamp_actor();
create trigger master_items_touch before update on public.master_items
  for each row execute function app.touch_updated_at();
create trigger master_items_stamp before insert or update on public.master_items
  for each row execute function app.stamp_actor();
create trigger settings_touch before update on public.settings
  for each row execute function app.touch_updated_at();
create trigger settings_stamp before insert or update on public.settings
  for each row execute function app.stamp_actor();

alter table public.ranks        enable row level security;
alter table public.master_types enable row level security;
alter table public.master_items enable row level security;
alter table public.settings     enable row level security;
