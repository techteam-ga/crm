-- Receipt layout v2 (client-supplied SwapnaBhoomi Township layouts; resolves the layout / logo / signature part of CD-5 — the receipt
-- NUMBER format is still the DEV placeholder).
--   * BOOKING AMOUNT RECEIPT for the FIRST payment of a booking, MONEY RECEIPT for every later payment (EMI / part / balance / full).
--   * The PDF is still rendered ONLY from the immutable snapshot, so the snapshot gains the figures the new layouts print
--     (schema_version 2). Stored receipts keep their v1 snapshot and their already-stored PDF (append-only, nothing rewritten).
--   * Totals / outstanding use the existing PLACEHOLDER price basis (CD-2, app.booking_total_price) and the booking_outstanding rule,
--     frozen at issue time like every other snapshot field.

-- Running totals use round(x, 2), not ::numeric(14,2): a cumulative total may exceed the per-payment column limit, and a receipt
-- figure must never make recording a payment fail.
-- ---- 1. snapshot builder v2 (every v1 key kept, including the associate filled since 20270207100000_sales_attribution) ---------------------
create or replace function app.build_receipt_snapshot(p_payment_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'schema_version', 2,
    'payment_id', p.id,
    'booking_id', p.booking_id,
    'customer_id', p.customer_id,
    'project', pr.name,
    'plot_no', pl.plot_no,
    'customer', c.name,
    'associate', (select a.full_name from public.associates a where a.id = b.associate_id),
    'payment_type', t.label,
    'payment_mode', m.label,
    'amount', p.amount::text,
    'txn_ref', p.txn_ref,
    'payment_date', p.payment_date::text,
    'collected_by', u.full_name,
    'collected_by_user_id', u.user_id,
    -- v2 ------------------------------------------------------------------------------------------------------------------------------
    'receipt_kind', case when prev.cnt = 0 then 'booking' else 'money' end,
    'customer_phone', c.phone,
    'payment_type_code', t.code,
    'payment_mode_code', m.code,
    'total_price', tp.total::text,
    'paid_before', prev.total::text,
    'paid_to_date', round(prev.total + p.amount, 2)::text,
    'outstanding', case when tp.total is null then null
                        else round(tp.total - prev.total - p.amount + pen.total, 2)::text end,
    'emi_seq', emi.seq,
    'emi_count', case when emi.seq is null then null
                      else (select count(*) from public.emi_instalments i2 where i2.booking_id = p.booking_id)::integer end
  )
  from public.payments p
  join public.bookings b on b.id = p.booking_id
  join public.plots pl on pl.id = b.plot_id
  join public.projects pr on pr.id = pl.project_id
  join public.customers c on c.id = p.customer_id
  join public.master_items t on t.id = p.payment_type_id
  join public.master_items m on m.id = p.payment_mode_id
  join public.users u on u.id = p.collected_by
  -- earlier, non-reversed payments of the same booking. "Earlier" = posted before (created_at); for payments posted in the same
  -- transaction, the ones that already hold a receipt were posted first.
  cross join lateral (
    select count(*)::integer as cnt, round(coalesce(sum(x.amount), 0), 2) as total
    from public.payments x
    where x.booking_id = p.booking_id and x.id <> p.id
      and (x.created_at < p.created_at
           or (x.created_at = p.created_at and exists (select 1 from public.receipts r where r.payment_id = x.id)))
      and not exists (select 1 from public.payment_reversals rv where rv.payment_id = x.id)
  ) prev
  cross join lateral (select app.booking_total_price(b.plot_id, b.rate, b.discount) as total) tp
  cross join lateral (
    select round(coalesce(sum(lp.amount), 0), 2) as total from public.late_penalties lp where lp.booking_id = p.booking_id
  ) pen
  left join lateral (
    select i.seq from public.emi_allocations ea join public.emi_instalments i on i.id = ea.instalment_id
    where ea.payment_id = p.id limit 1
  ) emi on true
  where p.id = p_payment_id
$$;
revoke all on function app.build_receipt_snapshot(uuid) from public;

-- ---- 2. app.post_payment: insert the EMI allocation BEFORE issuing the receipt, so the snapshot can record the instalment number ----------
-- Same transaction as before: an over-allocation still rolls back the payment, the ledger entry and the receipt together. Single-line
-- anchors keep the patch independent of the line endings the function was created with.
do $$
declare def text; patched text;
begin
  select pg_get_functiondef('app.post_payment(uuid, uuid, uuid, numeric, uuid, uuid, text, date, uuid, uuid, uuid, boolean)'::regprocedure)
    into def;
  if position('v_rc := app.issue_receipt(v_id, ''payment'');' in def) = 0
     or position('return jsonb_build_object(''id'', v_id, ''replayed'', false,' in def) = 0 then
    raise exception 'receipt_layout_v2: app.post_payment does not have the expected shape; patch not applied';
  end if;
  patched := replace(def, 'v_rc := app.issue_receipt(v_id, ''payment'');', '-- receipt issued after the EMI allocation (receipt layout v2)');
  patched := replace(patched, 'return jsonb_build_object(''id'', v_id, ''replayed'', false,',
                     'v_rc := app.issue_receipt(v_id, ''payment''); return jsonb_build_object(''id'', v_id, ''replayed'', false,');
  execute patched;
end $$;
