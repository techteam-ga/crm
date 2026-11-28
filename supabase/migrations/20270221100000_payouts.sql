-- SIGNATURE · Week 4 / Milestone 4F — PAYOUT WORKFLOW (Generated → Verified → Approved → Payable → Paid), payout statement.
-- Refs: FR-PAY-001 (stages), FR-PAY-002 (associate-wise statement), FR-PAY-004 (direct / leadership / incentive / sponsor lines kept separate),
--       Table 9 (Accounts: Verify / Approve; Management: Approve), Table 14 P31, API §14 (/payouts/{id}/verify · approve · payable · paid).
--
-- PLACEHOLDER DEFAULTS (client to confirm, Q-W4-39..47): one payout per associate per generation run, made of that associate's unpaid commission lines;
-- Verify = action payout.verify, Approve = payout.approve (the SAME person cannot verify and approve one payout), Payable and Paid = payout.pay
-- (Accounts by default), Generate = payout.generate (Accounts). A payout can be REJECTED with a reason before it is Payable: its lines return to
-- "generated". Paid needs a payment date and a reference. No partial payout, no minimum, no GST / TDS. A line flagged for review (cancelled booking) is not
-- paid out until the flag is resolved by a new run after review is cleared. Notifications to the approver are Week 5 (FR-PAY-003 not built).

-- (On a fresh database the modules / roles are created by supabase/seed.sql, which carries the same rows; here they are inserted only where the module exists.)
insert into public.permission_actions (key, module_key, label, srs_refs)
select v.key, v.module_key, v.label, v.srs_refs
from (values
  ('payout.generate', 'commission_payout', 'Generate payouts from unpaid commission', 'FR-PAY-001; PLACEHOLDER (Q-W4-39)'),
  ('payout.pay',      'commission_payout', 'Mark payout Payable / Paid',               'FR-PAY-001; PLACEHOLDER (Q-W4-40,41)')
) as v(key, module_key, label, srs_refs)
where exists (select 1 from public.permission_modules m where m.key = v.module_key)
on conflict (key) do nothing;
insert into public.role_action_grants (role_id, action_key)
select r.id, v.action_key from (values ('Accounts', 'payout.generate'), ('Accounts', 'payout.pay')) as v(role_name, action_key)
join public.roles r on r.name = v.role_name and not r.is_system
where exists (select 1 from public.permission_actions a where a.key = v.action_key)
on conflict (role_id, action_key) do nothing;

create table public.payouts (
  id                 uuid primary key default gen_random_uuid(),
  payout_no          bigint generated always as identity unique,
  associate_id       uuid not null references public.associates (id) on delete restrict,
  status             text not null default 'generated' check (status in ('generated', 'verified', 'approved', 'payable', 'paid', 'rejected')),
  total_amount       numeric(14,2) not null check (total_amount > 0),
  line_count         integer not null check (line_count > 0),
  generated_by       uuid not null references public.users (id) on delete restrict,
  generated_at       timestamptz not null default now(),
  verified_by        uuid references public.users (id) on delete restrict,
  verified_at        timestamptz,
  approved_by        uuid references public.users (id) on delete restrict,
  approved_at        timestamptz,
  payable_by         uuid references public.users (id) on delete restrict,
  payable_at         timestamptz,
  paid_by            uuid references public.users (id) on delete restrict,
  paid_at            timestamptz,
  paid_on            date,
  payment_reference  text check (payment_reference is null or length(payment_reference) between 1 and 100),
  rejected_by        uuid references public.users (id) on delete restrict,
  rejected_at        timestamptz,
  reject_reason      text check (reject_reason is null or length(reject_reason) between 1 and 500),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (verified_by is null or approved_by is null or verified_by <> approved_by),
  check ((status = 'paid') = (paid_on is not null and payment_reference is not null and paid_by is not null)),
  check ((status = 'rejected') = (reject_reason is not null))
);
create index payouts_associate_idx on public.payouts (associate_id, generated_at desc);
create index payouts_status_idx on public.payouts (status);
alter table public.commissions add constraint commissions_payout_fk foreign key (payout_id) references public.payouts (id) on delete restrict;
alter table public.commissions add constraint commissions_payout_status check ((status = 'generated') = (payout_id is null));
create index commissions_payout_idx on public.commissions (payout_id) where payout_id is not null;

