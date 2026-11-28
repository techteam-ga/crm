-- SIGNATURE · Week 4 / Milestone 4H — INVESTORS (Investor Form with optional Sponsor Code, payment verification, sponsor 5%, investor dashboard data).
-- Refs: FR-INV-001..005, FR-INV-009..011, FR-COM-010, FR-ASC-007, Table 9 (Investor Management), Table 14 P26–P28, Figure 8, Figure 12.
--
-- PLACEHOLDER DEFAULTS (client to confirm; OI-1, OI-2, OI-3, OI-8, OI-9):
--   * Payment is recorded MANUALLY (no online payment for investors, OI-2). The investor's returns are NOT modelled (format pending, OI-1): the dashboard shows
--     status and amount invested only.
--   * A Sponsor Code on the Investor Form must belong to an active associate that holds a Sponsor Code (OI-8 default: SPA and above).
--   * The sponsor earns `commission.sponsor_investor_pct` (5%) of the investment ONCE, when the payment is marked Received & Verified (FR-COM-010), through the
--     normal payout workflow. Later top-ups are separate investments and each earns it (OI-9 default).
--   * An investor who also sells earns no commission (OI-3 default: nothing is generated for investors).
--   * Verifying = special action `investment.verify` (Super Admin by default; grantable to other roles). The Investor login is an ordinary user in an
--     investor-panel role, linked by the Super Admin (never created here).

create table public.investor_code_counters (
  series text primary key, prefix text not null, pad_width smallint not null, last_seq bigint not null default 0, is_placeholder boolean not null
);
insert into public.investor_code_counters (series, prefix, pad_width, is_placeholder) values ('default', 'DEV-INV-', 6, true) on conflict do nothing;
revoke all on public.investor_code_counters from public, anon, authenticated;
alter table public.investor_code_counters enable row level security;

