-- SIGNATURE Real Estate CRM — Finance spread seed (layer 1b): finance data for EVERY role and EVERY hierarchy level, across ALL 4 projects.
-- Idempotent; calls the real RPCs only (reserve / confirm / record payment / EMI schedule / gateway / cancellation / refund / expense / investment / payout).
--
-- RUN ORDER (see docs/SEED_DATA_GUIDE.md):  migrations -> supabase/seed.sql -> comprehensive_seed.sql -> sales_team_seed.sql -> THIS FILE -> finance_extras_seed.sql
-- It re-uses the hierarchy built by sales_team_seed.sql (CBP Aarav, BM Rohan, TM Root, SPA Sunita, PA Tarun, AGM Bela, ...) and adds a second chain
-- (ZZ-FIN EBP > ZBM > RBM > AGM > TM > SPA > PA) so there is one advisor LOGIN at each of the 9 ranks:
--   seed.advisor.lead CBP | seed.advisor.ebp EBP | seed.advisor.zbm ZBM | seed.advisor.rbm RBM | seed.advisor.mid BM | seed.advisor.agm AGM
--   seed.advisor.tm TM | seed.advisor.spa SPA | seed.advisor.pa PA, plus seed.customer.b (a second portal customer, to prove customer A vs B isolation).
-- Everything here is added by RPCs, so every ledger / receipt / commission / audit rule applies. Names carry the ZZ-FIN prefix; no real person data.
-- Money convention: bookings.rate is a PER-SQ-FT rate, so the derived total price = plot area x rate - discount (finance.total_price_basis default).
-- Marker: if the associate "ZZ-FIN Elena EBP" exists the file exits without changes. Skips (notice) if sales_team_seed.sql was not applied.

-- helper: deterministic UUID for an idempotency key (session-local; dropped at the end of this file)
create or replace function pg_temp.fin_key(p_label text) returns uuid language sql immutable as $$ select md5('fin-' || p_label)::uuid $$;

-- helper: record a payment as the CURRENT actor (Accounts) with a deterministic request key; returns the payment id
create or replace function pg_temp.fin_pay(p_bk uuid, p_cust uuid, p_amt numeric, p_pt uuid, p_pm uuid, p_ref text, p_date date, p_ins uuid default null)
returns uuid language plpgsql as $f$
declare v_res jsonb;
begin
  perform set_config('app.fin_seq', (coalesce(nullif(current_setting('app.fin_seq', true), ''), '0')::integer + 1)::text, true);
  v_res := public.rpc_record_payment(p_bk, p_cust, p_amt, p_pt, p_pm, p_ref, p_date, pg_temp.fin_key('pay-' || current_setting('app.fin_seq')), p_ins);
  return (v_res ->> 'id')::uuid;
end
$f$;

