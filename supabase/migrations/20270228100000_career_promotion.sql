-- SIGNATURE · Week 4 / Milestone 4G — CAREER, TARGET PROGRESS AND PROMOTION.
-- Refs: FR-CAR-001..008, FR-ASC-001 (rank history), FR-NOT-005 (approval requests), Table 8, Table 14 P25.
--
-- PLACEHOLDER DEFAULTS (client to confirm; OI-5, OI-6, OI-7, Q-W4-31..38):
--   * The criteria row of rank N is what an associate AT rank N must meet to move to rank N+1 (the reading used in the SRS). Targets marked * (NULL) cannot
--     be evaluated: such an associate shows "Needs a rule" and is never promoted automatically.
--   * "Team" = DIRECT juniors (sponsored by the associate) one rank below; "active" junior = at least one eligible sale in the last
--     `commission.active_associate_days` days; an "eligible" junior = reached his own target share in his current review window.
--   * Individual achievement = eligible sales in the current review window versus ceil(target × achieve%). Eligible sale = booked, not cancelled.
--   * Promotion INTO ZBM / EBP / CBP needs Management approval first (`promotion.approve`, FR-CAR-007); every other promotion is processed directly by the
--     Super Admin once the criteria are met (FR-CAR-003). No demotion and no manual rank correction exist (Q-W4-37/38).

-- rank history may now carry a promotion row
alter table public.associate_rank_history drop constraint associate_rank_history_reason_check;
alter table public.associate_rank_history add constraint associate_rank_history_reason_check check (reason in ('initial', 'promotion'));

-- the associates guard accepts a rank change ONLY inside the promotion function (it sets app.rank_via for the transaction)
do $$
declare
  def text;
  old text := 'if new.rank_id is distinct from old.rank_id then';
