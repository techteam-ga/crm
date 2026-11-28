-- SIGNATURE Real Estate CRM — Finance EXTRAS seed (layer 2, OPTIONAL).
-- Data that depends on objects added by the later finance phases. Every section is guarded by to_regclass(...) / to_regprocedure(...) and silently skips
-- when the object does not exist, so this file is safe to run on ANY migration level (it only adds data for what is present). Each section is also
-- idempotent (it looks for its own marker) and isolated (a failure in one section raises a NOTICE and never stops the others).
--
-- RUN AFTER: comprehensive_seed.sql, sales_team_seed.sql, finance_spread_seed.sql (it reuses their users, bookings and payments).
-- Sections: (A) report-friendly payment volume over 6 months, (B) dated expenses + expense EDIT + VOID, (C) payment REVERSALS, (D) late PENALTY charges,
-- (E) COMPLETED bookings ("Mark Registration Complete" on fully paid full-pay bookings), (F) notifications check (rows are produced by the event emitters
-- of the RPCs already called by the other seeds; nothing is inserted by hand).

create or replace function pg_temp.fin_key(p_label text) returns uuid language sql immutable as $$ select md5('finx-' || p_label)::uuid $$;

do $$
declare
  v_today date := app.today_ist();
  u_sa uuid; u_acc uuid; u_sadm uuid;
  pt_part uuid := '30000000-0000-4000-8000-000000000205';
  pm_upi  uuid := '30000000-0000-4000-8000-000000000104';
  pm_neft uuid := '30000000-0000-4000-8000-000000000103';
  eh      uuid[] := array['30000000-0000-4000-8000-000000000401', '30000000-0000-4000-8000-000000000402', '30000000-0000-4000-8000-000000000403',
                          '30000000-0000-4000-8000-000000000404', '30000000-0000-4000-8000-000000000405']::uuid[];
  projs   uuid[] := array['40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002',
                          '40000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000004']::uuid[];
  r record;
  n integer;
  k integer;
  v_cnt integer;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  select id into u_sa   from public.users where user_id = 'seed.super.admin';
  select id into u_acc  from public.users where user_id = 'seed.accounts';
  select id into u_sadm from public.users where user_id = 'seed.sales.admin';
  if u_sa is null or not exists (select 1 from public.bookings b join public.customers c on c.id = b.customer_id where c.name like 'ZZ-FIN %') then
    raise notice 'finance_spread_seed not loaded: finance_extras_seed skipped';
    return;
  end if;

  -- ====================================================================================================================================
  -- (A) REPORT-FRIENDLY VOLUME: small part payments dated across the last 6 months on booked, not-fully-paid ZZ-FIN full-plan bookings (Accounts)
  -- ====================================================================================================================================
  begin
    if not exists (select 1 from public.payments where txn_ref like 'RPT-FIN-%') then
      perform set_config('request.jwt.claim.sub', u_acc::text, true);
      n := 0;
      for r in
        select b.id as bk, b.customer_id as cust, pl.area * b.rate - b.discount as price
        from public.bookings b join public.plots pl on pl.id = b.plot_id join public.customers c on c.id = b.customer_id
        where b.status = 'booked' and b.payment_plan = 'full' and c.name like 'ZZ-FIN %' and pl.area is not null
          and coalesce((select sum(p.amount) from public.payments p where p.booking_id = b.id), 0) < (pl.area * b.rate - b.discount) * 0.6
        order by b.id limit 24
      loop
        for k in 1..3 loop
          n := n + 1;
          perform public.rpc_record_payment(r.bk, r.cust, round(r.price * 0.04, 0), pt_part, case when k % 2 = 0 then pm_upi else pm_neft end,
                                            'RPT-FIN-' || n, v_today - (k * 45 + (n % 20)), pg_temp.fin_key('rpt-' || n), null);
        end loop;
      end loop;
    end if;
  exception when others then
    raise notice 'finance_extras (A) volume skipped: %', sqlerrm;
  end;

  -- ====================================================================================================================================
  -- (B) EXPENSES: dated expenses (6-argument add), EDIT (Accounts) and VOID (Super Admin) — needs the expense lifecycle migration
  -- ====================================================================================================================================
  begin
    if to_regprocedure('public.rpc_add_project_expense(uuid,uuid,numeric,uuid,date,text)') is not null
       and to_regprocedure('public.rpc_edit_project_expense(uuid,uuid,numeric,date,text)') is not null
       and to_regprocedure('public.rpc_void_project_expense(uuid,text)') is not null
       and not exists (select 1 from public.project_expenses where description like 'ZZ-FIN extras%') then
      perform set_config('request.jwt.claim.sub', u_acc::text, true);
      for k in 1..16 loop
        perform public.rpc_add_project_expense(projs[((k - 1) % 4) + 1], eh[((k - 1) % 5) + 1], 40000 + k * 17500.25, pg_temp.fin_key('xexp-' || k),
                                               v_today - (k * 11), 'ZZ-FIN extras dated expense ' || k);
      end loop;
      -- EDIT three expenses (amount / date / description change; the edit trail is audited)
      for r in select id, expense_head_id, amount from public.project_expenses where description like 'ZZ-FIN extras%' order by description limit 3 loop
        perform public.rpc_edit_project_expense(r.id, r.expense_head_id, r.amount + 5000, v_today - 3, 'ZZ-FIN extras edited (amount corrected)');
      end loop;
      -- VOID two expenses (soft; reason recorded; excluded from totals)
      perform set_config('request.jwt.claim.sub', u_sa::text, true);
      for r in select id from public.project_expenses where description like 'ZZ-FIN extras dated%' order by description desc limit 2 loop
        perform public.rpc_void_project_expense(r.id, 'Duplicate entry (seed example)');
      end loop;
    end if;
  exception when others then
    raise notice 'finance_extras (B) expenses skipped: %', sqlerrm;
  end;

  -- ====================================================================================================================================
  -- (C) PAYMENT REVERSALS (compensating ledger entry; Accounts holds payment.reverse by default) — needs the payment reversal migration
  -- ====================================================================================================================================
  begin
    if to_regprocedure('public.rpc_reverse_payment(uuid,text)') is not null and to_regclass('public.payment_reversals') is not null
       and not exists (select 1 from public.payment_reversals where reason like '%(seed example)') then
      perform set_config('request.jwt.claim.sub', u_acc::text, true);
      -- part payments (UPI) of live, not fully paid bookings and one EMI instalment payment: the instalment becomes unpaid again
      for r in
        select p.id from public.payments p join public.bookings b on b.id = p.booking_id
        where b.status = 'booked' and p.source <> 'gateway' and p.txn_ref like 'UPI-FIN-%' order by p.txn_ref limit 3
      loop
        perform public.rpc_reverse_payment(r.id, 'Cheque bounced / wrong amount entered (seed example)');
      end loop;
      for r in
        select p.id from public.payments p join public.bookings b on b.id = p.booking_id
        where b.status = 'booked' and p.source <> 'gateway' and p.txn_ref like 'EMI-FIN-%' order by p.txn_ref limit 2
      loop
        perform public.rpc_reverse_payment(r.id, 'Instalment paid to the wrong booking (seed example)');
      end loop;
    end if;
  exception when others then
    raise notice 'finance_extras (C) reversals skipped: %', sqlerrm;
  end;

  -- ====================================================================================================================================
  -- (D) LATE PENALTY charges (placeholder rule: flat per late instalment). The setting is switched on only for the daily-check step and back OFF
  --     afterwards, so the documented default (penalty off) is unchanged; the charges already recorded stay as data.
  -- ====================================================================================================================================
  begin
    if to_regprocedure('public.rpc_update_penalty_settings(boolean,text,numeric,integer)') is not null
       and to_regprocedure('app.apply_late_penalties(date)') is not null and to_regclass('public.late_penalties') is not null then
      select count(*) into v_cnt from public.late_penalties;
      if v_cnt = 0 then
        perform set_config('request.jwt.claim.sub', u_sa::text, true);
        perform public.rpc_update_penalty_settings(true, 'flat', 500, 0);
        perform set_config('request.jwt.claim.sub', '', true);
        perform app.apply_late_penalties(v_today);
        perform set_config('request.jwt.claim.sub', u_sa::text, true);
        perform public.rpc_update_penalty_settings(false, 'flat', 500, 0);
      end if;
    end if;
  exception when others then
    raise notice 'finance_extras (D) penalties skipped: %', sqlerrm;
  end;

  -- ====================================================================================================================================
  -- (E) COMPLETED bookings: fully paid full-plan bookings (outstanding = 0) are marked Registration Complete by the Sales Admin
  -- ====================================================================================================================================
  begin
    if to_regprocedure('public.rpc_complete_booking(uuid)') is not null and to_regclass('public.booking_outstanding') is not null
       and not exists (select 1 from public.bookings where status = 'completed') then
      perform set_config('request.jwt.claim.sub', u_sa::text, true);
      for r in
        select o.booking_id from public.booking_outstanding o join public.customers c on c.id = o.customer_id
        where o.outstanding = 0 and o.payment_plan = 'full' and c.name like 'ZZ-FIN %'
          and not exists (select 1 from public.cancellation_cases cc where cc.booking_id = o.booking_id and cc.state in ('awaiting_approval', 'on_hold', 'approved'))
        order by o.booking_id limit 5
      loop
        perform public.rpc_complete_booking(r.booking_id);
      end loop;
    end if;
  exception when others then
    raise notice 'finance_extras (E) completion skipped: %', sqlerrm;
  end;

  -- ====================================================================================================================================
  -- (F) NOTIFICATIONS: produced by the event emitters of the RPCs the seeds already called (payment received, EMI missed, Red approval, ...).
  --     Nothing is inserted by hand; this only reports what the emitters produced (and skips silently when the table does not exist yet).
  -- ====================================================================================================================================
  begin
    if to_regclass('public.notifications') is not null then
      execute 'select count(*) from public.notifications' into v_cnt;
      raise notice 'finance_extras (F): % notification rows present (created by the event emitters)', v_cnt;
    end if;
  exception when others then
    raise notice 'finance_extras (F) notifications check skipped: %', sqlerrm;
  end;

  perform set_config('request.jwt.claim.sub', '', true);
end $$;

drop function if exists pg_temp.fin_key(text);
