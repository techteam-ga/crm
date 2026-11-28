-- Phase 0 B3 / B6 + Phase 1 filters: read-only, security_invoker list views so the finance lists filter, sort and paginate IN SQL
-- (customer name, project) instead of loading every row and filtering in memory or resolving long id lists. Visibility is exactly the
-- caller's existing RLS on the underlying tables (security_invoker = true); a joined row the caller may not read simply shows a NULL name.
-- No table, no stored value, no new rule: every column is a join of existing facts. SELECT only.

-- Cancellation cases with customer / project context and the derived refund summary (B6: refund status in the list; Refunds page P19).
create view public.cancellation_case_list with (security_invoker = true) as
  select c.id, c.booking_id, c.customer_id, c.plot_id, c.booking_status_at_open, c.origin, c.state,
         c.paid_total, c.total_deductions, c.refund_amount, c.shortfall_amount, c.initiated_at, c.executed_at,
         cu.name as customer_name, p.plot_no, p.project_id, pr.name as project_name,
         s.approved_refund_amount, s.refunded_amount, s.remaining_amount, s.refund_status, s.refund_payment_count,
         (select max(rp.paid_on) from public.refund_payments rp where rp.case_id = c.id) as last_refund_on
  from public.cancellation_cases c
  left join public.customers cu on cu.id = c.customer_id
  left join public.plots p on p.id = c.plot_id
  left join public.projects pr on pr.id = p.project_id
  left join public.cancellation_refund_summary s on s.case_id = c.id;

-- Online (gateway) transactions with customer / project context.
create view public.pg_transaction_list with (security_invoker = true) as
  select t.id, t.booking_id, t.customer_id, t.instalment_id, t.amount, t.currency, t.mode, t.status, t.review_reason, t.failure_code,
         t.gateway_order_id, t.gateway_payment_id, t.verified_via, t.created_at, t.updated_at,
         cu.name as customer_name, p.plot_no, p.project_id, pr.name as project_name
  from public.pg_transactions t
  left join public.customers cu on cu.id = t.customer_id
  left join public.bookings b on b.id = t.booking_id
  left join public.plots p on p.id = b.plot_id
  left join public.projects pr on pr.id = p.project_id;

-- One row per booking WITH an EMI schedule: derived colour + amounts + context (the EMI list P16).
create view public.booking_emi_list with (security_invoker = true) as
  select h.booking_id, h.customer_id, h.instalment_count, h.missed_total, h.missed_run, h.colour,
         a.scheduled_total, a.paid_amount, a.unpaid_amount, a.overdue_amount, a.overdue_count, a.next_due_date, a.is_closed,
         cu.name as customer_name, p.plot_no, p.project_id, pr.name as project_name
  from public.booking_emi_health h
  left join public.booking_emi_amounts a on a.booking_id = h.booking_id
  left join public.bookings b on b.id = h.booking_id
  left join public.customers cu on cu.id = h.customer_id
  left join public.plots p on p.id = b.plot_id
  left join public.projects pr on pr.id = p.project_id;

revoke all on public.cancellation_case_list, public.pg_transaction_list, public.booking_emi_list from public, anon;
grant select on public.cancellation_case_list, public.pg_transaction_list, public.booking_emi_list to authenticated;
