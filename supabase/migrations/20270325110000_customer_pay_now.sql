-- SIGNATURE · Finance BRD alignment, Phase 4 (G12): Customer "Pay Now" with data scope 'own' (BRD 8.3, 9.19 FR-PGW-002, §14 /me/*).
-- The existing rpc_create_gateway_order is staff-only (accounts.add + online_payments scope 'all'). This is the customer-safe variant: SAME arguments and the
-- SAME order record, but the customer is DERIVED FROM THE LOGIN LINK (customers.user_id = auth.uid()); a client-supplied customer / booking that is not
-- the caller's own is "not found" (no IDOR, no existence leak). Only the FAKE gateway adapter exists (no Razorpay call); money is still posted only by the
-- server after a verified result (3E-B), never by this function.

create function public.rpc_create_own_gateway_order(
  p_booking_id uuid, p_customer_id uuid, p_amount numeric, p_payment_type_id uuid, p_payment_mode_id uuid,
  p_idempotency_key uuid, p_instalment_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_cust  uuid;
  b       public.bookings;
  t       public.pg_transactions;
  v_mode  jsonb;
  v_rem   numeric;
  v_ok    boolean;
begin
  if v_actor is null or not app.has_permission('online_payments', 'add') or coalesce(app.data_scope('online_payments'), '') <> 'own'
     or not app.has_permission('accounts', 'view') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to pay online' using errcode = '42501';
  end if;
  select c.id into v_cust from public.customers c where c.user_id = v_actor;
  if v_cust is null then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
  end if;
  select * into b from public.bookings x where x.id = p_booking_id and x.customer_id = v_cust;
  if not found or p_customer_id is distinct from v_cust then
    raise exception 'SIGNATURE_NOT_FOUND: booking not found' using errcode = 'P0002';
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
    if t.booking_id = p_booking_id and t.customer_id = v_cust and t.amount = p_amount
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
    raise exception 'SIGNATURE_CONFLICT: only test mode is available' using errcode = '55000';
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
    select s.remaining_amount into v_rem from public.emi_instalment_state s
    where s.id = p_instalment_id and s.booking_id = p_booking_id and s.customer_id = v_cust;
    if not found then
      raise exception 'SIGNATURE_NOT_FOUND: instalment not found for this booking' using errcode = 'P0002';
    end if;
    if p_amount > v_rem then
      raise exception 'SIGNATURE_INVALID: the payment exceeds the amount still due on this instalment' using errcode = '22023';
    end if;
  end if;

  insert into public.pg_transactions (booking_id, customer_id, instalment_id, amount, mode, payment_type_id, payment_mode_id,
                                      idempotency_key, created_by)
  values (p_booking_id, v_cust, p_instalment_id, p_amount, 'test', p_payment_type_id, p_payment_mode_id, p_idempotency_key, v_actor)
  returning * into t;
  return jsonb_build_object('id', t.id, 'replayed', false, 'status', t.status, 'gateway_order_id', t.gateway_order_id,
                            'amount_paise', t.amount_paise);
end;
$$;
revoke all on function public.rpc_create_own_gateway_order(uuid, uuid, numeric, uuid, uuid, uuid, uuid) from public;
grant execute on function public.rpc_create_own_gateway_order(uuid, uuid, numeric, uuid, uuid, uuid, uuid) to authenticated;

-- A customer reads ONLY the online payments of his own customer record (scope 'own'); staff 'all' policy is unchanged.
create policy pg_transactions_select_own on public.pg_transactions for select to authenticated
  using (app.has_permission('online_payments', 'view') and coalesce(app.data_scope('online_payments'), '') = 'own'
         and exists (select 1 from public.customers c where c.id = customer_id and c.user_id = auth.uid()));

-- Default permission (editable by the Super Admin): the Customer role may Pay Now for own dues (Table 9 "Pay own dues"; PLACEHOLDER default, client to confirm).
insert into public.role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope)
select r.id, 'online_payments', true, true, false, false, 'own'
  from public.roles r where r.name = 'Customer' and not r.is_system
on conflict (role_id, module_key) do nothing;
