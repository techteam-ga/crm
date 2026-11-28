-- SIGNATURE · Week 3 / Sub-milestone 3E-B — ONE financial posting core (manual + gateway) and the service-only gateway functions. LOCAL; not pushed.
-- Refs: FR-PGW-003 (success only after server-side verification), FR-PGW-004 (payment -> ledger -> receipt -> EMI), FR-PGW-005,
--       FR-ACC-007, SEC-06, SEC-07, SEC-09, SEC-13; docs/WEEK_3E_RAZORPAY_PLAN.md.
-- WHAT THIS DOES NOT DO (open decisions — nothing below resolves them):
--   OI-14  no gateway fee is added;   CD-17 / OI-18  no refund and no late-success resolution: an unsafe-to-post capture becomes 'needs_review'
--   with NO payment, ledger entry, receipt or allocation;   CD-1 / CD-2  no price, no outstanding balance;   CD-6  no automatic or FIFO EMI
--   allocation (an order names its instalment explicitly);   CD-20  no notifications;   CD-4  no payment type / mode values.
-- Existing rows are untouched. rpc_record_payment keeps its signature, defaults, grants, permissions, messages and error codes.

-- ---- 1. receipts: allow a trusted system poster to be named as the issuer ---------------------------------------------------------------
-- The ONLY change to app.issue_receipt: issued_by = coalesce(auth.uid(), <system actor set by the gateway posting function>).
-- A signed-in poster (manual payment) is unchanged because auth.uid() is not null. Without this, a service-role posting (no auth.uid())
-- could not satisfy receipts.issued_by NOT NULL.
create or replace function app.issue_receipt(p_payment_id uuid, p_origin text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  p  public.payments;
  r  public.receipts;
  c  public.receipt_counters;
begin
  select * into p from public.payments x where x.id = p_payment_id;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: payment not found' using errcode = 'P0002';
  end if;
  -- Serialise issuance for THIS payment first, so a concurrent duplicate never allocates (and wastes) a number.
  perform pg_advisory_xact_lock(hashtextextended('receipt:' || p_payment_id::text, 0));
  select * into r from public.receipts x where x.payment_id = p_payment_id;
  if found then
    return jsonb_build_object('id', r.id, 'receipt_no', r.receipt_no, 'created', false);
  end if;

  update public.receipt_counters set last_seq = last_seq + 1 where series = 'default' returning * into c;
  if not found then
    raise exception 'SIGNATURE_INVALID: receipt numbering is not configured' using errcode = '22023';
  end if;

  insert into public.receipts (payment_id, booking_id, customer_id, amount, receipt_series, receipt_seq, receipt_no,
                               numbering_scheme, origin, snapshot, issued_by)
  values (p.id, p.booking_id, p.customer_id, p.amount, c.series, c.last_seq, c.prefix || lpad(c.last_seq::text, c.pad_width, '0'),
          c.scheme, p_origin, app.build_receipt_snapshot(p.id),
          coalesce(auth.uid(), nullif(current_setting('app.system_actor', true), '')::uuid))
  returning * into r;
  return jsonb_build_object('id', r.id, 'receipt_no', r.receipt_no, 'created', true);
end;
$$;
revoke all on function app.issue_receipt(uuid, text) from public;

-- ---- 2. audit: gateway events (system events have no signed-in user, so they are explicit) -----------------------------------------------
-- Metadata never holds secrets, signatures, payloads, links or paths (the existing guard below also refuses such keys).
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
    'pg.status_changed', 'pg.payment_posted', 'pg.rechecked'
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

-- ---- 3. THE financial posting core (internal; not callable by any client role) --------------------------------------------------------------
-- Everything rpc_record_payment did AFTER its caller-specific checks (permission, scope, booking visibility, customer match):
--   validate -> idempotency (replay / conflict) -> booking must be booked -> optional explicit instalment -> payment -> ledger entry ->
--   receipt -> optional explicit allocation, all in the caller's transaction. The statements, their order and their messages are those of
--   the 3C function. Differences, all additive:
--     * the acting user is a PARAMETER (a manual payment passes auth.uid(); a gateway posting passes the order's creator);
--     * p_pg_transaction_id, when given, marks the payment as source 'gateway' and links it to its order;
--     * p_enforce_emi_permission = true keeps the 3C check (emi.add + scope all) for a signed-in caller; the gateway posting passes false
--       because the initiator was authorised when the order was created.
create function app.post_payment(
  p_actor uuid, p_booking_id uuid, p_customer_id uuid, p_amount numeric, p_payment_type_id uuid, p_payment_mode_id uuid,
  p_txn_ref text, p_payment_date date, p_idempotency_key uuid, p_instalment_id uuid,
  p_pg_transaction_id uuid, p_enforce_emi_permission boolean
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := p_actor;
  b        public.bookings;
  v_ref    text := nullif(btrim(coalesce(p_txn_ref, '')), '');
  v_id     uuid;
  e        public.payments;
  v_rc     jsonb;
  rc       public.receipts;
  v_alloc  uuid;
  ins      public.emi_instalments;
begin
  if p_idempotency_key is null then
    raise exception 'SIGNATURE_INVALID: a request key is required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'SIGNATURE_INVALID: the amount must be greater than zero' using errcode = '22023';
  end if;
  if p_amount <> round(p_amount, 2) then
    raise exception 'SIGNATURE_INVALID: the amount can have at most 2 decimal places' using errcode = '22023';
  end if;
  if p_amount > 999999999999.99 then
    raise exception 'SIGNATURE_INVALID: the amount is too large' using errcode = '22023';
  end if;
  if p_payment_date is null then
    raise exception 'SIGNATURE_INVALID: the payment date is required' using errcode = '22023';
  end if;
  if v_ref is not null and length(v_ref) > 100 then
    raise exception 'SIGNATURE_INVALID: the transaction reference is too long' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into e from public.payments x where x.collected_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    select a.instalment_id into v_alloc from public.emi_allocations a where a.payment_id = e.id;
    if e.booking_id = p_booking_id and e.customer_id = p_customer_id and e.amount = p_amount
       and e.payment_type_id = p_payment_type_id and e.payment_mode_id = p_payment_mode_id
       and e.txn_ref is not distinct from v_ref and e.payment_date = p_payment_date
       and v_alloc is not distinct from p_instalment_id then
      select * into rc from public.receipts x where x.payment_id = e.id;
      return jsonb_build_object('id', e.id, 'replayed', true, 'receipt_id', rc.id, 'receipt_no', rc.receipt_no, 'instalment_id', v_alloc);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different payment' using errcode = '55000';
  end if;

  select * into b from public.bookings x where x.id = p_booking_id for share;
  if b.status <> 'booked' then
    raise exception 'SIGNATURE_CONFLICT: payments can only be recorded against a confirmed (booked) booking; this one is %', b.status using errcode = '55000';
  end if;

  if p_instalment_id is not null then
    -- explicit allocation: a signed-in caller must be allowed to record EMI payments; the instalment must belong to THIS booking
    if p_enforce_emi_permission and (not app.has_permission('emi', 'add') or coalesce(app.data_scope('emi'), '') <> 'all') then
      raise exception 'SIGNATURE_FORBIDDEN: not allowed to apply a payment to an EMI instalment' using errcode = '42501';
    end if;
    select * into ins from public.emi_instalments x where x.id = p_instalment_id and x.booking_id = p_booking_id and x.customer_id = p_customer_id;
    if not found then
      raise exception 'SIGNATURE_NOT_FOUND: instalment not found for this booking' using errcode = 'P0002';
    end if;
  end if;

  insert into public.payments (booking_id, customer_id, amount, payment_type_id, payment_mode_id, txn_ref, payment_date, idempotency_key,
                               collected_by, source, pg_transaction_id)
  values (p_booking_id, p_customer_id, p_amount, p_payment_type_id, p_payment_mode_id, v_ref, p_payment_date, p_idempotency_key,
          v_actor, case when p_pg_transaction_id is null then 'manual' else 'gateway' end, p_pg_transaction_id)
  returning id into v_id;

  insert into public.ledger_entries (customer_id, booking_id, entry_type, amount, source_type, source_id, posted_by)
  values (p_customer_id, p_booking_id, 'payment', p_amount, 'payment', v_id, v_actor);

  v_rc := app.issue_receipt(v_id, 'payment');

  if p_instalment_id is not null then
    -- over-allocation raises inside the guard: payment, ledger entry and receipt roll back with it
    insert into public.emi_allocations (payment_id, instalment_id, booking_id, customer_id, amount)
    values (v_id, p_instalment_id, p_booking_id, p_customer_id, p_amount);
  end if;

  return jsonb_build_object('id', v_id, 'replayed', false, 'receipt_id', v_rc ->> 'id', 'receipt_no', v_rc ->> 'receipt_no', 'instalment_id', p_instalment_id);
end;
$$;
revoke all on function app.post_payment(uuid, uuid, uuid, numeric, uuid, uuid, text, date, uuid, uuid, uuid, boolean) from public;

-- ---- 4. rpc_record_payment: SAME signature / defaults / grants / checks; the body now delegates to the core ---------------------------------
create or replace function public.rpc_record_payment(
  p_booking_id uuid, p_customer_id uuid, p_amount numeric, p_payment_type_id uuid, p_payment_mode_id uuid,
  p_txn_ref text, p_payment_date date, p_idempotency_key uuid, p_instalment_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor  uuid := auth.uid();
  b        public.bookings;
begin
  if v_actor is null or not app.has_permission('accounts', 'add') or coalesce(app.data_scope('accounts'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to record payments' using errcode = '42501';
  end if;

  select * into b from public.bookings x where x.id = p_booking_id;
  if not found or not app.has_permission('bookings', 'view') or not app.booking_in_scope(b.created_by, b.customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if p_customer_id is null or b.customer_id <> p_customer_id then
    raise exception 'SIGNATURE_INVALID: the customer does not match the booking' using errcode = '22023';
  end if;

  return app.post_payment(v_actor, p_booking_id, p_customer_id, p_amount, p_payment_type_id, p_payment_mode_id,
                          p_txn_ref, p_payment_date, p_idempotency_key, p_instalment_id, null, true);
end;
$$;
revoke all on function public.rpc_record_payment(uuid, uuid, numeric, uuid, uuid, text, date, uuid, uuid) from public;
grant execute on function public.rpc_record_payment(uuid, uuid, numeric, uuid, uuid, text, date, uuid, uuid) to authenticated;

-- ---- 5. create a gateway order record (a SIGNED-IN user; same safest administrative gate as a manual payment) -------------------------------
-- Temporary implementation constraint (who may start an online payment before the Customer Portal is an OPEN client decision): the caller
-- needs accounts.add + scope all (exactly the manual-payment gate) AND online_payments.view, and emi.add for an instalment order.
-- No outstanding balance / price is computed: an instalment order is only checked against the REMAINING amount of that instalment, the same
-- rule the EMI allocation guard enforces at posting time. No gateway fee is added: the order amount is the amount to collect.
create function public.rpc_create_gateway_order(
  p_booking_id uuid, p_customer_id uuid, p_amount numeric, p_payment_type_id uuid, p_payment_mode_id uuid,
  p_idempotency_key uuid, p_instalment_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  b       public.bookings;
  t       public.pg_transactions;
  v_mode  jsonb;
  v_rem   numeric;
  v_ok    boolean;
begin
  if v_actor is null or not app.has_permission('accounts', 'add') or coalesce(app.data_scope('accounts'), '') <> 'all'
     or not app.has_permission('online_payments', 'view') or coalesce(app.data_scope('online_payments'), '') <> 'all' then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to start online payments' using errcode = '42501';
  end if;

  select * into b from public.bookings x where x.id = p_booking_id;
  if not found or not app.has_permission('bookings', 'view') or not app.booking_in_scope(b.created_by, b.customer_id) then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  if p_customer_id is null or b.customer_id <> p_customer_id then
    raise exception 'SIGNATURE_INVALID: the customer does not match the booking' using errcode = '22023';
  end if;
  if p_idempotency_key is null then
    raise exception 'SIGNATURE_INVALID: a request key is required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'SIGNATURE_INVALID: the amount must be greater than zero' using errcode = '22023';
  end if;
  if p_amount <> round(p_amount, 2) then
    raise exception 'SIGNATURE_INVALID: the amount can have at most 2 decimal places' using errcode = '22023';
  end if;
  if p_amount > 999999999999.99 then
    raise exception 'SIGNATURE_INVALID: the amount is too large' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('pg_order:' || v_actor::text || ':' || p_idempotency_key::text, 0));
  select * into t from public.pg_transactions x where x.created_by = v_actor and x.idempotency_key = p_idempotency_key;
  if found then
    if t.booking_id = p_booking_id and t.customer_id = p_customer_id and t.amount = p_amount
       and t.payment_type_id = p_payment_type_id and t.payment_mode_id = p_payment_mode_id
       and t.instalment_id is not distinct from p_instalment_id then
      return jsonb_build_object('id', t.id, 'replayed', true, 'status', t.status, 'gateway_order_id', t.gateway_order_id,
                                'amount_paise', t.amount_paise);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this request key was already used for a different online payment' using errcode = '55000';
  end if;

  if not exists (select 1 from public.settings s where s.key = 'payments.gateway_enabled' and s.value = 'true'::jsonb) then
    raise exception 'SIGNATURE_CONFLICT: online payments are not enabled' using errcode = '55000';
  end if;
  select s.value into v_mode from public.settings s where s.key = 'payments.gateway_mode';
  if v_mode is distinct from '"test"'::jsonb then
    raise exception 'SIGNATURE_CONFLICT: only test mode is available' using errcode = '55000';   -- no live use exists yet
  end if;

  select (m.master_type = 'payment_type' and m.is_active) into v_ok from public.master_items m where m.id = p_payment_type_id;
  if not coalesce(v_ok, false) then
    raise exception 'SIGNATURE_INVALID: payment type must be an active Payment Type' using errcode = '22023';
  end if;
  select (m.master_type = 'payment_mode' and m.is_active) into v_ok from public.master_items m where m.id = p_payment_mode_id;
  if not coalesce(v_ok, false) then
    raise exception 'SIGNATURE_INVALID: payment mode must be an active Payment Mode' using errcode = '22023';
  end if;

  select * into b from public.bookings x where x.id = p_booking_id for share;
  if b.status <> 'booked' then
    raise exception 'SIGNATURE_CONFLICT: online payments can only be started for a confirmed (booked) booking; this one is %', b.status using errcode = '55000';
  end if;

  if p_instalment_id is not null then
    if not app.has_permission('emi', 'add') or coalesce(app.data_scope('emi'), '') <> 'all' then
      raise exception 'SIGNATURE_FORBIDDEN: not allowed to apply a payment to an EMI instalment' using errcode = '42501';
    end if;
    select s.remaining_amount into v_rem from public.emi_instalment_state s
    where s.id = p_instalment_id and s.booking_id = p_booking_id and s.customer_id = p_customer_id;
    if not found then
      raise exception 'SIGNATURE_NOT_FOUND: instalment not found for this booking' using errcode = 'P0002';
    end if;
    if p_amount > v_rem then
      raise exception 'SIGNATURE_INVALID: the payment exceeds the amount still due on this instalment' using errcode = '22023';
    end if;
  end if;

  insert into public.pg_transactions (booking_id, customer_id, instalment_id, amount, mode, payment_type_id, payment_mode_id,
                                      idempotency_key, created_by)
  values (p_booking_id, p_customer_id, p_instalment_id, p_amount, 'test', p_payment_type_id, p_payment_mode_id, p_idempotency_key, v_actor)
  returning * into t;
  return jsonb_build_object('id', t.id, 'replayed', false, 'status', t.status, 'gateway_order_id', t.gateway_order_id,
                            'amount_paise', t.amount_paise);
end;
$$;
revoke all on function public.rpc_create_gateway_order(uuid, uuid, numeric, uuid, uuid, uuid, uuid) from public;
grant execute on function public.rpc_create_gateway_order(uuid, uuid, numeric, uuid, uuid, uuid, uuid) to authenticated;

-- ---- 6. SERVICE-ONLY gateway functions (the server calls them with the service role; no end-user role can execute them) -----------------------
-- Records the gateway's order id on the order record, once.
create function public.rpc_attach_gateway_order(p_id uuid, p_order_id text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.pg_transactions;
begin
  select * into t from public.pg_transactions x where x.id = p_id for update;
  if not found then
    raise exception 'SIGNATURE_NOT_FOUND: gateway transaction not found' using errcode = 'P0002';
  end if;
  if t.gateway_order_id is not null then
    if t.gateway_order_id = p_order_id then
      return jsonb_build_object('id', t.id, 'gateway_order_id', t.gateway_order_id, 'replayed', true);
    end if;
    raise exception 'SIGNATURE_CONFLICT: this transaction already has a different gateway order' using errcode = '55000';
  end if;
  if t.status <> 'created' then
    raise exception 'SIGNATURE_CONFLICT: the order can only be attached while the transaction is created' using errcode = '55000';
  end if;
  update public.pg_transactions set gateway_order_id = p_order_id where id = p_id;
  return jsonb_build_object('id', t.id, 'gateway_order_id', p_order_id, 'replayed', false);
end;
$$;

-- The browser reported a checkout response AND the server verified its signature: that is proof of an ATTEMPT, never of money.
-- created / failed -> pending. It never creates a payment, ledger entry, receipt or allocation.
create function public.rpc_gateway_note_checkout(p_order_id text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare t public.pg_transactions;
begin
  select * into t from public.pg_transactions x where x.gateway_order_id = p_order_id for update;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  if t.status in ('created', 'failed') then
    update public.pg_transactions set status = 'pending', failure_code = null where id = t.id;
    perform app.write_audit('pg.status_changed', null, null, 'success', 'pg_transactions', t.id::text,
                            jsonb_build_object('from', t.status, 'to', 'pending', 'via', 'checkout'), null, null);
    return jsonb_build_object('found', true, 'id', t.id, 'status', 'pending', 'changed', true);
  end if;
  return jsonb_build_object('found', true, 'id', t.id, 'status', t.status, 'changed', false);
end;
$$;

-- THE verified-result entry point. Called only AFTER the server has verified a webhook signature (or fetched the payment from the gateway).
-- p_outcome: 'captured' (money received) | 'authorized' (attempt in progress) | 'failed' | 'ignored' (a signed event we do not act on).
-- Atomic: the order row is locked first; the event record, the status change and (on a safe capture) payment + ledger entry + receipt +
-- optional allocation all commit together or not at all. A capture that cannot be posted safely becomes needs_review and creates NO
-- financial row. p_event_id may be NULL for a server-side fetch (no webhook event to record).
create function public.rpc_apply_gateway_event(
  p_event_id text, p_event_type text, p_order_id text, p_payment_id text, p_outcome text,
  p_amount_paise bigint, p_currency text, p_payload_sha256 text, p_verified_via text,
  p_paid_at timestamptz, p_failure_code text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t        public.pg_transactions;
  ev       public.pg_webhook_events;
  b        public.bookings;
  v_rem    numeric;
  v_reason text;
  v_pay    jsonb;
  v_mode   jsonb;
  v_date   date;
  v_from   text;
  v_code   text;
  v_state  text;
begin
  if p_outcome is null or p_outcome not in ('captured', 'authorized', 'failed', 'ignored') then
    raise exception 'SIGNATURE_INVALID: unknown gateway outcome' using errcode = '22023';
  end if;
  if p_verified_via is null or p_verified_via not in ('webhook', 'server_fetch') then
    raise exception 'SIGNATURE_INVALID: the proof of the result is required' using errcode = '22023';
  end if;
  if p_order_id is null or length(p_order_id) = 0 then
    raise exception 'SIGNATURE_INVALID: the gateway order id is required' using errcode = '22023';
  end if;
  if p_event_id is not null and (p_event_type is null or p_payload_sha256 is null) then
    raise exception 'SIGNATURE_INVALID: an event needs its type and payload hash' using errcode = '22023';
  end if;

  -- event deduplication (webhook retries / repeated delivery): serialise per event id, then look it up
  if p_event_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pg_event:' || p_event_id, 0));
    select * into ev from public.pg_webhook_events x where x.event_id = p_event_id;
    if found then
      return jsonb_build_object('duplicate', true, 'outcome', ev.outcome);
    end if;
  end if;

  select * into t from public.pg_transactions x where x.gateway_order_id = p_order_id for update;
  if not found then
    if p_event_id is not null then
      insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, payload_sha256, outcome, reason_code)
      values (p_event_id, p_event_type, p_order_id, p_payment_id, p_payload_sha256, 'unknown_order', null);
    end if;
    return jsonb_build_object('outcome', 'unknown_order');
  end if;
  v_from := t.status;

  if p_outcome = 'ignored' then
    if p_event_id is not null then
      insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, pg_transaction_id, payload_sha256, outcome)
      values (p_event_id, p_event_type, p_order_id, p_payment_id, t.id, p_payload_sha256, 'ignored');
    end if;
    return jsonb_build_object('outcome', 'ignored', 'status', t.status);
  end if;

  if p_outcome = 'authorized' then
    if t.status in ('created', 'failed') then
      update public.pg_transactions set status = 'pending', failure_code = null where id = t.id;
      perform app.write_audit('pg.status_changed', null, null, 'success', 'pg_transactions', t.id::text,
                              jsonb_build_object('from', v_from, 'to', 'pending', 'via', p_verified_via), null, null);
      v_state := 'pending';
    else
      v_state := t.status;
    end if;
    if p_event_id is not null then
      insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, pg_transaction_id, payload_sha256, outcome)
      values (p_event_id, p_event_type, p_order_id, p_payment_id, t.id, p_payload_sha256, 'pending');
    end if;
    return jsonb_build_object('outcome', 'pending', 'status', v_state);
  end if;

  if p_outcome = 'failed' then
    if t.status in ('created', 'pending', 'failed') then
      v_code := coalesce(nullif(left(regexp_replace(coalesce(p_failure_code, ''), '[^A-Za-z0-9_.-]', '', 'g'), 64), ''), 'failed');
      if t.status is distinct from 'failed' or t.failure_code is distinct from v_code then
        update public.pg_transactions set status = 'failed', failure_code = v_code where id = t.id;
        if v_from <> 'failed' then
          perform app.write_audit('pg.status_changed', null, null, 'success', 'pg_transactions', t.id::text,
                                  jsonb_build_object('from', v_from, 'to', 'failed', 'via', p_verified_via, 'code', v_code), null, null);
        end if;
      end if;
      v_state := 'failed';
      if p_event_id is not null then
        insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, pg_transaction_id, payload_sha256, outcome, reason_code)
        values (p_event_id, p_event_type, p_order_id, p_payment_id, t.id, p_payload_sha256, 'recorded_failed', null);
      end if;
      return jsonb_build_object('outcome', 'recorded_failed', 'status', v_state);
    end if;
    -- a failure event for an order that is already finalised (late / out-of-order): nothing changes
    if p_event_id is not null then
      insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, pg_transaction_id, payload_sha256, outcome, reason_code)
      values (p_event_id, p_event_type, p_order_id, p_payment_id, t.id, p_payload_sha256, 'ignored', 'already_final');
    end if;
    return jsonb_build_object('outcome', 'ignored', 'status', t.status);
  end if;

  -- ---- captured ------------------------------------------------------------------------------------------------------------------------
  if p_payment_id is null or length(p_payment_id) = 0 then
    raise exception 'SIGNATURE_INVALID: the gateway payment id is required for a capture' using errcode = '22023';
  end if;

  if t.status = 'success' then
    if t.gateway_payment_id = p_payment_id then
      -- the same capture again (webhook retry, callback + webhook): the order is already posted; return the existing payment
      if p_event_id is not null then
        insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, pg_transaction_id, payload_sha256, outcome, reason_code)
        values (p_event_id, p_event_type, p_order_id, p_payment_id, t.id, p_payload_sha256, 'posted', 'already_posted');
      end if;
      return jsonb_build_object('outcome', 'posted', 'status', 'success', 'replayed', true,
                                'payment_id', (select p.id from public.payments p where p.pg_transaction_id = t.id));
    end if;
    -- a DIFFERENT gateway payment captured against an order that is already posted: never posted a second time; evidence only
    if p_event_id is not null then
      insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, pg_transaction_id, payload_sha256, outcome, reason_code)
      values (p_event_id, p_event_type, p_order_id, p_payment_id, t.id, p_payload_sha256, 'needs_review', 'second_payment_for_order');
    end if;
    return jsonb_build_object('outcome', 'needs_review', 'status', 'success', 'reason', 'second_payment_for_order');
  end if;
  if t.status = 'needs_review' then
    if p_event_id is not null then
      insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, pg_transaction_id, payload_sha256, outcome, reason_code)
      values (p_event_id, p_event_type, p_order_id, p_payment_id, t.id, p_payload_sha256, 'needs_review', 'already_needs_review');
    end if;
    return jsonb_build_object('outcome', 'needs_review', 'status', 'needs_review', 'reason', t.review_reason);
  end if;

  -- verify before any financial write: currency, amount (paise), mode, booking eligibility, explicit instalment
  if p_currency is distinct from 'INR' then
    v_reason := 'currency_mismatch';
  elsif p_amount_paise is distinct from t.amount_paise then
    v_reason := 'amount_mismatch';
  else
    select s.value into v_mode from public.settings s where s.key = 'payments.gateway_mode';
    if v_mode is distinct from to_jsonb(t.mode) then
      v_reason := 'mode_mismatch';
    end if;
  end if;
  if v_reason is null then
    select * into b from public.bookings x where x.id = t.booking_id for share;
    if b.status <> 'booked' then
      v_reason := 'booking_not_eligible';
    end if;
  end if;
  if v_reason is null and t.instalment_id is not null then
    select s.remaining_amount into v_rem from public.emi_instalment_state s where s.id = t.instalment_id;
    if v_rem is null or t.amount > v_rem then
      v_reason := 'instalment_not_payable';
    end if;
  end if;

  if v_reason is null then
    v_date := coalesce((p_paid_at at time zone 'Asia/Kolkata')::date, app.today_ist());
    begin
      -- the shared core; the savepoint rolls back payment + ledger + receipt (+ number) + allocation together if the core refuses
      perform set_config('app.system_actor', t.created_by::text, true);
      v_pay := app.post_payment(t.created_by, t.booking_id, t.customer_id, t.amount, t.payment_type_id, t.payment_mode_id,
                                p_payment_id, v_date, t.id, t.instalment_id, t.id, false);
      perform set_config('app.system_actor', '', true);
    exception when sqlstate '22023' or sqlstate '55000' or sqlstate '23514' or sqlstate '23503' or sqlstate 'P0002' then
      perform set_config('app.system_actor', '', true);
      v_reason := case when sqlerrm like '%still due%' then 'instalment_not_payable' else 'posting_refused' end;
      v_pay := null;
    end;
  end if;

  if v_reason is not null then
    update public.pg_transactions set status = 'needs_review', review_reason = v_reason where id = t.id;
    perform app.write_audit('pg.status_changed', null, null, 'success', 'pg_transactions', t.id::text,
                            jsonb_build_object('from', v_from, 'to', 'needs_review', 'reason', v_reason, 'via', p_verified_via), null, null);
    if p_event_id is not null then
      insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, pg_transaction_id, payload_sha256, outcome, reason_code)
      values (p_event_id, p_event_type, p_order_id, p_payment_id, t.id, p_payload_sha256, 'needs_review', v_reason);
    end if;
    return jsonb_build_object('outcome', 'needs_review', 'status', 'needs_review', 'reason', v_reason);
  end if;

  update public.pg_transactions set status = 'success', gateway_payment_id = p_payment_id, verified_via = p_verified_via, failure_code = null
  where id = t.id;
  perform app.write_audit('pg.payment_posted', null, null, 'success', 'pg_transactions', t.id::text,
                          jsonb_build_object('from', v_from, 'payment_id', v_pay ->> 'id', 'receipt_id', v_pay ->> 'receipt_id',
                                             'amount', t.amount, 'instalment_id', t.instalment_id, 'via', p_verified_via), null, null);
  if p_event_id is not null then
    insert into public.pg_webhook_events (event_id, event_type, gateway_order_id, gateway_payment_id, pg_transaction_id, payload_sha256, outcome)
    values (p_event_id, p_event_type, p_order_id, p_payment_id, t.id, p_payload_sha256, 'posted');
  end if;
  return jsonb_build_object('outcome', 'posted', 'status', 'success', 'replayed', false, 'payment_id', v_pay ->> 'id',
                            'receipt_id', v_pay ->> 'receipt_id', 'receipt_no', v_pay ->> 'receipt_no');
end;
$$;

-- Reconciliation action (P18 "Re-check Status"): the signed-in user's re-check is recorded.
create function public.rpc_audit_pg_recheck(p_actor uuid, p_pg_transaction_id uuid, p_result text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v_login text;
begin
  select u.user_id::text into v_login from public.users u where u.id = p_actor;
  perform app.write_audit('pg.rechecked', p_actor, v_login, 'success', 'pg_transactions', p_pg_transaction_id::text,
                          jsonb_build_object('result', left(coalesce(p_result, ''), 32)), null, null);
end;
$$;

revoke all on function public.rpc_attach_gateway_order(uuid, text) from public;
grant execute on function public.rpc_attach_gateway_order(uuid, text) to service_role;
revoke all on function public.rpc_gateway_note_checkout(text) from public;
grant execute on function public.rpc_gateway_note_checkout(text) to service_role;
revoke all on function public.rpc_apply_gateway_event(text, text, text, text, text, bigint, text, text, text, timestamptz, text) from public;
grant execute on function public.rpc_apply_gateway_event(text, text, text, text, text, bigint, text, text, text, timestamptz, text) to service_role;
revoke all on function public.rpc_audit_pg_recheck(uuid, uuid, text) from public;
grant execute on function public.rpc_audit_pg_recheck(uuid, uuid, text) to service_role;