do $$
declare
  v_today date := app.today_ist();
  u_sa uuid; u_mgmt uuid; u_acc uuid; u_sadm uuid;
  u_lead uuid; u_mid uuid;
  u_pa  uuid := '20000000-0000-4000-8000-000000000022';
  u_spa uuid := '20000000-0000-4000-8000-000000000023';
  u_tm  uuid := '20000000-0000-4000-8000-000000000024';
  u_agm uuid := '20000000-0000-4000-8000-000000000025';
  u_rbm uuid := '20000000-0000-4000-8000-000000000026';
  u_zbm uuid := '20000000-0000-4000-8000-000000000027';
  u_ebp uuid := '20000000-0000-4000-8000-000000000028';
  u_custb uuid := '20000000-0000-4000-8000-000000000029';
  r_adv uuid; r_cust uuid;
  rk jsonb;
  src uuid;
  c_linked uuid := '50000000-0000-4000-8000-000000000001';
  -- masters created by comprehensive_seed.sql
  pt_token uuid := '30000000-0000-4000-8000-000000000201';
  pt_down  uuid := '30000000-0000-4000-8000-000000000202';
  pt_emi   uuid := '30000000-0000-4000-8000-000000000203';
  pt_full  uuid := '30000000-0000-4000-8000-000000000204';
  pt_part  uuid := '30000000-0000-4000-8000-000000000205';
  pm_cash  uuid := '30000000-0000-4000-8000-000000000101';
  pm_cheque uuid := '30000000-0000-4000-8000-000000000102';
  pm_neft  uuid := '30000000-0000-4000-8000-000000000103';
  pm_upi   uuid := '30000000-0000-4000-8000-000000000104';
  pm_card  uuid := '30000000-0000-4000-8000-000000000105';
  eh       uuid[] := array['30000000-0000-4000-8000-000000000401', '30000000-0000-4000-8000-000000000402', '30000000-0000-4000-8000-000000000403',
                           '30000000-0000-4000-8000-000000000404', '30000000-0000-4000-8000-000000000405']::uuid[];
  projs    uuid[] := array['40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002',
                           '40000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000004']::uuid[];
  -- associates (existing hierarchy from sales_team_seed.sql)
  a_cbp uuid; a_bm uuid; a_tm uuid; a_spa uuid; a_pa uuid; a_agm uuid;
  -- associates added here
  a_ebp uuid; a_zbm uuid; a_rbm uuid; a_agm2 uuid; a_tm2 uuid; a_spa2 uuid; a_pa2 uuid;
  -- actors by rank: 1 CBP, 2 EBP, 3 ZBM, 4 RBM, 5 BM, 6 AGM, 7 TM, 8 SPA, 9 PA
  act_u  uuid[]; act_a uuid[];
  act_nm text[] := array['CBP', 'EBP', 'ZBM', 'RBM', 'BM', 'AGM', 'TM', 'SPA', 'PA'];
  cust_a uuid[] := '{}'; cust_b uuid[] := '{}';
  c_b uuid; c_walk uuid;
  i integer; j integer; k integer; v_s integer; n integer;
  v_plot uuid; v_bk uuid; v_cust uuid; v_plan text; v_kind text;
  v_area numeric; v_rate numeric; v_disc numeric; v_price numeric;
  v_d integer; v_down numeric; v_rem numeric; v_each numeric; v_last numeric; v_prof integer;
  v_sched jsonb; v_offs integer[] := array[-100, -70, -40, -10, 20, 50];
  v_ins uuid; v_amt numeric; v_res jsonb; v_case uuid; v_refund numeric; v_part numeric; v_paid numeric;
  v_code text;
  r record;
  v_lim integer;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  if exists (select 1 from public.associates where full_name = 'ZZ-FIN Elena EBP') then
    return;
  end if;
  if not exists (select 1 from public.associates where full_name = 'ZZ-SALES Root TM') then
    raise notice 'sales_team_seed not loaded: finance_spread_seed skipped';
    return;
  end if;
  select id into u_sa   from public.users where user_id = 'seed.super.admin';
  select id into u_mgmt from public.users where user_id = 'seed.mgmt';
  select id into u_acc  from public.users where user_id = 'seed.accounts';
  select id into u_sadm from public.users where user_id = 'seed.sales.admin';
  select id into u_lead from public.users where user_id = 'seed.advisor.lead';
  select id into u_mid  from public.users where user_id = 'seed.advisor.mid';
  select id into r_adv  from public.roles where name = 'Property Advisor';
  select id into r_cust from public.roles where name = 'Customer';
  select id into src from public.master_items where master_type = 'customer_source' and is_active order by sort_order limit 1;

  perform app.load_rank_sheet();                     -- idempotent; the client commission sheet as data
  select jsonb_object_agg(code::text, id) into rk from public.ranks;

  -- ======================================================================================================================================
  -- 1. EXTRA LOGINS (one advisor login per rank + a second portal customer) and the second associate chain
  -- ======================================================================================================================================
  insert into auth.users (id, email)
  select v.id, v.email from (values
    (u_tm,  'seed.advisor.tm@users.signature.invalid'),  (u_agm, 'seed.advisor.agm@users.signature.invalid'),
    (u_rbm, 'seed.advisor.rbm@users.signature.invalid'), (u_zbm, 'seed.advisor.zbm@users.signature.invalid'),
    (u_ebp, 'seed.advisor.ebp@users.signature.invalid'), (u_custb, 'seed.customer.b@users.signature.invalid')) as v(id, email)
  where not exists (select 1 from auth.users a where a.id = v.id);
  insert into public.users (id, user_id, full_name, role_id, status, must_change_password, password_changed_at) values
    (u_tm,  'seed.advisor.tm',  'ZZ-FIN Tara TM (Advisor)',   r_adv,  'active', false, now() - interval '5 days'),
    (u_agm, 'seed.advisor.agm', 'ZZ-FIN Abhay AGM (Advisor)', r_adv,  'active', false, now() - interval '5 days'),
    (u_rbm, 'seed.advisor.rbm', 'ZZ-FIN Rhea RBM (Advisor)',  r_adv,  'active', false, now() - interval '5 days'),
    (u_zbm, 'seed.advisor.zbm', 'ZZ-FIN Zubin ZBM (Advisor)', r_adv,  'active', false, now() - interval '5 days'),
    (u_ebp, 'seed.advisor.ebp', 'ZZ-FIN Elena EBP (Advisor)', r_adv,  'active', false, now() - interval '5 days'),
    (u_custb, 'seed.customer.b', 'ZZ-FIN Customer B (Portal)', r_cust, 'active', false, now() - interval '5 days')
  on conflict (id) do nothing;

  perform set_config('request.jwt.claim.sub', u_sa::text, true);
  select id into a_cbp from public.associates where full_name = 'Aarav Sharma' and approval_status = 'approved' limit 1;
  select id into a_bm  from public.associates where full_name = 'Rohan Verma' and approval_status = 'approved' limit 1;
  select id into a_tm  from public.associates where full_name = 'ZZ-SALES Root TM';
  select id into a_spa from public.associates where full_name = 'ZZ-SALES Sunita SPA';
  select id into a_pa  from public.associates where full_name = 'ZZ-SALES Tarun PA';
  select id into a_agm from public.associates where full_name = 'ZZ-SALES Bela AGM';

  -- chain 2: EBP > ZBM > RBM > AGM > TM > SPA > PA (every associate approved + active; sponsors satisfy the Sponsor-Code minimum rank)
  a_ebp  := (public.rpc_create_associate('ZZ-FIN Elena EBP',  (rk ->> 'EBP')::uuid, v_today - 600, null, pg_temp.fin_key('assoc-ebp'),  null,   '9400000001', null) ->> 'id')::uuid;
  a_zbm  := (public.rpc_create_associate('ZZ-FIN Zubin ZBM',  (rk ->> 'ZBM')::uuid, v_today - 540, null, pg_temp.fin_key('assoc-zbm'),  a_ebp,  '9400000002', null) ->> 'id')::uuid;
  a_rbm  := (public.rpc_create_associate('ZZ-FIN Rhea RBM',   (rk ->> 'RBM')::uuid, v_today - 480, null, pg_temp.fin_key('assoc-rbm'),  a_zbm,  '9400000003', null) ->> 'id')::uuid;
  a_agm2 := (public.rpc_create_associate('ZZ-FIN Anil AGM',   (rk ->> 'AGM')::uuid, v_today - 420, null, pg_temp.fin_key('assoc-agm2'), a_rbm,  '9400000004', null) ->> 'id')::uuid;
  a_tm2  := (public.rpc_create_associate('ZZ-FIN Tina TM',    (rk ->> 'TM')::uuid,  v_today - 360, null, pg_temp.fin_key('assoc-tm2'),  a_agm2, '9400000005', null) ->> 'id')::uuid;
  a_spa2 := (public.rpc_create_associate('ZZ-FIN Sam SPA',    (rk ->> 'SPA')::uuid, v_today - 300, null, pg_temp.fin_key('assoc-spa2'), a_tm2,  '9400000006', null) ->> 'id')::uuid;
  a_pa2  := (public.rpc_create_associate('ZZ-FIN Pavan PA',   (rk ->> 'PA')::uuid,  v_today - 240, null, pg_temp.fin_key('assoc-pa2'),  a_spa2, '9400000007', null) ->> 'id')::uuid;
  -- the four seed logins that were not linked yet: TM (Root TM), AGM (Bela), RBM, ZBM, EBP
  perform public.rpc_set_associate_login(a_tm,  u_tm);
  perform public.rpc_set_associate_login(a_agm, u_agm);
  perform public.rpc_set_associate_login(a_rbm, u_rbm);
  perform public.rpc_set_associate_login(a_zbm, u_zbm);
  perform public.rpc_set_associate_login(a_ebp, u_ebp);

  act_u := array[u_lead, u_ebp, u_zbm, u_rbm, u_mid, u_agm, u_tm, u_spa, u_pa];
  act_a := array[a_cbp, a_ebp, a_zbm, a_rbm, a_bm, a_agm, a_tm, a_spa, a_pa];

  -- ======================================================================================================================================
  -- 2. ATTRIBUTE THE EXISTING COMPREHENSIVE-SEED SALES TO ASSOCIATES (so the older customers / bookings show up in advisor scopes + commission)
  -- ======================================================================================================================================
  update public.customers set associate_id = a_cbp where id = '50000000-0000-4000-8000-000000000002';  -- Rajeshwari -> CBP Aarav
  update public.customers set associate_id = a_bm  where id = '50000000-0000-4000-8000-000000000003';  -- Anita -> BM Rohan
  update public.customers set associate_id = a_spa where id = '50000000-0000-4000-8000-000000000004';  -- Suresh -> SPA Sunita
  update public.customers set associate_id = a_tm  where id = '50000000-0000-4000-8000-000000000009';  -- Karthik (NRI) -> TM
  update public.customers set associate_id = a_pa  where id = c_linked;                                 -- the portal customer A -> PA Tarun
  for r in select * from (values
      ('60000000-0000-4000-8000-000000000004'::uuid, a_spa),  -- re-booked plot
      ('60000000-0000-4000-8000-000000000005'::uuid, a_cbp),  -- full booking made by the CBP login
      ('60000000-0000-4000-8000-000000000006'::uuid, a_bm),   -- full booking made by the BM login
      ('60000000-0000-4000-8000-000000000007'::uuid, a_pa),   -- portal customer A full booking
      ('60000000-0000-4000-8000-000000000008'::uuid, a_tm),   -- EMI green
      ('60000000-0000-4000-8000-000000000009'::uuid, a_agm),  -- EMI orange
      ('60000000-0000-4000-8000-000000000010'::uuid, a_spa),  -- EMI yellow
      ('60000000-0000-4000-8000-000000000015'::uuid, a_tm),   -- EMI CD-8
      ('60000000-0000-4000-8000-000000000017'::uuid, a_pa),   -- portal customer A EMI
      ('60000000-0000-4000-8000-000000000018'::uuid, a_bm)    -- investor-with-bookings EMI
    ) as t(b, a) loop
    if exists (select 1 from public.bookings where id = r.b and status = 'booked') then
      perform public.rpc_set_booking_associate(r.b, r.a);
    end if;
  end loop;

  -- ======================================================================================================================================
  -- 3. CUSTOMERS: two own customers per advisor (stamped with the advisor's associate), customer B (portal login), a walk-in (company sale) buyer
  -- ======================================================================================================================================
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub', act_u[i]::text, true);
    insert into public.customers (name, source_id) values ('ZZ-FIN ' || act_nm[i] || ' Client A', src) returning id into v_cust;
    cust_a := cust_a || v_cust;
    insert into public.customers (name, source_id) values ('ZZ-FIN ' || act_nm[i] || ' Client B', src) returning id into v_cust;
    cust_b := cust_b || v_cust;
  end loop;
  perform set_config('request.jwt.claim.sub', u_sa::text, true);          -- only a Super Admin can link a customer login
  insert into public.customers (name, source_id, user_id) values ('ZZ-FIN Customer B (Portal)', src, u_custb) returning id into c_b;
  insert into public.customers (name, source_id) values ('ZZ-FIN Walk-in Buyer (company sale)', src) returning id into c_walk;

  -- ======================================================================================================================================
  -- 4. BOOKING GRID: 9 advisors x 4 projects = 36 bookings made BY the advisor logins (own-scope data at every level of the hierarchy)
  -- ======================================================================================================================================
  create temp table fin_bk (gi integer, gj integer, bk_id uuid, cust_id uuid, plot_id uuid, plan text, price numeric, kind text, adv_user uuid, assoc_id uuid) on commit drop;
  for i in 1..9 loop
    for j in 1..4 loop
      v_kind := case
        when i = 2 and j = 3 then 'cancel_await'     when i = 5 and j = 3 then 'cancel_comp_partial' when i = 8 and j = 3 then 'cancel_comp_paid'
        when i = 4 and j = 2 then 'cancel_comp_paid' when i = 7 and j = 1 then 'cancel_hold'         when i = 3 and j = 4 then 'cancel_withdrawn'
        when i = 6 and j = 4 then 'cancel_appr'
        when i = 1 and j = 1 then 'gw_created'       when i = 2 and j = 2 then 'gw_pending'          when i = 3 and j = 1 then 'gw_failed'
        when i = 4 and j = 4 then 'gw_success'       when i = 5 and j = 1 then 'gw_review'           when i = 1 and j = 2 then 'gw_emi'
        else 'default' end;
      v_plan := case when v_kind = 'gw_emi' then 'emi'
                     when v_kind <> 'default' then 'full'
                     when (i + j) % 2 = 1 then 'emi' else 'full' end;
      v_area := case when j in (1, 3) then 1200 else 1500 end;
      v_rate := 4200 + j * 300 + i * 50;
      v_disc := 50000;
      v_price := v_area * v_rate - v_disc;
      perform set_config('request.jwt.claim.sub', u_sa::text, true);
      insert into public.plots (project_id, plot_no, size, area, rate, facing, status)
      values (projs[j], 'FIN-' || j || '-' || i, case when v_area = 1200 then '30x40 ft' else '30x50 ft' end, v_area, v_rate, case when i % 2 = 0 then 'East' else 'North' end, 'available')
      returning id into v_plot;
      v_cust := case when j in (1, 2) then cust_a[i] else cust_b[i] end;
      perform set_config('request.jwt.claim.sub', act_u[i]::text, true);
      v_bk := public.rpc_reserve_plot(v_plot, v_cust);
      perform public.rpc_confirm_booking(v_bk, v_rate, v_disc, v_plan);
      insert into fin_bk values (i, j, v_bk, v_cust, v_plot, v_plan, v_price, v_kind, act_u[i], act_a[i]);
    end loop;
  end loop;

  -- ======================================================================================================================================
  -- 5. PAYMENTS, RECEIPTS (carry the associate), EMI SCHEDULES — all recorded by the ACCOUNTS login (the Accounts-owned dataset)
  -- ======================================================================================================================================
  perform set_config('request.jwt.claim.sub', u_acc::text, true);
  for r in select * from fin_bk order by gi, gj loop
    v_d := 10 + ((r.gi * 13 + r.gj * 17) % 100);
    v_down := round(r.price * 0.2, 0);
    perform pg_temp.fin_pay(r.bk_id, r.cust_id, 100000, pt_token, pm_cash, null, v_today - v_d - 5);
    perform pg_temp.fin_pay(r.bk_id, r.cust_id, v_down, pt_down, pm_neft, 'NEFT-FIN-' || r.gi || '-' || r.gj, v_today - v_d);
    if r.plan = 'full' then
      if r.gi % 3 = 0 then            -- fully settled (outstanding 0): eligible for "Mark Registration Complete"
        perform pg_temp.fin_pay(r.bk_id, r.cust_id, r.price - 100000 - v_down, pt_full, pm_cheque, 'CHQ-FIN-' || r.gi || '-' || r.gj, v_today - 2);
      elsif r.gi % 3 = 1 then         -- part paid
        perform pg_temp.fin_pay(r.bk_id, r.cust_id, round(r.price * 0.4, 0), pt_part, pm_upi, 'UPI-FIN-' || r.gi || '-' || r.gj, v_today - 4);
      end if;                          -- i % 3 = 2: token + down only (outstanding)
    else
      v_rem := r.price - 100000 - v_down;
      v_each := round(v_rem / 6, 0);
      v_last := v_rem - v_each * 5;
      v_sched := '[]'::jsonb;
      for v_s in 1..6 loop
        v_sched := v_sched || jsonb_build_object('seq', v_s, 'dueDate', (v_today + v_offs[v_s])::text, 'amount', (case when v_s = 6 then v_last else v_each end)::text);
      end loop;
      perform public.rpc_create_emi_schedule(r.bk_id, r.cust_id, v_sched);
      v_prof := (r.gi + r.gj) % 4;     -- 0 green (all past paid) | 1 orange (1 missed) | 2 yellow (2 missed) | 3 red (3 consecutive missed)
      v_lim := case v_prof when 0 then 4 when 1 then 3 when 2 then 2 else 1 end;
      for v_s in 1..4 loop
        if v_s <= v_lim then
          select id into v_ins from public.emi_instalments where booking_id = r.bk_id and seq = v_s;
          perform pg_temp.fin_pay(r.bk_id, r.cust_id, v_each, pt_emi, case when v_s % 2 = 0 then pm_upi else pm_neft end,
                                  'EMI-FIN-' || r.gi || r.gj || '-' || v_s, v_today + v_offs[v_s], v_ins);
        end if;
      end loop;
      if v_prof = 1 and r.gi % 2 = 0 then   -- partially paid overdue instalment
        select id into v_ins from public.emi_instalments where booking_id = r.bk_id and seq = 4;
        perform pg_temp.fin_pay(r.bk_id, r.cust_id, round(v_each / 2, 0), pt_emi, pm_cash, null, v_today - 3, v_ins);
      end if;
    end if;
  end loop;

  -- ======================================================================================================================================
  -- 6. STAFF-MADE SALES (Sales Admin books for associates; portal customer A has several bookings; customer B across all projects; company sales)
  -- ======================================================================================================================================
  for j in 1..4 loop
    for k in 1..3 loop
      perform set_config('request.jwt.claim.sub', u_sa::text, true);
      v_area := 1500;
      v_rate := 4800 + j * 100 + k * 40;
      v_disc := 25000;
      v_cust := case k when 1 then c_linked when 2 then c_b else c_walk end;
      insert into public.plots (project_id, plot_no, size, area, rate, status)
      values (projs[j], 'FINS-' || j || '-' || k, '30x50 ft', v_area, v_rate, 'available') returning id into v_plot;
      perform set_config('request.jwt.claim.sub', u_sadm::text, true);
      -- k = 1: portal customer A, sold by the associate of rank j + 4 (RBM/BM/AGM/TM); k = 2: customer B, sold by rank j; k = 3: company sale (no associate)
      v_bk := public.rpc_reserve_plot(v_plot, v_cust, case k when 1 then act_a[j + 4] when 2 then act_a[j] else null end);
      v_plan := case when k = 2 and j in (2, 4) then 'emi' else 'full' end;
      perform public.rpc_confirm_booking(v_bk, v_rate, v_disc, v_plan);
      v_price := v_area * v_rate - v_disc;
      perform set_config('request.jwt.claim.sub', u_acc::text, true);
      v_d := 20 + j * 9 + k * 5;
      perform pg_temp.fin_pay(v_bk, v_cust, 150000, pt_token, pm_upi, 'UPI-FINS-' || j || k, v_today - v_d - 3);
      v_down := round(v_price * 0.25, 0);
      perform pg_temp.fin_pay(v_bk, v_cust, v_down, pt_down, pm_neft, 'NEFT-FINS-' || j || k, v_today - v_d);
      if v_plan = 'full' then
        if j in (1, 3) then            -- settled in full
          perform pg_temp.fin_pay(v_bk, v_cust, v_price - 150000 - v_down, pt_full, pm_cheque, 'CHQ-FINS-' || j || k, v_today - 1);
        end if;
      else
        v_rem := v_price - 150000 - v_down;
        v_each := round(v_rem / 4, 0);
        v_sched := jsonb_build_array(
          jsonb_build_object('seq', 1, 'dueDate', (v_today - 60)::text, 'amount', v_each::text),
          jsonb_build_object('seq', 2, 'dueDate', (v_today - 30)::text, 'amount', v_each::text),
          jsonb_build_object('seq', 3, 'dueDate', v_today::text,        'amount', v_each::text),
          jsonb_build_object('seq', 4, 'dueDate', (v_today + 30)::text, 'amount', (v_rem - v_each * 3)::text));
        perform public.rpc_create_emi_schedule(v_bk, v_cust, v_sched);
        select id into v_ins from public.emi_instalments where booking_id = v_bk and seq = 1;
        perform pg_temp.fin_pay(v_bk, v_cust, v_each, pt_emi, pm_neft, 'EMI-FINS-' || j || '-1', v_today - 60, v_ins);
        select id into v_ins from public.emi_instalments where booking_id = v_bk and seq = 2;
        perform pg_temp.fin_pay(v_bk, v_cust, round(v_each / 2, 0), pt_emi, pm_cash, null, v_today - 20, v_ins);   -- part paid, overdue
      end if;
    end loop;
  end loop;

  -- ======================================================================================================================================
  -- 7. PROJECT EXPENSES in all 4 projects (Accounts)
  -- ======================================================================================================================================
  perform set_config('request.jwt.claim.sub', u_acc::text, true);
  for j in 1..4 loop
    for k in 1..3 loop
      perform public.rpc_add_project_expense(projs[j], eh[((j + k) % 5) + 1], 95000 * k + j * 12500.50, pg_temp.fin_key('expense-' || j || '-' || k));
    end loop;
  end loop;

  -- ======================================================================================================================================
  -- 8. ONLINE PAYMENTS (test-mode FAKE gateway) in every status, spread over the 4 projects
  -- ======================================================================================================================================
  for r in select * from fin_bk where kind like 'gw\_%' order by gj, gi loop
    perform set_config('request.jwt.claim.sub', u_acc::text, true);
    if r.kind = 'gw_emi' then
      select id, amount into v_ins, v_amt from public.emi_instalments where booking_id = r.bk_id and seq = 5;
    else
      v_ins := null; v_amt := 25000 + r.gi * 1000;
    end if;
    v_res := public.rpc_create_gateway_order(r.bk_id, r.cust_id, v_amt, case when v_ins is null then pt_part else pt_emi end, pm_card,
                                             pg_temp.fin_key('pg-' || r.gi || '-' || r.gj), v_ins);
    perform public.rpc_attach_gateway_order((v_res ->> 'id')::uuid, 'order_fin_' || r.gi || '_' || r.gj);
    if r.kind = 'gw_pending' then
      perform public.rpc_gateway_note_checkout('order_fin_' || r.gi || '_' || r.gj);
    elsif r.kind = 'gw_failed' then
      perform public.rpc_apply_gateway_event('evt_fin_' || r.gi || '_' || r.gj, 'payment.failed', 'order_fin_' || r.gi || '_' || r.gj, null, 'failed',
                                             (v_amt * 100)::bigint, 'INR', md5('fin-h-' || r.gi) || md5('fin-h2-' || r.gi), 'webhook', null, 'PAYMENT_DECLINED');
    elsif r.kind = 'gw_success' then
      perform public.rpc_apply_gateway_event('evt_fin_' || r.gi || '_' || r.gj, 'payment.captured', 'order_fin_' || r.gi || '_' || r.gj, 'pay_fin_' || r.gi || '_' || r.gj,
                                             'captured', (v_amt * 100)::bigint, 'INR', md5('fin-h-' || r.gi) || md5('fin-h2-' || r.gi), 'webhook', now() - interval '1 day', null);
    elsif r.kind = 'gw_emi' then
      perform public.rpc_apply_gateway_event(null, null, 'order_fin_' || r.gi || '_' || r.gj, 'pay_fin_' || r.gi || '_' || r.gj,
                                             'captured', (v_amt * 100)::bigint, 'INR', null, 'server_fetch', now() - interval '2 hours', null);
    elsif r.kind = 'gw_review' then           -- amount mismatch -> needs_review, nothing is posted
      perform public.rpc_apply_gateway_event('evt_fin_' || r.gi || '_' || r.gj, 'payment.captured', 'order_fin_' || r.gi || '_' || r.gj, 'pay_fin_' || r.gi || '_' || r.gj,
                                             'captured', ((v_amt - 1000) * 100)::bigint, 'INR', md5('fin-h-' || r.gi) || md5('fin-h2-' || r.gi), 'webhook', now(), null);
    end if;
  end loop;

  -- ======================================================================================================================================
  -- 9. CANCELLATIONS & REFUNDS across the 4 projects (Super Admin opens / approves / releases; Accounts + Super Admin record refund parts)
  -- ======================================================================================================================================
  for r in select * from fin_bk where kind like 'cancel\_%' order by gj, gi loop
    perform set_config('request.jwt.claim.sub', u_sa::text, true);
    if r.kind = 'cancel_hold' then
      select paid_total into v_paid from app.booking_paid_basis(r.bk_id);
      v_res := public.rpc_open_cancellation_case(r.bk_id, 'Deductions exceed the amount paid (seed example)', v_paid + 1000, 'Brokerage recovery', false, null, null, null,
                                                 '[]'::jsonb, '[]'::jsonb, null, pg_temp.fin_key('cancel-' || r.gi || '-' || r.gj));
    else
      v_res := public.rpc_open_cancellation_case(r.bk_id, 'Customer requested cancellation (seed example)', 20000, 'Brokerage recovery', true, 18, 20000, 3600,
                                                 '[{"amount":"5000","description":"Stamp duty filing fee","reference":"CH-FIN-1"}]'::jsonb,
                                                 '[{"amount":"2500","reason":"Administrative processing"}]'::jsonb, null, pg_temp.fin_key('cancel-' || r.gi || '-' || r.gj));
    end if;
    v_case := (v_res ->> 'id')::uuid;
    if r.kind = 'cancel_withdrawn' then
      perform public.rpc_withdraw_cancellation_case(v_case, 'Customer changed their mind (seed example)');
    elsif r.kind in ('cancel_appr', 'cancel_comp_partial', 'cancel_comp_paid') then
      perform public.rpc_approve_cancellation_case(v_case, 'Approved (seed example)');
      if r.kind <> 'cancel_appr' then
        perform public.rpc_cancel_and_release(v_case);
        v_refund := (v_res ->> 'refund_amount')::numeric;
        if r.kind = 'cancel_comp_partial' then
          perform set_config('request.jwt.claim.sub', u_acc::text, true);
          perform public.rpc_record_refund_payment(v_case, floor(v_refund / 3), v_today - 3, 'NEFT-FIN-REF-' || r.gi || r.gj, pg_temp.fin_key('refund-a-' || r.gi || '-' || r.gj));
        else
          v_part := floor(v_refund / 2);
          perform set_config('request.jwt.claim.sub', u_acc::text, true);
          perform public.rpc_record_refund_payment(v_case, v_part, v_today - 4, 'NEFT-FIN-REF-' || r.gi || r.gj || 'a', pg_temp.fin_key('refund-a-' || r.gi || '-' || r.gj));
          perform set_config('request.jwt.claim.sub', u_sa::text, true);
          perform public.rpc_record_refund_payment(v_case, v_refund - v_part, v_today - 1, 'RTGS-FIN-REF-' || r.gi || r.gj || 'b', pg_temp.fin_key('refund-b-' || r.gi || '-' || r.gj));
        end if;
      end if;
    end if;
  end loop;

  -- ======================================================================================================================================
  -- 10. INVESTORS with sponsor commission (verified + pending, sponsored by associates at several ranks, one with no sponsor)
  -- ======================================================================================================================================
  perform set_config('request.jwt.claim.sub', u_sa::text, true);
  k := 0;
  for r in select a.full_name, a.sponsor_code::text as code from public.associates a
           where a.full_name in ('Aarav Sharma', 'Rohan Verma', 'ZZ-SALES Root TM', 'ZZ-FIN Elena EBP', 'ZZ-FIN Zubin ZBM', 'ZZ-FIN Rhea RBM', 'ZZ-FIN Tina TM', 'ZZ-FIN Sam SPA')
             and a.approval_status = 'approved' and a.sponsor_code is not null order by a.full_name loop
    k := k + 1;
    v_res := public.rpc_create_investment('ZZ-FIN Investor ' || k, '93000010' || lpad(k::text, 2, '0'), null, 300000 + k * 150000, projs[((k - 1) % 4) + 1], r.code,
                                          'Seed: sponsored by ' || r.full_name, pg_temp.fin_key('invest-' || k));
    if k % 3 <> 0 then
      perform public.rpc_verify_investment((v_res ->> 'id')::uuid, 'FIN-INV-UTR-' || k);
    end if;
  end loop;
  v_res := public.rpc_create_investment('ZZ-FIN Investor Direct', '9300001099', null, 750000, projs[4], null, 'Seed: no sponsor, verified', pg_temp.fin_key('invest-direct'));
  perform public.rpc_verify_investment((v_res ->> 'id')::uuid, 'FIN-INV-UTR-DIRECT');

  -- ======================================================================================================================================
  -- 11. COMMISSION PAYOUTS in EVERY stage: generated | verified | approved | payable | paid (+ one rejected). Accounts generate / verify / pay, Management approves.
  -- ======================================================================================================================================
  perform set_config('request.jwt.claim.sub', u_acc::text, true);
  perform public.rpc_generate_payouts(null);
  n := 0;
  for r in select id from public.payouts where status = 'generated' order by payout_no loop
    n := n + 1;
    perform set_config('request.jwt.claim.sub', u_acc::text, true);
    if n % 6 = 1 then
      continue;                                               -- stays Generated
    end if;
    perform public.rpc_payout_verify(r.id);
    if n % 6 = 0 then
      perform public.rpc_payout_reject(r.id, 'Amount query raised by Accounts (seed example)');
      continue;
    end if;
    if n % 6 = 2 then
      continue;                                               -- stays Verified
    end if;
    perform set_config('request.jwt.claim.sub', u_mgmt::text, true);
    perform public.rpc_payout_approve(r.id);
    perform set_config('request.jwt.claim.sub', u_acc::text, true);
    if n % 6 = 3 then
      continue;                                               -- stays Approved
    end if;
    perform public.rpc_payout_payable(r.id);
    if n % 6 = 5 then
      perform public.rpc_payout_paid(r.id, v_today - 1, 'FIN-UTR-' || lpad(n::text, 4, '0'));
    end if;                                                   -- n % 6 = 4 stays Payable
  end loop;

  -- ======================================================================================================================================
  -- 12. LATE SALES (after the payout run): fresh unpaid commission lines for the CBP, SPA and PA logins
  -- ======================================================================================================================================
  for j in 1..3 loop
    i := (array[1, 8, 9])[j];
    perform set_config('request.jwt.claim.sub', u_sa::text, true);
    insert into public.plots (project_id, plot_no, size, area, rate, status)
    values (projs[j], 'FINL-' || j, '30x40 ft', 1200, 4700 + j * 40, 'available') returning id into v_plot;
    perform set_config('request.jwt.claim.sub', act_u[i]::text, true);
    v_bk := public.rpc_reserve_plot(v_plot, cust_a[i]);
    perform public.rpc_confirm_booking(v_bk, 4700 + j * 40, 0, 'full');
    perform set_config('request.jwt.claim.sub', u_acc::text, true);
    perform pg_temp.fin_pay(v_bk, cust_a[i], 120000 + j * 10000, pt_token, pm_upi, 'UPI-FINL-' || j, v_today - j);
  end loop;

  perform set_config('request.jwt.claim.sub', '', true);
end $$;

drop function if exists pg_temp.fin_pay(uuid, uuid, numeric, uuid, uuid, text, date, uuid);
drop function if exists pg_temp.fin_key(text);