create table public.investors (
  id              uuid primary key default gen_random_uuid(),
  investor_code   extensions.citext not null unique,
  full_name       text not null check (full_name = btrim(full_name) and length(full_name) between 1 and 120),
  mobile          text check (mobile is null or mobile ~ '^[0-9]{10,15}$'),
  email           text check (email is null or (email = btrim(email) and length(email) between 3 and 254 and email like '_%@_%')),
  user_id         uuid unique references public.users (id) on delete restrict,
  status          text not null default 'active' check (status in ('active', 'inactive')),
  created_by      uuid not null references public.users (id) on delete restrict,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index investors_mobile_idx on public.investors (mobile) where mobile is not null;

create table public.investments (
  id                    uuid primary key default gen_random_uuid(),
  investor_id           uuid not null references public.investors (id) on delete restrict,
  project_id            uuid references public.projects (id) on delete restrict,
  amount                numeric(14,2) not null check (amount > 0),
  sponsor_code_entered  text,
  sponsor_associate_id  uuid references public.associates (id) on delete restrict,
  payment_status        text not null default 'pending' check (payment_status in ('pending', 'received_verified')),
  payment_reference     text check (payment_reference is null or length(payment_reference) between 1 and 100),
  verified_by           uuid references public.users (id) on delete restrict,
  verified_at           timestamptz,
  note                  text check (note is null or length(note) <= 500),
  idempotency_key       uuid not null,
  created_by            uuid not null references public.users (id) on delete restrict,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check ((payment_status = 'received_verified') = (verified_at is not null and verified_by is not null)),
  check (sponsor_code_entered is null or sponsor_associate_id is not null)
);
create unique index investments_idem_idx on public.investments (created_by, idempotency_key);
create index investments_investor_idx on public.investments (investor_id, created_at desc);
create index investments_sponsor_idx on public.investments (sponsor_associate_id) where sponsor_associate_id is not null;

alter table public.commissions add constraint commissions_investment_fk foreign key (investment_id) references public.investments (id) on delete restrict;

create function app.investments_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: investments are never deleted' using errcode = '42501';
  end if;
  if new.investor_id is distinct from old.investor_id or new.amount is distinct from old.amount or new.project_id is distinct from old.project_id
     or new.sponsor_associate_id is distinct from old.sponsor_associate_id or new.sponsor_code_entered is distinct from old.sponsor_code_entered
     or new.created_by is distinct from old.created_by or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'SIGNATURE_INVALID: the investment details cannot be changed' using errcode = '42501';
  end if;
  if old.payment_status = 'received_verified' then
    raise exception 'SIGNATURE_CONFLICT: a verified investment is final' using errcode = '55000';
  end if;
  return new;
end;
$$;
create trigger investments_guard before update or delete on public.investments for each row execute function app.investments_guard();
create function app.investors_guard() returns trigger
language plpgsql set search_path = ''
as $$
declare v_panel text; v_ok boolean;
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: investors are never deleted' using errcode = '42501';
  end if;
  if new.investor_code is distinct from old.investor_code or new.created_by is distinct from old.created_by then
    raise exception 'SIGNATURE_INVALID: the Investor Code cannot be changed' using errcode = '42501';
  end if;
  if new.user_id is distinct from old.user_id and new.user_id is not null then
    select r.panel, (u.status = 'active' and r.is_active) into v_panel, v_ok from public.users u join public.roles r on r.id = u.role_id where u.id = new.user_id;
    if v_panel is distinct from 'investor' or not coalesce(v_ok, false) then
      raise exception 'SIGNATURE_INVALID: only an active user in the investor panel can be linked to an investor' using errcode = '22023';
    end if;
    if auth.uid() is not null and not app.is_super_admin() then
      raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can link an investor login' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger investors_guard before update or delete on public.investors for each row execute function app.investors_guard();
create trigger investors_touch before update on public.investors for each row execute function app.touch_updated_at();
create trigger investments_touch before update on public.investments for each row execute function app.touch_updated_at();
create trigger investors_audit after insert or update on public.investors for each row execute function app.audit_row_change('id');
create trigger investments_audit after insert or update on public.investments for each row execute function app.audit_row_change('id');

-- ---- visibility -----------------------------------------------------------------------------------------------------------------------------------
-- all: every investor; own: the investor's own record (login link) — an Advisor sees only the REFERRAL list through rpc_my_referrals (no amounts).
create function app.investor_visible(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_permission('investors', 'view') and case app.data_scope('investors')
    when 'all' then true
    when 'own' then p_user_id is not null and p_user_id = auth.uid()
    else false
  end
$$;
alter table public.investors enable row level security;
alter table public.investments enable row level security;
create policy investors_select on public.investors for select to authenticated using (app.investor_visible(user_id));
create policy investments_select on public.investments for select to authenticated
  using (exists (select 1 from public.investors i where i.id = investor_id));
revoke all on public.investors, public.investments from public, anon, authenticated;
grant select on public.investors, public.investments to authenticated;

-- ---- write paths ---------------------------------------------------------------------------------------------------------------------------------
-- Investor Form (P26): investors.add with full scope. Creates (or reuses by mobile) the investor and records the investment as PENDING.
create function public.rpc_create_investment(
  p_full_name text, p_mobile text, p_email text, p_amount numeric, p_project_id uuid, p_sponsor_code text, p_note text, p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  v_name   text := btrim(coalesce(p_full_name, ''));
  v_mobile text := nullif(btrim(coalesce(p_mobile, '')), '');
  v_email  text := nullif(btrim(coalesce(p_email, '')), '');
  v_code   text := nullif(upper(btrim(coalesce(p_sponsor_code, ''))), '');
  inv      public.investors;
  inm      public.investments;
  c        public.investor_code_counters;
  v_spons  uuid;
begin
  if v_actor is null or not app.has_permission('investors', 'add') or coalesce(app.data_scope('investors'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to record investments' using errcode = '42501';
  end if;
  if p_idempotency_key is null then raise exception 'SIGNATURE_INVALID: a request key is required' using errcode = '22023'; end if;
  if v_name = '' or length(v_name) > 120 then raise exception 'SIGNATURE_INVALID: enter the investor''s name' using errcode = '22023'; end if;
  if v_mobile is not null and v_mobile !~ '^[0-9]{10,15}$' then raise exception 'SIGNATURE_INVALID: enter a valid mobile number (digits only)' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'SIGNATURE_INVALID: enter an investment amount above 0 with at most 2 decimals' using errcode = '22023';
  end if;
  if p_project_id is not null and not exists (select 1 from public.projects p where p.id = p_project_id) then
    raise exception 'SIGNATURE_NOT_FOUND: project not found' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('investment:' || v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into inm from public.investments x where x.created_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if inm.amount = p_amount and inm.sponsor_code_entered is not distinct from v_code then
      return jsonb_build_object('id', inm.id, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different investment' using errcode = '55000';
  end if;

  if v_code is not null then
    select a.id into v_spons from public.associates a join public.ranks r on r.id = a.rank_id
     where a.sponsor_code = v_code and a.approval_status = 'approved' and a.status = 'active' and r.level >= app.sponsor_min_level();
    if v_spons is null then
      raise exception 'SIGNATURE_INVALID: this Sponsor Code is not valid' using errcode = '22023';
    end if;
  end if;

  if v_mobile is not null then
    select * into inv from public.investors x where x.mobile = v_mobile;
  end if;
  if inv.id is null then
    update public.investor_code_counters set last_seq = last_seq + 1 where series = 'default' returning * into c;
    insert into public.investors (investor_code, full_name, mobile, email, created_by)
    values (c.prefix || lpad(c.last_seq::text, c.pad_width, '0'), v_name, v_mobile, v_email, v_actor) returning * into inv;
  end if;
  if inv.status <> 'active' then
    raise exception 'SIGNATURE_CONFLICT: this investor is inactive' using errcode = '55000';
  end if;
  insert into public.investments (investor_id, project_id, amount, sponsor_code_entered, sponsor_associate_id, note, idempotency_key, created_by)
  values (inv.id, p_project_id, p_amount, v_code, v_spons, nullif(btrim(coalesce(p_note, '')), ''), p_idempotency_key, v_actor) returning * into inm;
  return jsonb_build_object('id', inm.id, 'investorId', inv.id, 'investorCode', inv.investor_code::text, 'replayed', false);
end;
$$;

-- Mark the payment Received & Verified (FR-INV-011): only then the sponsor's commission is generated (FR-COM-010).
create function public.rpc_verify_investment(p_id uuid, p_reference text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  inm   public.investments;
  v_ref text := btrim(coalesce(p_reference, ''));
  v_pct numeric := app.setting_numeric('commission.sponsor_investor_pct', 5);
  s     public.associates;
begin
  if auth.uid() is null or not app.has_action('investment.verify') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to verify investor payments' using errcode = '42501';
  end if;
  if v_ref = '' or length(v_ref) > 100 then
    raise exception 'SIGNATURE_INVALID: enter the payment reference (at most 100 characters)' using errcode = '22023';
  end if;
  select * into inm from public.investments x where x.id = p_id for update;
  if not found then raise exception 'SIGNATURE_NOT_FOUND: investment not found' using errcode = 'P0002'; end if;
  if inm.payment_status = 'received_verified' then
    return jsonb_build_object('id', p_id, 'changed', false);
  end if;
  update public.investments set payment_status = 'received_verified', payment_reference = v_ref, verified_by = auth.uid(), verified_at = now() where id = p_id;
  if inm.sponsor_associate_id is not null then
    select * into s from public.associates a where a.id = inm.sponsor_associate_id;
    insert into public.commissions (associate_id, source_associate_id, type, rank_id, pct, base, amount, investment_id)
    values (s.id, s.id, 'sponsor', s.rank_id, v_pct, inm.amount, round(inm.amount * v_pct / 100, 2), inm.id)
    on conflict do nothing;
  end if;
  return jsonb_build_object('id', p_id, 'changed', true);
end;
$$;

-- Link / unlink the investor's login (Super Admin only; never creates a user).
create function public.rpc_set_investor_login(p_id uuid, p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_super_admin() then
    raise exception 'SIGNATURE_FORBIDDEN: only a Super Admin can link an investor login' using errcode = '42501';
  end if;
  if p_user_id is not null and exists (select 1 from public.investors i where i.user_id = p_user_id and i.id <> p_id) then
    raise exception 'SIGNATURE_CONFLICT: this login is already linked to another investor' using errcode = '55000';
  end if;
  update public.investors set user_id = p_user_id where id = p_id;
  if not found then raise exception 'SIGNATURE_NOT_FOUND: investor not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', p_id, 'userId', p_user_id);
end;
$$;

-- An associate's own REFERRAL list (FR-INV scope "Own referrals"): who joined with his Sponsor Code and the payment status. NO amounts.
create function public.rpc_my_referrals() returns table (investment_id uuid, investor_name text, invested_on date, payment_status text)
language plpgsql stable security definer set search_path = ''
as $$
declare v_assoc uuid := app.current_associate_id();
begin
  if auth.uid() is null or not app.has_permission('investors', 'view') or v_assoc is null then
    return;
  end if;
  return query
    select i.id, v.full_name, (i.created_at at time zone 'Asia/Kolkata')::date, i.payment_status
    from public.investments i join public.investors v on v.id = i.investor_id
    where i.sponsor_associate_id = v_assoc order by i.created_at desc;
end;
$$;

update public.permission_modules set released = true where key = 'investors';

revoke all on function app.investments_guard() from public;
revoke all on function app.investors_guard() from public;
revoke all on function app.investor_visible(uuid) from public;
grant execute on function app.investor_visible(uuid) to authenticated, service_role;
revoke all on function public.rpc_create_investment(text, text, text, numeric, uuid, text, text, uuid) from public;
revoke all on function public.rpc_verify_investment(uuid, text) from public;
revoke all on function public.rpc_set_investor_login(uuid, uuid) from public;
revoke all on function public.rpc_my_referrals() from public;
grant execute on function public.rpc_create_investment(text, text, text, numeric, uuid, text, text, uuid) to authenticated;
grant execute on function public.rpc_verify_investment(uuid, text) to authenticated;
grant execute on function public.rpc_set_investor_login(uuid, uuid) to authenticated;
grant execute on function public.rpc_my_referrals() to authenticated;
