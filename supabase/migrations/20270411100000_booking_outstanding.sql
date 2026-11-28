-- SIGNATURE · Finance Phase 2 / G6 — BOOKING TOTAL PRICE, OUTSTANDING & OVERDUE, LEDGER RUNNING BALANCE (FR-ACC-001, FR-ACC-008, BRD P16 / P21, CD-2, CD-19).
-- The SRS never defines the price formula (CD-2) nor the ledger sign convention (CD-19). Both are PLACEHOLDERS built from facts that already exist:
--   * total_price  = DERIVED (never stored) from the booking's own captured rate and discount and the plot's area, per the setting
--                    finance.total_price_basis:  'area_x_rate_minus_discount' (default: plot area x booking rate - discount)
--                                                'rate_minus_discount'        (booking rate - discount; rate is already a total)
--                    NULL (shown as "Price not set") when any input is missing; never below 0.
--   * outstanding  = total_price - total_paid (net of reversals) + late penalties charged. NULL while the price is NULL. No stored balance.
--   * running balance (ledger) = cumulative (debit - credit) in time order. Customer-account convention (CD-19 placeholder): a payment is a credit, a
--                    reversal / refund / penalty is a debit, so a negative balance = money the customer has net-paid.
--   * next_due_date: EMI = earliest instalment not fully paid; Full Payment = the due record from G9. overdue_amount = unpaid part already due.
-- Visibility: security_invoker views; the outstanding view additionally needs the accounts.view permission (a view of payments the caller cannot see
-- would otherwise show every booking as fully outstanding).

insert into public.settings (key, value, category, description, is_placeholder) values
  ('finance.total_price_basis', '"area_x_rate_minus_discount"'::jsonb, 'finance',
   'PLACEHOLDER – client to confirm (CD-2). How a booking''s total price is derived: "area_x_rate_minus_discount" (plot area x booking rate - discount) or "rate_minus_discount" (rate - discount). Units of rate / discount are not defined by the SRS.', true)
on conflict (key) do nothing;

create function app.booking_total_price(p_plot_id uuid, p_rate numeric, p_discount numeric) returns numeric
language plpgsql stable security definer set search_path = ''
as $$
declare v_basis text; v_area numeric; v_total numeric;
begin
  if p_rate is null or p_discount is null then return null; end if;
  select s.value #>> '{}' into v_basis from public.settings s where s.key = 'finance.total_price_basis';
  if coalesce(v_basis, 'area_x_rate_minus_discount') = 'rate_minus_discount' then
    v_total := p_rate - p_discount;
  else
    select pl.area into v_area from public.plots pl where pl.id = p_plot_id;
    if v_area is null then return null; end if;
    v_total := v_area * p_rate - p_discount;
  end if;
  return greatest(round(v_total, 2), 0)::numeric(14,2);
end;
$$;
revoke all on function app.booking_total_price(uuid, numeric, numeric) from public;
grant execute on function app.booking_total_price(uuid, numeric, numeric) to authenticated, service_role;

-- security-definer helper so the view does not depend on the caller's EMI visibility (accounts.view is checked in the view itself)
create function app.booking_next_due(p_booking_id uuid, p_plan text)
returns table (next_due_date date, overdue_amount numeric)
language sql stable security definer set search_path = ''
as $$
  select case when p_plan = 'emi'
              then (select min(i.due_date) from public.emi_instalments i
                    where i.booking_id = p_booking_id
                      and coalesce((select sum(a.amount) from public.emi_allocations a where a.instalment_id = i.id and not app.payment_is_reversed(a.payment_id)), 0) < i.amount)
              else (select f.due_date from public.full_payment_dues f where f.booking_id = p_booking_id) end,
         case when p_plan = 'emi'
              then coalesce((select sum(i.amount - coalesce((select sum(a.amount) from public.emi_allocations a where a.instalment_id = i.id and not app.payment_is_reversed(a.payment_id)), 0))
                             from public.emi_instalments i
                             where i.booking_id = p_booking_id and i.due_date < app.today_ist()
                               and coalesce((select sum(a.amount) from public.emi_allocations a where a.instalment_id = i.id and not app.payment_is_reversed(a.payment_id)), 0) < i.amount), 0)
              else null end
$$;
revoke all on function app.booking_next_due(uuid, text) from public;
grant execute on function app.booking_next_due(uuid, text) to authenticated, service_role;

create view public.booking_outstanding with (security_invoker = true) as
  with base as (
    select b.id as booking_id, b.customer_id, c.name as customer_name, b.plot_id, pl.project_id, pr.name as project_name, pl.plot_no,
           b.payment_plan, b.status, b.booked_at,
           app.booking_total_price(b.plot_id, b.rate, b.discount) as total_price,
           coalesce(t.total_paid, 0)::numeric(14,2) as total_paid,
           coalesce((select sum(lp.amount) from public.late_penalties lp where lp.booking_id = b.id), 0)::numeric(14,2) as penalty_total
    from public.bookings b
    join public.plots pl on pl.id = b.plot_id
    left join public.projects pr on pr.id = pl.project_id
    left join public.customers c on c.id = b.customer_id
    left join public.booking_payment_totals t on t.booking_id = b.id
    where b.status = 'booked' and app.has_permission('accounts', 'view')
  )
  select base.booking_id, base.customer_id, base.customer_name, base.plot_id, base.project_id, base.project_name, base.plot_no, base.payment_plan, base.status,
         base.total_price, base.total_paid, base.penalty_total,
         case when base.total_price is null then null else (base.total_price - base.total_paid + base.penalty_total)::numeric(14,2) end as outstanding,
         d.next_due_date,
         case when base.total_price is null then false
              else (base.total_price - base.total_paid + base.penalty_total) > 0 and d.next_due_date is not null and d.next_due_date < app.today_ist() end as is_overdue,
         case when base.payment_plan = 'full'
                   then case when d.next_due_date is not null and d.next_due_date < app.today_ist() and base.total_price is not null
                             then greatest(base.total_price - base.total_paid + base.penalty_total, 0) else 0 end
              else coalesce(d.overdue_amount, 0) end::numeric(14,2) as overdue_amount
  from base cross join lateral app.booking_next_due(base.booking_id, base.payment_plan) d;
grant select on public.booking_outstanding to authenticated;

-- Ledger with a running balance (time order; the window sees the WHOLE history, so a date filter on the view never changes the balance)
create view public.customer_ledger_running with (security_invoker = true) as
  select l.*, sum(l.debit - l.credit) over (partition by l.customer_id order by l.posted_at, l.id)::numeric(14,2) as running_balance
  from public.customer_ledger l;
grant select on public.customer_ledger_running to authenticated;
