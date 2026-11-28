-- SIGNATURE · Week 3 / Sub-milestone 3D-B — CANCELLATION WORKFLOW: open / calculate / hold / approve / withdraw. LOCAL; not pushed.
-- Refs: FR-CAN-001/002/003, FR-EMI-004 (linkage only); docs/WEEK_3D_CANCELLATION_REFUND_PLAN.md (frozen spec v2) and the client's P0 answers.
-- WHAT THIS DOES NOT DO:
--   * It NEVER cancels a booking or releases a plot (3D-C: Cancel & Release). Opening / approving / withdrawing touches only the case rows.
--   * No refund payment, no ledger entry, no receipt, no gateway refund (3D-D is blocked on question Q2).
--   * No GST rate, no rounding rule and no automatic GST calculation: the Super Admin types the FINAL GST deduction (provisional, Q5).
--   * No commission lookup (manual until Week 4). No outstanding / price / EMI total in the calculation.
--   * on_hold -> withdraw ONLY: no edit or recalculation of a held case.
-- Authority: every function is Super Admin ONLY, enforced by a hard check on the protected system role (app.is_super_admin()), NOT by a grantable
-- permission, so the permission grid can never delegate it. Lock order (global): plot -> booking -> case.

-- ---- small validation helpers -----------------------------------------------------------------------------------------------------------
create function app.cancellation_amount(p_value numeric, p_what text, p_positive boolean) returns numeric
language plpgsql immutable set search_path = ''
as $$
begin
  if p_value is null then
    raise exception 'SIGNATURE_INVALID: % is required', p_what using errcode = '22023';
  end if;
  if p_positive and p_value <= 0 then
    raise exception 'SIGNATURE_INVALID: % must be greater than zero', p_what using errcode = '22023';
  end if;
  if not p_positive and p_value < 0 then
    raise exception 'SIGNATURE_INVALID: % cannot be negative', p_what using errcode = '22023';
  end if;
  if p_value <> round(p_value, 2) then
    raise exception 'SIGNATURE_INVALID: % can have at most 2 decimal places', p_what using errcode = '22023';
  end if;
  if p_value > 999999999999.99 then
    raise exception 'SIGNATURE_INVALID: % is too large', p_what using errcode = '22023';
  end if;
  return p_value;
end;
$$;
create function app.cancellation_json_amount(p_item jsonb, p_key text) returns numeric
language plpgsql immutable set search_path = ''
as $$
begin
  if coalesce(jsonb_typeof(p_item -> p_key), 'null') not in ('number', 'string') then
    raise exception 'SIGNATURE_INVALID: an amount is missing or is not a number' using errcode = '22023';
  end if;
  return (p_item ->> p_key)::numeric;
exception when invalid_text_representation or numeric_value_out_of_range then
  raise exception 'SIGNATURE_INVALID: an amount is not a valid number' using errcode = '22023';
end;
$$;
revoke all on function app.cancellation_amount(numeric, text, boolean) from public;
revoke all on function app.cancellation_json_amount(jsonb, text) from public;

