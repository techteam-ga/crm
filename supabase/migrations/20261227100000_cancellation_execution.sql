-- SIGNATURE · Week 3 / Sub-milestone 3D-C — TRUSTED CANCEL & RELEASE + EMI BEHAVIOUR AFTER CANCELLATION. LOCAL; not pushed.
-- Refs: FR-CAN-001, FR-EMI-004/006/007, UC10; docs/WEEK_3D_CANCELLATION_REFUND_PLAN.md (frozen spec v2) and the client's P0 answers.
-- WHAT THIS DOES NOT DO:
--   * No refund payment, no ledger entry, no receipt, no gateway refund (3D-D is blocked on question Q2). Cancelling creates NO financial row.
--   * No resolution of a late gateway success (CD-17): a needs_review transaction BLOCKS execution and is never resolved here.
--   * No row of the 3C EMI history is deleted, updated or reversed: cancelled-booking instalments keep every fact; only DERIVED views change.
--   * No outstanding / price / penalty terminology.
-- The ONLY path that cancels a booking and releases its plot is rpc_cancel_and_release (Super Admin only), which sets the transaction-local
-- trusted markers that the booking guard (3D-A) and the plot guard require. Lock order (global): plot -> booking -> case.

-- ---- Cancel & Release -----------------------------------------------------------------------------------------------------------------------
-- One transaction: reserved|booked booking -> cancelled, reserved|booked plot -> available, case -> completed, explicit audit event.
-- Refused (nothing changes) unless, under the locks: the case is approved; the booking is still reserved/booked and matches the case;
-- the plot status agrees with the booking; the amount-paid basis still equals the approved snapshot (posted manual + gateway payments);
-- the deduction snapshot adds up; any linked Red approval is still approved for this booked booking; and the booking has NO gateway
-- transaction in `created` or `pending` (blocked, not merely warned; interim conservative rule pending client confirmation, Q9).
-- needs_review ALSO blocks (client decision, supersedes provisional I-15): unresolved gateway money must be reconciled first. It is never auto-resolved.
create function public.rpc_cancel_and_release(p_case_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  c        public.cancellation_cases;
  b        public.bookings;
  pl       public.plots;
  red      public.emi_red_approvals;
  v_basis  record;
  v_inflight integer;
  v_review integer;
  v_login  text;
begin
  if v_actor is null or not app.is_super_admin() then
    raise exception 'SIGNATURE_FORBIDDEN: only the Super Admin can cancel and release a booking' using errcode = '42501';
  end if;
  select * into c from public.cancellation_cases x where x.id = p_case_id;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: cancellation case not found' using errcode = 'P0002';
  end if;

  -- global lock order: plot -> booking -> case
  select * into pl from public.plots x where x.id = c.plot_id for update;
  select * into b from public.bookings x where x.id = c.booking_id for update;
  select * into c from public.cancellation_cases x where x.id = p_case_id for update;

  if c.state = 'completed' then
    return jsonb_build_object('id', c.id, 'state', c.state, 'replayed', true, 'executed_at', c.executed_at, 'booking_id', c.booking_id, 'plot_id', c.plot_id);
  end if;
  if c.state <> 'approved' then
    raise exception 'SIGNATURE_CONFLICT: the case must be approved before Cancel & Release (it is %)', c.state using errcode = '55000';
  end if;
  if b.status not in ('reserved', 'booked') then
    raise exception 'SIGNATURE_CONFLICT: the booking is no longer reserved or booked (%)', b.status using errcode = '55000';
  end if;
  if b.plot_id <> c.plot_id or b.customer_id <> c.customer_id then
    raise exception 'SIGNATURE_CONFLICT: the booking no longer matches this case' using errcode = '55000';
  end if;
  if (b.status = 'reserved' and pl.status <> 'reserved') or (b.status = 'booked' and pl.status <> 'booked') then
    raise exception 'SIGNATURE_CONFLICT: the plot status does not match the booking (%, %)', pl.status, b.status using errcode = '55000';
  end if;

  select * into v_basis from app.booking_paid_basis(c.booking_id);
  if v_basis.paid_manual <> c.paid_manual or v_basis.paid_gateway <> c.paid_gateway or v_basis.paid_total <> c.paid_total or v_basis.paid_count <> c.paid_count then
    raise exception 'SIGNATURE_CONFLICT: the payments for this booking changed since the case was approved; withdraw it and open a new case' using errcode = '55000';
  end if;
  perform app.cancellation_case_consistent(c.id);

  if c.red_approval_id is not null then
    select * into red from public.emi_red_approvals r where r.id = c.red_approval_id;
    if not found or red.decision <> 'approved' or red.booking_id <> c.booking_id or b.status <> 'booked' then
      raise exception 'SIGNATURE_CONFLICT: the linked Red EMI approval is no longer valid for this booking' using errcode = '55000';
    end if;
  end if;

  select count(*) filter (where t.status in ('created', 'pending'))::integer, count(*) filter (where t.status = 'needs_review')::integer
    into v_inflight, v_review from public.pg_transactions t where t.booking_id = c.booking_id;
  if v_inflight > 0 then
    raise exception 'SIGNATURE_CONFLICT: a gateway payment for this booking is still in progress (created or pending); wait until it is confirmed or has failed' using errcode = '55000';
  end if;
  if v_review > 0 then
    raise exception 'SIGNATURE_CONFLICT: a gateway payment for this booking needs review (reconciliation); Cancel & Release cannot be executed until it is reconciled' using errcode = '55000';
  end if;

  perform set_config('app.plot_status_via', 'cancellation', true);
  update public.plots set status = 'available' where id = c.plot_id;
  perform set_config('app.plot_status_via', '', true);

  perform set_config('app.booking_status_via', 'cancellation', true);
  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_by = v_actor where id = c.booking_id;
  perform set_config('app.booking_status_via', '', true);

  update public.cancellation_cases set state = 'completed', executed_by = v_actor, executed_at = now() where id = c.id
  returning * into c;

  select u.user_id::text into v_login from public.users u where u.id = v_actor;
  perform app.write_audit('cancellation.executed', v_actor, v_login, 'success', 'cancellation_cases', c.id::text,
    jsonb_build_object('case_id', c.id, 'booking_id', c.booking_id, 'plot_id', c.plot_id, 'booking_status_at_open', c.booking_status_at_open,
                       'origin', c.origin, 'red_approval_id', c.red_approval_id), null, null);

  return jsonb_build_object('id', c.id, 'state', c.state, 'replayed', false, 'executed_at', c.executed_at, 'booking_id', c.booking_id,
                            'plot_id', c.plot_id);
end;
$$;
revoke all on function public.rpc_cancel_and_release(uuid) from public;
grant execute on function public.rpc_cancel_and_release(uuid) to authenticated;

-- ---- audit: the explicit event for the multi-table Cancel & Release (existing events unchanged) ---------------------------------------------------
create or replace function app.write_audit(
  p_action text, p_actor uuid, p_login text, p_outcome text,
  p_entity_type text, p_entity_id text, p_meta jsonb, p_ip inet, p_ua text
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_action not in (
    'auth.login_success', 'auth.login_failed', 'auth.logout', 'auth.password_changed', 'auth.password_reset',
    'auth.account_locked', 'auth.account_unlocked', 'auth.session_expired',
    'users.deactivated', 'users.reactivated',
    'customer_documents.accessed',
    'receipts.accessed',
    'emi.status_changed', 'emi.red_requested', 'emi.daily_check_completed',
    'pg.status_changed', 'pg.payment_posted', 'pg.rechecked',
    'cancellation.executed'
  ) then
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

-- ---- EMI after cancellation (derived behaviour only; no EMI row is changed) ------------------------------------------------------------------------
-- Is the booking cancelled? (security definer so the EMI views do not depend on the caller's booking visibility)
create function app.booking_is_cancelled(p_booking_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.bookings b where b.id = p_booking_id and b.status = 'cancelled') $$;
revoke all on function app.booking_is_cancelled(uuid) from public;
grant execute on function app.booking_is_cancelled(uuid) to authenticated, service_role;

-- Instalment state (3C) + `is_closed`. For a CANCELLED booking:
--   fully paid instalment      -> status stays 'paid'   (history is never rewritten)
--   part-paid or unpaid        -> status 'closed'       (the obligation ended with the cancellation; remaining_amount stays the raw fact)
--   is_missed                  -> false                 (never "overdue" after cancellation)
--   is_closed                  -> true for every instalment of the cancelled booking
-- Active (booked) bookings: identical to 3C.
create or replace view public.emi_instalment_state with (security_invoker = true) as
  select i.id, i.booking_id, i.customer_id, i.seq, i.due_date, i.amount,
         coalesce(a.paid, 0)::numeric(14,2) as paid_amount,
         (i.amount - coalesce(a.paid, 0))::numeric(14,2) as remaining_amount,
         case when coalesce(a.paid, 0) >= i.amount then 'paid'
              when app.booking_is_cancelled(i.booking_id) then 'closed'
              when i.due_date < app.today_ist() then 'overdue'
              when coalesce(a.paid, 0) > 0 then 'partial'
              else 'pending' end as status,
         (coalesce(a.paid, 0) < i.amount and i.due_date < app.today_ist() and not app.booking_is_cancelled(i.booking_id)) as is_missed,
         (coalesce(a.paid, 0) >= i.amount and a.last_paid <= i.due_date) as paid_on_time,
         app.booking_is_cancelled(i.booking_id) as is_closed
  from public.emi_instalments i
  left join (select instalment_id, sum(amount) as paid, max(payment_date) as last_paid
             from public.emi_allocations group by instalment_id) a on a.instalment_id = i.id;

-- Health (3C): cancelled bookings drop out. booking_emi_health and the daily check read this function, so neither shows a colour, creates a Red
-- request or records a transition for a cancelled booking; every existing history / audit row is untouched.
create or replace function app.emi_health_as_of(p_as_of date)
returns table (booking_id uuid, customer_id uuid, instalment_count integer, missed_total integer, missed_run integer, colour text)
language sql stable security definer set search_path = ''
as $$
  with st as (
    select i.booking_id, i.customer_id, i.seq,
           (i.due_date < p_as_of) as past,
           (coalesce(a.paid, 0) < i.amount) as unpaid
    from public.emi_instalments i
    left join (select instalment_id, sum(amount) as paid from public.emi_allocations group by instalment_id) a on a.instalment_id = i.id
    -- 3D-C: the instalments of a CANCELLED booking no longer take part in health (no colour, no Red, no daily-check deterioration)
    where not exists (select 1 from public.bookings bk where bk.id = i.booking_id and bk.status = 'cancelled')
  ),
  pd as (
    select s.*, row_number() over (partition by s.booking_id order by s.seq desc) as rn from st s where s.past
  ),
  agg as (
    select pd.booking_id,
           count(*) filter (where pd.unpaid)::integer as missed_total,
           count(*)::integer as past_due_count,
           min(pd.rn) filter (where not pd.unpaid) as first_ok
    from pd group by pd.booking_id
  ),
  base as (
    select s.booking_id, max(s.customer_id::text)::uuid as customer_id, count(*)::integer as n from st s group by s.booking_id
  )
  select b.booking_id, b.customer_id, b.n,
         coalesce(g.missed_total, 0),
         case when g.booking_id is null then 0 else coalesce(g.first_ok - 1, g.past_due_count)::integer end,
         case
           when coalesce(g.missed_total, 0) = 0 then 'green'
           when g.missed_total = coalesce(g.first_ok - 1, g.past_due_count) then
             case coalesce(g.first_ok - 1, g.past_due_count) when 1 then 'orange' when 2 then 'yellow' else 'red' end
           else null
         end
  from base b left join agg g on g.booking_id = b.booking_id
$$;

-- A pending Red request can only be decided while its booking is booked (already-decided requests still replay as before).
create or replace function public.rpc_decide_emi_red(p_request_id uuid, p_decision text, p_remark text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  r public.emi_red_approvals;
  v_remark text := nullif(btrim(coalesce(p_remark, '')), '');
begin
  if v_actor is null or not app.has_action('emi_red.approve') or not app.has_permission('emi', 'view') or coalesce(app.data_scope('emi'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to decide Red EMI cases' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise exception 'SIGNATURE_INVALID: the decision must be approved or rejected' using errcode = '22023';
  end if;
  if v_remark is null or length(v_remark) > 500 then
    raise exception 'SIGNATURE_INVALID: a remark of 1 to 500 characters is required' using errcode = '22023';
  end if;
  select * into r from public.emi_red_approvals x where x.id = p_request_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: approval request not found' using errcode = 'P0002';
  end if;
  if r.decision <> 'pending' then
    if r.decision = p_decision then
      return jsonb_build_object('id', r.id, 'decision', r.decision, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request was already decided (%)', r.decision using errcode = '55000';
  end if;
  -- 3D-C: a request can only be decided while its booking is still a confirmed (booked) booking
  if not exists (select 1 from public.bookings bk where bk.id = r.booking_id and bk.status = 'booked') then
    raise exception 'SIGNATURE_CONFLICT: the booking is no longer a confirmed (booked) booking; this request can no longer be decided' using errcode = '55000';
  end if;
  update public.emi_red_approvals set decision = p_decision, decided_by = v_actor, decided_at = now(), remark = v_remark where id = p_request_id;
  return jsonb_build_object('id', p_request_id, 'decision', p_decision, 'replayed', false);
end;
$$;

-- Schedule amounts (3F-B): formulas for ACTIVE bookings are unchanged. For a cancelled booking is_missed is false (so overdue_amount = 0.00 and
-- overdue_count = 0) and its instalments are excluded from next_due_date; scheduled_total / paid_amount / unpaid_amount stay the raw
-- historical facts, and the new trailing column is_closed says the booking is cancelled.
create or replace view public.booking_emi_amounts with (security_invoker = true) as
  select s.booking_id,
         max(s.customer_id::text)::uuid                                                                           as customer_id,
         count(*)::integer                                                                                         as instalment_count,
         sum(s.amount)::numeric(14,2)                                                                              as scheduled_total,
         sum(s.paid_amount)::numeric(14,2)                                                                         as paid_amount,
         sum(s.remaining_amount)::numeric(14,2)                                                                    as unpaid_amount,
         coalesce(sum(s.remaining_amount) filter (where s.is_missed), 0)::numeric(14,2)                            as overdue_amount,
         (count(*) filter (where s.is_missed))::integer                                                            as overdue_count,
         min(s.due_date) filter (where s.remaining_amount > 0 and s.due_date >= app.today_ist() and not s.is_closed) as next_due_date,
         bool_or(s.is_closed)                                                                                      as is_closed
  from public.emi_instalment_state s
  group by s.booking_id;
