-- SIGNATURE · Week 3 / Sub-milestone 3F-B — EMI AMOUNT ROLL-UP (read-only view). LOCAL; not pushed.
-- Refs: FR-ACC-001 ("EMI schedule ... overdue amounts"), Table 14 P16, Fig. 12, Table 20 (`emi_instalments`); docs/WEEK_3F_FINANCE_CLOSURE_PLAN.md.
-- WHAT THIS DOES NOT DO:
--   * It is NOT an "outstanding balance": the SRS does not define one (CD-2). Every figure below is derived ONLY from the explicit schedule and
--     the explicit allocations that already exist, and is named for exactly what it is. There is no price, no billed / pending amount, no
--     ledger balance, no penalty (CD-9), no interest.
--   * It adds NO second EMI status model: it re-uses `emi_instalment_state` (3C), whose `is_missed` already encodes the overdue rule
--     (due date has PASSED in India time and the instalment is not fully paid). It stores nothing and changes no row.
-- Visibility: security_invoker over views that read emi_instalments / emi_allocations, so a caller sees exactly the bookings whose instalments
-- they can already see under the existing EMI scope (all / own; every other scope fails closed). No visibility is broadened.

-- One row per booking that HAS a schedule. All amounts are exact NUMERIC(14,2).
--   instalment_count  number of scheduled instalments
--   scheduled_total   sum of the instalment amounts
--   paid_amount       sum of the explicit allocations to those instalments (a payment counts only if it was allocated to an instalment;
--                     booking-level payments that were never allocated are NOT netted against the schedule)
--   unpaid_amount     scheduled_total - paid_amount, i.e. the sum of the instalments' remaining amounts (not fully paid parts only)
--   overdue_amount    sum of the remaining amounts of instalments the 3C model calls "missed" (due_date < today IST and not fully paid;
--                     a part-paid overdue instalment contributes only its unpaid part; an instalment due TODAY is not overdue)
--   overdue_count     how many instalments are "missed"
--   next_due_date     the earliest due date, today (IST) or later, among instalments that are not fully paid; NULL if there is none
create view public.booking_emi_amounts with (security_invoker = true) as
  select s.booking_id,
         max(s.customer_id::text)::uuid                                                           as customer_id,
         count(*)::integer                                                                         as instalment_count,
         sum(s.amount)::numeric(14,2)                                                              as scheduled_total,
         sum(s.paid_amount)::numeric(14,2)                                                         as paid_amount,
         sum(s.remaining_amount)::numeric(14,2)                                                    as unpaid_amount,
         coalesce(sum(s.remaining_amount) filter (where s.is_missed), 0)::numeric(14,2)            as overdue_amount,
         (count(*) filter (where s.is_missed))::integer                                            as overdue_count,
         min(s.due_date) filter (where s.remaining_amount > 0 and s.due_date >= app.today_ist())   as next_due_date
  from public.emi_instalment_state s
  group by s.booking_id;

grant select on public.booking_emi_amounts to authenticated;