-- ---- OPEN: capture the snapshot, calculate the refund, hold if deductions exceed the amount paid ------------------------------------------------
-- refund = amount_paid - commission - gst - SUM(government fees) - SUM(other deductions), exact NUMERIC(14,2).
--   total deductions <= amount paid  -> state awaiting_approval, refund_amount = the difference (0.00 is valid)
--   total deductions >  amount paid  -> state on_hold, refund_amount NULL, shortfall_amount = the excess (no negative refund, no clamping)
-- p_fees: [{amount, description, reference?}...]   p_others: [{amount, reason}...]   p_red_approval_id: an APPROVED Red request, linked only.
create function public.rpc_open_cancellation_case(
  p_booking_id uuid, p_reason text,
  p_commission_amount numeric, p_commission_reason text,
  p_gst_applicable boolean, p_gst_rate numeric, p_gst_base_amount numeric, p_gst_amount numeric,
  p_fees jsonb, p_others jsonb, p_red_approval_id uuid, p_idempotency_key uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor    uuid := auth.uid();
  b          public.bookings;
  c          public.cancellation_cases;
  red        public.emi_red_approvals;
  v_reason   text := nullif(btrim(coalesce(p_reason, '')), '');
  v_comm     numeric;
  v_comm_why text := nullif(btrim(coalesce(p_commission_reason, '')), '');
  v_gst      numeric;
  v_rate     numeric;
  v_base     numeric;
  v_fees     jsonb[] := '{}';
  v_others   jsonb[] := '{}';
  v_item     jsonb;
  v_amt      numeric;
  v_txt      text;
  v_ref      text;
  v_sum_f    numeric := 0;
  v_sum_o    numeric := 0;
  v_total    numeric;
  v_basis    record;
  v_norm     jsonb;
  v_fp       text;
  v_refund   numeric;
  v_short    numeric;
  v_state    text;
begin
  if v_actor is null or not app.is_super_admin() then
    raise exception 'SIGNATURE_FORBIDDEN: only the Super Admin can open a cancellation' using errcode = '42501';
  end if;
  if p_idempotency_key is null then
    raise exception 'SIGNATURE_INVALID: a request key is required' using errcode = '22023';
  end if;
  if v_reason is null or length(v_reason) > 1000 then
    raise exception 'SIGNATURE_INVALID: a cancellation reason of 1 to 1000 characters is required' using errcode = '22023';
  end if;

  -- commission: manual amount (>= 0); the reason is mandatory whenever the amount is above zero
  v_comm := app.cancellation_amount(coalesce(p_commission_amount, 0), 'the commission deduction', false);
  if v_comm > 0 and v_comm_why is null then
    raise exception 'SIGNATURE_INVALID: a reason is required for the commission deduction' using errcode = '22023';
  end if;
  if v_comm_why is not null and length(v_comm_why) > 500 then
    raise exception 'SIGNATURE_INVALID: the commission reason is too long' using errcode = '22023';
  end if;
  if v_comm = 0 then v_comm_why := null; end if;

  -- GST: per-case snapshot; the FINAL deduction is typed by the Super Admin; rate / base are optional notes
  if p_gst_applicable is null then
    raise exception 'SIGNATURE_INVALID: state whether GST applies' using errcode = '22023';
  end if;
  if p_gst_applicable then
    v_gst := app.cancellation_amount(p_gst_amount, 'the GST deduction', false);
    if p_gst_rate is not null then
      if p_gst_rate < 0 or p_gst_rate > 100 or p_gst_rate <> round(p_gst_rate, 4) then
        raise exception 'SIGNATURE_INVALID: the GST rate must be between 0 and 100 with at most 4 decimal places' using errcode = '22023';
      end if;
      v_rate := p_gst_rate;
    end if;
    if p_gst_base_amount is not null then
      v_base := app.cancellation_amount(p_gst_base_amount, 'the GST base amount', false);
    end if;
  else
    if coalesce(p_gst_amount, 0) <> 0 or p_gst_rate is not null or p_gst_base_amount is not null then
      raise exception 'SIGNATURE_INVALID: GST details were given but GST is marked as not applicable' using errcode = '22023';
    end if;
    v_gst := 0;
  end if;

  -- government fees (each: amount > 0, description mandatory, reference optional)
  if p_fees is not null and jsonb_typeof(p_fees) <> 'array' then
    raise exception 'SIGNATURE_INVALID: the government fees must be a list' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_fees, '[]'::jsonb)) > 50 then
    raise exception 'SIGNATURE_INVALID: too many government fees (50 at most)' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_fees, '[]'::jsonb)) loop
    if jsonb_typeof(v_item) <> 'object' or (v_item - array['amount', 'description', 'reference']) <> '{}'::jsonb then
      raise exception 'SIGNATURE_INVALID: a government fee has unexpected fields' using errcode = '22023';
    end if;
    v_amt := app.cancellation_amount(app.cancellation_json_amount(v_item, 'amount'), 'a government fee amount', true);
    v_txt := nullif(btrim(coalesce(v_item ->> 'description', '')), '');
    if v_txt is null or length(v_txt) > 300 then
      raise exception 'SIGNATURE_INVALID: every government fee needs a description (up to 300 characters)' using errcode = '22023';
    end if;
    v_ref := nullif(btrim(coalesce(v_item ->> 'reference', '')), '');
    if v_ref is not null and length(v_ref) > 100 then
      raise exception 'SIGNATURE_INVALID: a government fee reference is too long' using errcode = '22023';
    end if;
    v_fees := v_fees || jsonb_build_object('amount', v_amt::numeric(14,2)::text, 'description', v_txt, 'reference', v_ref);
    v_sum_f := v_sum_f + v_amt;
  end loop;

  -- other deductions (each: amount > 0, reason mandatory; no categories)
  if p_others is not null and jsonb_typeof(p_others) <> 'array' then
    raise exception 'SIGNATURE_INVALID: the other deductions must be a list' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_others, '[]'::jsonb)) > 50 then
    raise exception 'SIGNATURE_INVALID: too many other deductions (50 at most)' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_others, '[]'::jsonb)) loop
    if jsonb_typeof(v_item) <> 'object' or (v_item - array['amount', 'reason']) <> '{}'::jsonb then
      raise exception 'SIGNATURE_INVALID: an other deduction has unexpected fields' using errcode = '22023';
    end if;
    v_amt := app.cancellation_amount(app.cancellation_json_amount(v_item, 'amount'), 'a deduction amount', true);
    v_txt := nullif(btrim(coalesce(v_item ->> 'reason', '')), '');
    if v_txt is null or length(v_txt) > 300 then
      raise exception 'SIGNATURE_INVALID: every other deduction needs a reason (up to 300 characters)' using errcode = '22023';
    end if;
    v_others := v_others || jsonb_build_object('amount', v_amt::numeric(14,2)::text, 'reason', v_txt);
    v_sum_o := v_sum_o + v_amt;
  end loop;

  v_total := v_comm + v_gst + v_sum_f + v_sum_o;
  if v_total > 999999999999.99 then
    raise exception 'SIGNATURE_INVALID: the deductions are too large' using errcode = '22023';
  end if;

  -- normalised inputs -> fingerprint (idempotent replay compares THIS, not the order the rows were typed in)
  v_norm := jsonb_build_object(
    'booking', p_booking_id, 'reason', v_reason,
    'commission', jsonb_build_object('amount', v_comm::numeric(14,2)::text, 'reason', v_comm_why),
    'gst', jsonb_build_object('applicable', p_gst_applicable, 'rate', v_rate::text, 'base', v_base::numeric(14,2)::text, 'amount', v_gst::numeric(14,2)::text),
    'fees', coalesce((select jsonb_agg(x order by x::text) from unnest(v_fees) x), '[]'::jsonb),
    'others', coalesce((select jsonb_agg(x order by x::text) from unnest(v_others) x), '[]'::jsonb),
    'red', p_red_approval_id);
  v_fp := md5(v_norm::text);

  perform pg_advisory_xact_lock(hashtextextended('cancel_open:' || v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into c from public.cancellation_cases x where x.initiated_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if c.input_fingerprint = v_fp and c.booking_id = p_booking_id then
      return jsonb_build_object('id', c.id, 'state', c.state, 'replayed', true, 'paid_total', c.paid_total,
                                'total_deductions', c.total_deductions, 'refund_amount', c.refund_amount, 'shortfall_amount', c.shortfall_amount);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different cancellation case' using errcode = '55000';
  end if;

  -- booking: SHARE lock (payments also take it in SHARE mode; Cancel & Release takes it for UPDATE)
  select * into b from public.bookings x where x.id = p_booking_id for share;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if b.status not in ('reserved', 'booked') then
    raise exception 'SIGNATURE_CONFLICT: only a reserved or booked booking can be cancelled; this one is %', b.status using errcode = '55000';
  end if;
  if exists (select 1 from public.cancellation_cases x where x.booking_id = p_booking_id and x.state in ('awaiting_approval', 'on_hold', 'approved')) then
    raise exception 'SIGNATURE_CONFLICT: this booking already has an open cancellation case' using errcode = '55000';
  end if;

  -- optional Red EMI linkage: the approval must be APPROVED, for THIS booking, the booking must be booked, and it may back only one live case
  if p_red_approval_id is not null then
    select * into red from public.emi_red_approvals r where r.id = p_red_approval_id for share;
    if not found then
      raise exception 'SIGNATURE_NOT_FOUND: the Red EMI approval was not found' using errcode = 'P0002';
    end if;
    if red.booking_id <> p_booking_id then
      raise exception 'SIGNATURE_INVALID: the Red EMI approval belongs to a different booking' using errcode = '22023';
    end if;
    if red.decision <> 'approved' then
      raise exception 'SIGNATURE_CONFLICT: the Red EMI approval is not approved (%)', red.decision using errcode = '55000';
    end if;
    if b.status <> 'booked' then
      raise exception 'SIGNATURE_CONFLICT: a Red EMI cancellation needs a booked booking' using errcode = '55000';
    end if;
    if exists (select 1 from public.cancellation_cases x where x.red_approval_id = p_red_approval_id and x.state <> 'withdrawn') then
      raise exception 'SIGNATURE_CONFLICT: this Red EMI approval already backs a cancellation case' using errcode = '55000';
    end if;
  end if;

  -- amount-paid basis: the ONE definition (posted CRM payments of the booking)
  select * into v_basis from app.booking_paid_basis(p_booking_id);
  if v_total > v_basis.paid_total then
    v_state := 'on_hold'; v_refund := null; v_short := v_total - v_basis.paid_total;
  else
    v_state := 'awaiting_approval'; v_refund := v_basis.paid_total - v_total; v_short := null;
  end if;

  insert into public.cancellation_cases (
    booking_id, customer_id, plot_id, booking_status_at_open, origin, red_approval_id, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key)
  values (
    b.id, b.customer_id, b.plot_id, b.status, case when p_red_approval_id is null then 'manual' else 'emi_red' end, p_red_approval_id, v_state, v_reason,
    v_basis.paid_manual, v_basis.paid_gateway, v_basis.paid_total, v_basis.paid_count,
    v_comm, v_comm_why, p_gst_applicable, v_rate, v_base, v_gst,
    v_total, v_refund, v_short, v_fp, v_actor, p_idempotency_key)
  returning * into c;

  for v_item in select x from unnest(v_fees) x loop
    insert into public.cancellation_government_fees (case_id, amount, description, reference)
    values (c.id, (v_item ->> 'amount')::numeric, v_item ->> 'description', v_item ->> 'reference');
  end loop;
  for v_item in select x from unnest(v_others) x loop
    insert into public.cancellation_other_deductions (case_id, amount, reason)
    values (c.id, (v_item ->> 'amount')::numeric, v_item ->> 'reason');
  end loop;

  return jsonb_build_object('id', c.id, 'state', c.state, 'replayed', false, 'paid_total', c.paid_total,
                            'total_deductions', c.total_deductions, 'refund_amount', c.refund_amount, 'shortfall_amount', c.shortfall_amount);
end;
$$;

-- ---- APPROVE: one Super Admin approval covers the cancellation AND the calculated refund amount (frozen interpretation I-1) ----------------------
-- Refused: on hold, withdrawn; replayed safely if already approved / completed. Revalidates, under locks, that the amount paid is unchanged since
-- the case was opened (a payment or a late gateway success makes the basis stale), the booking is still reserved/booked, the deduction
-- snapshot adds up, and any linked Red approval is still valid.
create function public.rpc_approve_cancellation_case(p_case_id uuid, p_remark text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  c        public.cancellation_cases;
  b        public.bookings;
  red      public.emi_red_approvals;
  v_basis  record;
  v_remark text := nullif(btrim(coalesce(p_remark, '')), '');
  v_booking uuid;
begin
  if v_actor is null or not app.is_super_admin() then
    raise exception 'SIGNATURE_FORBIDDEN: only the Super Admin can approve a cancellation' using errcode = '42501';
  end if;
  if v_remark is not null and length(v_remark) > 500 then
    raise exception 'SIGNATURE_INVALID: the remark is too long' using errcode = '22023';
  end if;
  select x.booking_id into v_booking from public.cancellation_cases x where x.id = p_case_id;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: cancellation case not found' using errcode = 'P0002';
  end if;
  select * into b from public.bookings x where x.id = v_booking for share;                    -- booking before case (global order)
  select * into c from public.cancellation_cases x where x.id = p_case_id for update;
  if c.state in ('approved', 'completed') then
    return jsonb_build_object('id', c.id, 'state', c.state, 'replayed', true, 'approved_at', c.approved_at);
  end if;
  if c.state = 'withdrawn' then
    raise exception 'SIGNATURE_CONFLICT: this case was withdrawn' using errcode = '55000';
  end if;
  if c.state = 'on_hold' then
    raise exception 'SIGNATURE_CONFLICT: a case on hold cannot be approved; withdraw it and open a corrected case' using errcode = '55000';
  end if;
  if b.status not in ('reserved', 'booked') then
    raise exception 'SIGNATURE_CONFLICT: the booking is no longer reserved or booked (%)', b.status using errcode = '55000';
  end if;
  select * into v_basis from app.booking_paid_basis(c.booking_id);
  if v_basis.paid_manual <> c.paid_manual or v_basis.paid_gateway <> c.paid_gateway or v_basis.paid_total <> c.paid_total or v_basis.paid_count <> c.paid_count then
    raise exception 'SIGNATURE_CONFLICT: the payments for this booking changed since the case was opened; withdraw it and open a new case' using errcode = '55000';
  end if;
  perform app.cancellation_case_consistent(c.id);
  if c.red_approval_id is not null then
    select * into red from public.emi_red_approvals r where r.id = c.red_approval_id;
    if not found or red.decision <> 'approved' or red.booking_id <> c.booking_id or b.status <> 'booked' then
      raise exception 'SIGNATURE_CONFLICT: the linked Red EMI approval is no longer valid for this booking' using errcode = '55000';
    end if;
  end if;
  update public.cancellation_cases set state = 'approved', approved_by = v_actor, approved_at = now(), approval_remark = v_remark where id = c.id
  returning * into c;
  return jsonb_build_object('id', c.id, 'state', c.state, 'replayed', false, 'approved_at', c.approved_at);
end;
$$;

-- ---- WITHDRAW: terminal, reason mandatory, no deletion; allowed from awaiting_approval, on_hold and approved; never from completed -----------------
create function public.rpc_withdraw_cancellation_case(p_case_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  c        public.cancellation_cases;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_booking uuid;
begin
  if v_actor is null or not app.is_super_admin() then
    raise exception 'SIGNATURE_FORBIDDEN: only the Super Admin can withdraw a cancellation case' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) > 500 then
    raise exception 'SIGNATURE_INVALID: a reason of 1 to 500 characters is required' using errcode = '22023';
  end if;
  select x.booking_id into v_booking from public.cancellation_cases x where x.id = p_case_id;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: cancellation case not found' using errcode = 'P0002';
  end if;
  perform 1 from public.bookings x where x.id = v_booking for share;                           -- booking before case (global order)
  select * into c from public.cancellation_cases x where x.id = p_case_id for update;
  if c.state = 'withdrawn' then
    return jsonb_build_object('id', c.id, 'state', c.state, 'replayed', true, 'withdrawn_at', c.withdrawn_at);
  end if;
  if c.state = 'completed' then
    raise exception 'SIGNATURE_CONFLICT: a completed cancellation cannot be withdrawn' using errcode = '55000';
  end if;
  update public.cancellation_cases set state = 'withdrawn', withdrawn_by = v_actor, withdrawn_at = now(), withdrawn_reason = v_reason where id = c.id
  returning * into c;
  return jsonb_build_object('id', c.id, 'state', c.state, 'replayed', false, 'withdrawn_at', c.withdrawn_at);
end;
$$;

revoke all on function public.rpc_open_cancellation_case(uuid, text, numeric, text, boolean, numeric, numeric, numeric, jsonb, jsonb, uuid, uuid) from public;
grant execute on function public.rpc_open_cancellation_case(uuid, text, numeric, text, boolean, numeric, numeric, numeric, jsonb, jsonb, uuid, uuid) to authenticated;
revoke all on function public.rpc_approve_cancellation_case(uuid, text) from public;
grant execute on function public.rpc_approve_cancellation_case(uuid, text) to authenticated;
revoke all on function public.rpc_withdraw_cancellation_case(uuid, text) from public;
grant execute on function public.rpc_withdraw_cancellation_case(uuid, text) to authenticated;