begin
  select pg_get_functiondef('app.associates_guard()'::regprocedure) into def;
  if position(old in def) = 0 then
    raise exception 'associates_guard changed shape';
  end if;
  execute replace(def, old, 'if new.rank_id is distinct from old.rank_id and coalesce(current_setting(''app.rank_via'', true), '''') <> ''promotion'' then');
end $$;

create table public.promotion_requests (
  id            uuid primary key default gen_random_uuid(),
  associate_id  uuid not null references public.associates (id) on delete restrict,
  from_rank_id  uuid not null references public.ranks (id) on delete restrict,
  to_rank_id    uuid not null references public.ranks (id) on delete restrict,
  status        text not null default 'pending_approval' check (status in ('pending_approval', 'approved', 'rejected')),
  requested_by  uuid not null references public.users (id) on delete restrict,
  requested_at  timestamptz not null default now(),
  decided_by    uuid references public.users (id) on delete restrict,
  decided_at    timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 500),
  check ((status = 'pending_approval') = (decided_at is null)),
  check (from_rank_id <> to_rank_id)
);
create unique index promotion_requests_open_idx on public.promotion_requests (associate_id) where status = 'pending_approval';
create index promotion_requests_status_idx on public.promotion_requests (status, requested_at desc);
create function app.promotion_requests_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: promotion requests are never deleted' using errcode = '42501';
  end if;
  if old.status <> 'pending_approval' then
    raise exception 'SIGNATURE_CONFLICT: this request was already decided' using errcode = '55000';
  end if;
  if new.associate_id is distinct from old.associate_id or new.from_rank_id is distinct from old.from_rank_id or new.to_rank_id is distinct from old.to_rank_id then
    raise exception 'SIGNATURE_INVALID: the request cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger promotion_requests_guard before update or delete on public.promotion_requests for each row execute function app.promotion_requests_guard();
create trigger promotion_requests_audit after insert or update on public.promotion_requests for each row execute function app.audit_row_change('id');

-- ---- visibility ---------------------------------------------------------------------------------------------------------------------------------
create function app.career_visible(p_associate_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select app.has_permission('career', 'view') and case app.data_scope('career')
    when 'all' then true
    when 'own' then p_associate_id is not null and p_associate_id = app.current_associate_id()
    when 'self_downline' then app.associate_in_downline(p_associate_id)
    else false
  end
$$;

-- ---- progress (live; nothing is stored) ----------------------------------------------------------------------------------------------------------
create function app.career_progress(p_associate uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  a        public.associates;
  r        public.ranks;
  nr       public.ranks;
  c        public.rank_criteria;
  w        record;
  v_days   integer := app.setting_numeric('commission.active_associate_days', 90)::integer;
  v_today  date := (now() at time zone 'Asia/Kolkata')::date;
  v_sales  integer;
  v_need   integer;
  v_crit   jsonb := '[]'::jsonb;
  v_team   integer;
  v_active integer;
  v_elig   integer;
  v_ok     boolean := true;
  v_eval   boolean := true;
  j        record;
  jc       public.rank_criteria;
  jw       record;
begin
  select * into a from public.associates x where x.id = p_associate;
  if not found or a.approval_status <> 'approved' then
    return null;
  end if;
  select * into r from public.ranks x where x.id = a.rank_id;
  select * into nr from public.ranks x where x.level = r.level + 1 and x.is_active;
  select * into c from public.rank_criteria x where x.rank_id = r.id;
  select * into w from app.review_window(p_associate, v_today);
  v_sales := case when w.w_start is null then 0 else app.associate_sales(p_associate, w.w_start, w.w_end) end;
  v_need := case when c.sales_target is null then null else ceil(c.sales_target * coalesce(c.achieve_percent, 100) / 100.0)::integer end;

  if nr.id is not null then
    -- individual business target
    if c.sales_target is null then
      v_crit := v_crit || jsonb_build_object('key', 'sales', 'label', 'Business target', 'required', null, 'actual', v_sales, 'met', false, 'evaluable', false);
      v_eval := false; v_ok := false;
    else
      v_crit := v_crit || jsonb_build_object('key', 'sales', 'label', 'Eligible sales in the review period', 'required', v_need, 'actual', v_sales, 'met', v_sales >= v_need, 'evaluable', true);
      v_ok := v_ok and v_sales >= v_need;
    end if;
    if c.team_required is not null then
      select count(*)::integer into v_team from public.associates j2
        join public.ranks jr on jr.id = j2.rank_id
       where j2.sponsor_id = p_associate and j2.approval_status = 'approved' and j2.status = 'active' and jr.level = r.level - 1;
      v_crit := v_crit || jsonb_build_object('key', 'team', 'label', 'Juniors developed', 'required', c.team_required, 'actual', v_team, 'met', v_team >= c.team_required, 'evaluable', true);
      v_ok := v_ok and v_team >= c.team_required;
    end if;
    if c.active_required is not null or c.eligible_required is not null then
      v_active := 0; v_elig := 0;
      for j in select j2.id, j2.rank_id from public.associates j2 join public.ranks jr on jr.id = j2.rank_id
               where j2.sponsor_id = p_associate and j2.approval_status = 'approved' and j2.status = 'active' and jr.level = r.level - 1 loop
        if app.associate_sales(j.id, v_today - v_days, v_today) >= 1 then v_active := v_active + 1; end if;
        select * into jc from public.rank_criteria x where x.rank_id = j.rank_id;
        select * into jw from app.review_window(j.id, v_today);
        if jc.sales_target is not null and jw.w_start is not null
           and app.associate_sales(j.id, jw.w_start, jw.w_end) >= ceil(jc.sales_target * coalesce(jc.achieve_percent, 100) / 100.0) then
          v_elig := v_elig + 1;
        end if;
      end loop;
      if c.active_required is not null then
        v_crit := v_crit || jsonb_build_object('key', 'active', 'label', 'Active juniors', 'required', c.active_required, 'actual', v_active, 'met', v_active >= c.active_required, 'evaluable', true);
        v_ok := v_ok and v_active >= c.active_required;
      end if;
      if c.eligible_required is not null then
        v_crit := v_crit || jsonb_build_object('key', 'eligible', 'label', 'Juniors eligible for promotion', 'required', c.eligible_required, 'actual', v_elig, 'met', v_elig >= c.eligible_required, 'evaluable', true);
        v_ok := v_ok and v_elig >= c.eligible_required;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'associateId', a.id,
    'rank', jsonb_build_object('id', r.id, 'code', r.code::text, 'name', r.name, 'level', r.level),
    'nextRank', case when nr.id is null then null else jsonb_build_object('id', nr.id, 'code', nr.code::text, 'name', nr.name, 'level', nr.level) end,
    'windowStart', w.w_start, 'windowEnd', w.w_end,
    'sales', v_sales, 'target', c.sales_target, 'targetNeeded', v_need,
    'percent', case when v_need is null or v_need = 0 then null else least(100, round(v_sales * 100.0 / v_need, 1)) end,
    'pending', case when v_need is null then null else greatest(v_need - v_sales, 0) end,
    'criteria', v_crit,
    'needsRule', not v_eval,
    'eligible', nr.id is not null and v_ok and v_eval,
    'approvalRequired', coalesce((select x.approval_required from public.rank_criteria x where x.rank_id = nr.id), false),
    'pendingRequest', (select jsonb_build_object('id', p.id, 'toRank', tr.code::text, 'requestedAt', p.requested_at)
                         from public.promotion_requests p join public.ranks tr on tr.id = p.to_rank_id
                        where p.associate_id = a.id and p.status = 'pending_approval')
  );
end;
$$;

create function public.rpc_career_progress(p_associate uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not app.career_visible(p_associate) then
    raise exception 'SIGNATURE_NOT_FOUND: associate not found' using errcode = 'P0002';
  end if;
  return app.career_progress(p_associate);
end;
$$;

-- ---- promotion ----------------------------------------------------------------------------------------------------------------------------------
create function app.apply_promotion(p_associate uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  a  public.associates;
  nr public.ranks;
  r  public.ranks;
  v_seq integer;
begin
  select * into a from public.associates x where x.id = p_associate for update;
  select * into r from public.ranks x where x.id = a.rank_id;
  select * into nr from public.ranks x where x.level = r.level + 1 and x.is_active;
  if nr.id is null then
    raise exception 'SIGNATURE_CONFLICT: there is no higher rank' using errcode = '55000';
  end if;
  select coalesce(max(h.seq), 0) + 1 into v_seq from public.associate_rank_history h where h.associate_id = p_associate;
  perform set_config('app.rank_via', 'promotion', true);
  update public.associates set rank_id = nr.id where id = p_associate;
  perform set_config('app.rank_via', '', true);
  insert into public.associate_rank_history (associate_id, seq, from_rank_id, to_rank_id, reason, actor_id) values (p_associate, v_seq, r.id, nr.id, 'promotion', p_actor);
  perform app.issue_sponsor_code(p_associate);   -- a rank that now qualifies receives its Sponsor Code
end;
$$;

-- Process a promotion (FR-CAR-003): Super Admin / career.edit with full scope. Needs the criteria to be met. Into ZBM / EBP / CBP a request is created instead.
create function public.rpc_process_promotion(p_associate uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_prog  jsonb;
  a       public.associates;
  v_to    uuid;
  v_id    uuid;
begin
  if v_actor is null or not app.has_permission('career', 'edit') or coalesce(app.data_scope('career'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to process promotions' using errcode = '42501';
  end if;
  select * into a from public.associates x where x.id = p_associate for update;
  if not found or a.status <> 'active' or a.approval_status <> 'approved' then
    raise exception 'SIGNATURE_NOT_FOUND: active associate not found' using errcode = 'P0002';
  end if;
  v_prog := app.career_progress(p_associate);
  if coalesce((v_prog ->> 'needsRule')::boolean, true) then
    raise exception 'SIGNATURE_CONFLICT: the promotion rule for this rank is not set yet (Needs a rule)' using errcode = '55000';
  end if;
  if not coalesce((v_prog ->> 'eligible')::boolean, false) then
    raise exception 'SIGNATURE_CONFLICT: the promotion criteria are not met' using errcode = '55000';
  end if;
  v_to := (v_prog -> 'nextRank' ->> 'id')::uuid;
  if coalesce((v_prog ->> 'approvalRequired')::boolean, false) then
    if exists (select 1 from public.promotion_requests p where p.associate_id = p_associate and p.status = 'pending_approval') then
      raise exception 'SIGNATURE_CONFLICT: a promotion request is already waiting for approval' using errcode = '55000';
    end if;
    insert into public.promotion_requests (associate_id, from_rank_id, to_rank_id, requested_by) values (p_associate, a.rank_id, v_to, v_actor) returning id into v_id;
    return jsonb_build_object('outcome', 'approval_requested', 'requestId', v_id);
  end if;
  perform app.apply_promotion(p_associate, v_actor);
  return jsonb_build_object('outcome', 'promoted');
end;
$$;

-- Management decision on a ZBM / EBP / CBP promotion (FR-CAR-007): the approval is recorded BEFORE the rank changes.
create function public.rpc_decide_promotion(p_request uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p       public.promotion_requests;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
  v_prog  jsonb;
begin
  if auth.uid() is null or not app.has_action('promotion.approve') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to decide promotions' using errcode = '42501';
  end if;
  select * into p from public.promotion_requests x where x.id = p_request for update;
  if not found then raise exception 'SIGNATURE_NOT_FOUND: promotion request not found' using errcode = 'P0002'; end if;
  if p.status <> 'pending_approval' then
    raise exception 'SIGNATURE_CONFLICT: this request was already decided' using errcode = '55000';
  end if;
  if not p_approve and v_note is null then
    raise exception 'SIGNATURE_INVALID: enter the reason for rejecting this promotion' using errcode = '22023';
  end if;
  update public.promotion_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(),
         decision_note = left(v_note, 500) where id = p_request;
  if p_approve then
    -- the rank must still be the one the request was made for and the criteria must still hold
    if not exists (select 1 from public.associates a where a.id = p.associate_id and a.rank_id = p.from_rank_id and a.status = 'active') then
      raise exception 'SIGNATURE_CONFLICT: the associate is no longer at the rank this request was made for' using errcode = '55000';
    end if;
    v_prog := app.career_progress(p.associate_id);
    if not coalesce((v_prog ->> 'eligible')::boolean, false) then
      raise exception 'SIGNATURE_CONFLICT: the promotion criteria are no longer met' using errcode = '55000';
    end if;
    perform app.apply_promotion(p.associate_id, auth.uid());
  end if;
  return jsonb_build_object('id', p_request, 'status', case when p_approve then 'approved' else 'rejected' end);
end;
$$;

-- ---- RLS / grants ------------------------------------------------------------------------------------------------------------------------------
alter table public.promotion_requests enable row level security;
create policy promotion_requests_select on public.promotion_requests for select to authenticated using (app.career_visible(associate_id));
revoke all on public.promotion_requests from public, anon, authenticated;
grant select on public.promotion_requests to authenticated;

update public.permission_modules set released = true where key = 'career';

revoke all on function app.career_visible(uuid) from public;
revoke all on function app.career_progress(uuid) from public;
revoke all on function app.apply_promotion(uuid, uuid) from public;
revoke all on function app.promotion_requests_guard() from public;
grant execute on function app.career_visible(uuid) to authenticated, service_role;
revoke all on function public.rpc_career_progress(uuid) from public;
revoke all on function public.rpc_process_promotion(uuid) from public;
revoke all on function public.rpc_decide_promotion(uuid, boolean, text) from public;
grant execute on function public.rpc_career_progress(uuid) to authenticated;
grant execute on function public.rpc_process_promotion(uuid) to authenticated;
grant execute on function public.rpc_decide_promotion(uuid, boolean, text) to authenticated;