create table public.payout_stage_history (
  id           uuid primary key default gen_random_uuid(),
  payout_id    uuid not null references public.payouts (id) on delete restrict,
  seq          integer not null check (seq >= 1),
  from_status  text,
  to_status    text not null,
  actor_id     uuid not null references public.users (id) on delete restrict,
  note         text,
  at           timestamptz not null default now(),
  unique (payout_id, seq)
);

create function app.payout_history_no_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'SIGNATURE_INVALID: payout history cannot be changed or removed' using errcode = '42501';
end;
$$;
create trigger payout_history_no_change before update or delete on public.payout_stage_history for each row execute function app.payout_history_no_change();
create trigger payout_history_no_truncate before truncate on public.payout_stage_history for each statement execute function app.payout_history_no_change();
create trigger payouts_no_delete before delete on public.payouts for each row execute function app.payout_history_no_change();
create trigger payouts_touch before update on public.payouts for each row execute function app.touch_updated_at();
create trigger payouts_audit after insert or update on public.payouts for each row execute function app.audit_row_change('id');
create trigger payout_history_audit after insert on public.payout_stage_history for each row execute function app.audit_row_change('id');

-- the status path is fixed; the database refuses any other jump (even from the owner)
create function app.payouts_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.associate_id is distinct from old.associate_id or new.total_amount is distinct from old.total_amount
     or new.line_count is distinct from old.line_count or new.generated_by is distinct from old.generated_by
     or new.generated_at is distinct from old.generated_at or new.payout_no is distinct from old.payout_no then
    raise exception 'SIGNATURE_INVALID: the payout amount and owner cannot be changed' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'generated' and new.status in ('verified', 'rejected'))
    or (old.status = 'verified'  and new.status in ('approved', 'rejected'))
    or (old.status = 'approved'  and new.status in ('payable', 'rejected'))
    or (old.status = 'payable'   and new.status = 'paid')) then
    raise exception 'SIGNATURE_CONFLICT: a payout cannot move from % to %', old.status, new.status using errcode = '55000';
  end if;
  if old.status in ('paid', 'rejected') then
    raise exception 'SIGNATURE_CONFLICT: this payout is closed' using errcode = '55000';
  end if;
  return new;
end;
$$;
create trigger payouts_guard before update on public.payouts for each row execute function app.payouts_guard();

create function app.payout_log(p_payout uuid, p_from text, p_to text, p_note text) returns void
language sql security definer set search_path = ''
as $$
  insert into public.payout_stage_history (payout_id, seq, from_status, to_status, actor_id, note)
  values (p_payout, coalesce((select max(h.seq) from public.payout_stage_history h where h.payout_id = p_payout), 0) + 1, p_from, p_to, auth.uid(), p_note)
$$;

-- ---- transitions -------------------------------------------------------------------------------------------------------------------------------
-- Generate: groups the unpaid lines (generated, not under review) of each associate into one payout. p_associate_id NULL = every associate.
create function public.rpc_generate_payouts(p_associate_id uuid default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r        record;
  v_id     uuid;
  v_count  integer := 0;
  v_total  numeric;
  v_n      integer;
  v_actor  uuid := auth.uid();
begin
  if v_actor is null or not app.has_action('payout.generate') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to generate payouts' using errcode = '42501';
  end if;
  for r in
    select c.associate_id, sum(c.amount) as total, count(*)::integer as n
    from public.commissions c
    where c.status = 'generated' and not c.review and c.amount > 0 and (p_associate_id is null or c.associate_id = p_associate_id)
    group by c.associate_id
  loop
    -- lock the lines first so two runs cannot take the same line
    perform 1 from public.commissions c where c.associate_id = r.associate_id and c.status = 'generated' and not c.review and c.amount > 0 for update;
    select sum(c.amount), count(*)::integer into v_total, v_n
      from public.commissions c where c.associate_id = r.associate_id and c.status = 'generated' and not c.review and c.amount > 0;
    continue when v_n = 0 or v_total is null;
    insert into public.payouts (associate_id, total_amount, line_count, generated_by) values (r.associate_id, v_total, v_n, v_actor) returning id into v_id;
    update public.commissions set status = 'in_payout', payout_id = v_id
     where associate_id = r.associate_id and status = 'generated' and not review and amount > 0;
    perform app.payout_log(v_id, null, 'generated', null);
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('payoutsCreated', v_count);
end;
$$;

create function public.rpc_payout_verify(p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.payouts;
begin
  if auth.uid() is null or not app.has_action('payout.verify') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to verify payouts' using errcode = '42501';
  end if;
  select * into p from public.payouts x where x.id = p_id for update;
  if not found then raise exception 'SIGNATURE_NOT_FOUND: payout not found' using errcode = 'P0002'; end if;
  if p.status <> 'generated' then
    raise exception 'SIGNATURE_CONFLICT: only a generated payout can be verified (this one is %)', p.status using errcode = '55000';
  end if;
  update public.payouts set status = 'verified', verified_by = auth.uid(), verified_at = now() where id = p_id;
  perform app.payout_log(p_id, 'generated', 'verified', null);
  return jsonb_build_object('id', p_id, 'status', 'verified');
end;
$$;

create function public.rpc_payout_approve(p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.payouts;
begin
  if auth.uid() is null or not app.has_action('payout.approve') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to approve payouts' using errcode = '42501';
  end if;
  select * into p from public.payouts x where x.id = p_id for update;
  if not found then raise exception 'SIGNATURE_NOT_FOUND: payout not found' using errcode = 'P0002'; end if;
  if p.status <> 'verified' then
    raise exception 'SIGNATURE_CONFLICT: only a verified payout can be approved (this one is %)', p.status using errcode = '55000';
  end if;
  if p.verified_by = auth.uid() then
    raise exception 'SIGNATURE_FORBIDDEN: the person who verified a payout cannot also approve it' using errcode = '42501';
  end if;
  update public.payouts set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_id;
  perform app.payout_log(p_id, 'verified', 'approved', null);
  return jsonb_build_object('id', p_id, 'status', 'approved');
end;
$$;

create function public.rpc_payout_payable(p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare p public.payouts;
begin
  if auth.uid() is null or not app.has_action('payout.pay') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to mark payouts payable' using errcode = '42501';
  end if;
  select * into p from public.payouts x where x.id = p_id for update;
  if not found then raise exception 'SIGNATURE_NOT_FOUND: payout not found' using errcode = 'P0002'; end if;
  if p.status <> 'approved' then
    raise exception 'SIGNATURE_CONFLICT: only an approved payout can be made payable (this one is %)', p.status using errcode = '55000';
  end if;
  update public.payouts set status = 'payable', payable_by = auth.uid(), payable_at = now() where id = p_id;
  perform app.payout_log(p_id, 'approved', 'payable', null);
  return jsonb_build_object('id', p_id, 'status', 'payable');
end;
$$;

create function public.rpc_payout_paid(p_id uuid, p_paid_on date, p_reference text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p     public.payouts;
  v_ref text := btrim(coalesce(p_reference, ''));
begin
  if auth.uid() is null or not app.has_action('payout.pay') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to mark payouts paid' using errcode = '42501';
  end if;
  if p_paid_on is null or p_paid_on > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'SIGNATURE_INVALID: enter the payment date (not in the future)' using errcode = '22023';
  end if;
  if v_ref = '' or length(v_ref) > 100 then
    raise exception 'SIGNATURE_INVALID: enter the payment reference (at most 100 characters)' using errcode = '22023';
  end if;
  select * into p from public.payouts x where x.id = p_id for update;
  if not found then raise exception 'SIGNATURE_NOT_FOUND: payout not found' using errcode = 'P0002'; end if;
  if p.status <> 'payable' then
    raise exception 'SIGNATURE_CONFLICT: only a payable payout can be marked paid (this one is %)', p.status using errcode = '55000';
  end if;
  update public.payouts set status = 'paid', paid_by = auth.uid(), paid_at = now(), paid_on = p_paid_on, payment_reference = v_ref where id = p_id;
  update public.commissions set status = 'paid' where payout_id = p_id and status = 'in_payout';
  perform app.payout_log(p_id, 'payable', 'paid', v_ref);
  return jsonb_build_object('id', p_id, 'status', 'paid');
end;
$$;

-- Reject (before Payable): needs the verify or approve action; the lines return to "generated" so a later run can pick them up again.
create function public.rpc_payout_reject(p_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p        public.payouts;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if auth.uid() is null or not (app.has_action('payout.verify') or app.has_action('payout.approve')) then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to reject payouts' using errcode = '42501';
  end if;
  if v_reason = '' or length(v_reason) > 500 then
    raise exception 'SIGNATURE_INVALID: enter the reason for rejecting this payout' using errcode = '22023';
  end if;
  select * into p from public.payouts x where x.id = p_id for update;
  if not found then raise exception 'SIGNATURE_NOT_FOUND: payout not found' using errcode = 'P0002'; end if;
  if p.status not in ('generated', 'verified', 'approved') then
    raise exception 'SIGNATURE_CONFLICT: a payout can only be rejected before it is payable (this one is %)', p.status using errcode = '55000';
  end if;
  update public.commissions set status = 'generated', payout_id = null where payout_id = p_id and status = 'in_payout';
  update public.payouts set status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), reject_reason = v_reason where id = p_id;
  perform app.payout_log(p_id, p.status, 'rejected', v_reason);
  return jsonb_build_object('id', p_id, 'status', 'rejected');
end;
$$;

-- ---- RLS ---------------------------------------------------------------------------------------------------------------------------------------
alter table public.payouts enable row level security;
alter table public.payout_stage_history enable row level security;
create policy payouts_select on public.payouts for select to authenticated
  using (app.has_permission('commission_payout', 'view') and app.commission_visible(associate_id));
create policy payout_history_select on public.payout_stage_history for select to authenticated
  using (exists (select 1 from public.payouts p where p.id = payout_id));
revoke all on public.payouts, public.payout_stage_history from public, anon, authenticated;
grant select on public.payouts, public.payout_stage_history to authenticated;

revoke all on function app.payouts_guard() from public;
revoke all on function app.payout_history_no_change() from public;
revoke all on function app.payout_log(uuid, text, text, text) from public;
revoke all on function public.rpc_generate_payouts(uuid) from public;
revoke all on function public.rpc_payout_verify(uuid) from public;
revoke all on function public.rpc_payout_approve(uuid) from public;
revoke all on function public.rpc_payout_payable(uuid) from public;
revoke all on function public.rpc_payout_paid(uuid, date, text) from public;
revoke all on function public.rpc_payout_reject(uuid, text) from public;
grant execute on function public.rpc_generate_payouts(uuid) to authenticated;
grant execute on function public.rpc_payout_verify(uuid) to authenticated;
grant execute on function public.rpc_payout_approve(uuid) to authenticated;
grant execute on function public.rpc_payout_payable(uuid) to authenticated;
grant execute on function public.rpc_payout_paid(uuid, date, text) to authenticated;
grant execute on function public.rpc_payout_reject(uuid, text) to authenticated;
