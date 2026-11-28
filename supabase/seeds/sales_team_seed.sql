-- SIGNATURE Real Estate CRM — Sales & Sales Team seed (Week 4 / 4B–4H)
-- Hierarchy (all 9 ranks), Sponsor Codes, pending / rejected join requests, sales attributed to associates (own, staff-made, company sale), commission of all four
-- types, incentives, payouts at every stage, a promotion request, investors with / without a sponsor, referrals.
--
-- RUN AFTER: all migrations, supabase/seed.sql and supabase/seeds/comprehensive_seed.sql (it re-uses that seed's staff / advisor / investor logins and its
-- Aarav Sharma (CBP) and Rohan Verma (BM) associates). Idempotent: if the marker associate "ZZ-SALES Root TM" exists, it exits without changes.
-- Two extra advisor logins are created here: seed.advisor.pa (PA) and seed.advisor.spa (SPA). On a real Supabase stack run `npm run db:seed:comprehensive`
-- FIRST (it creates the GoTrue accounts for them too), then apply this file. Names carry the ZZ-SALES prefix; no real person data is used.

do $$
declare
  v_today   date := (now() at time zone 'Asia/Kolkata')::date;
  u_sa      uuid; u_mgmt uuid; u_acc uuid; u_sadm uuid; u_investor uuid; u_lead uuid; u_mid uuid;
  u_pa      uuid := '20000000-0000-4000-8000-000000000022';
  u_spa     uuid := '20000000-0000-4000-8000-000000000023';
  r_adv     uuid;
  rk        jsonb := '{}'::jsonb;
  a_aarav   uuid; a_rohan uuid;
  a_tm      uuid; a_spa uuid; a_spa2 uuid; a_pa uuid; a_pa2 uuid; a_pa3 uuid; a_pa4 uuid;
  a_agm     uuid; a_tm2 uuid; a_spa3 uuid; a_pa5 uuid; a_pa6 uuid;
  proj      uuid; src uuid;
  c_staff   uuid; c_pa uuid; c_spa uuid; c_pa2 uuid;
  v_plot    uuid; v_bk uuid;
  v_code    text;
  v_res     jsonb;
  v_pay     uuid;
  i         integer;
  n_plot    integer := 0;
begin
  if exists (select 1 from public.associates where full_name = 'ZZ-SALES Root TM') then
    return;
  end if;
  select id into u_sa from public.users where user_id = 'seed.super.admin';
  if u_sa is null then
    raise notice 'comprehensive seed not loaded: sales_team_seed skipped';
    return;
  end if;
  select id into u_mgmt from public.users where user_id = 'seed.mgmt';
  select id into u_acc from public.users where user_id = 'seed.accounts';
  select id into u_sadm from public.users where user_id = 'seed.sales.admin';
  select id into u_investor from public.users where user_id = 'seed.investor';
  select id into u_lead from public.users where user_id = 'seed.advisor.lead';
  select id into u_mid from public.users where user_id = 'seed.advisor.mid';
  select id into r_adv from public.roles where name = 'Property Advisor';

  perform app.load_rank_sheet();                      -- the client sheet (Table 7 / 8) as data
  select jsonb_object_agg(code::text, id) into rk from public.ranks;

  -- two PA / SPA advisor logins (GoTrue accounts are created by scripts/seed-comprehensive.mts; stubs otherwise)
  insert into auth.users (id, email)
  select v.id, v.email from (values (u_pa, 'seed.advisor.pa@users.signature.invalid'), (u_spa, 'seed.advisor.spa@users.signature.invalid')) as v(id, email)
  where not exists (select 1 from auth.users a where a.id = v.id);
  insert into public.users (id, user_id, full_name, role_id, status, must_change_password, password_changed_at)
  values (u_pa, 'seed.advisor.pa', 'ZZ-SALES Tarun PA (Advisor)', r_adv, 'active', false, now() - interval '5 days'),
         (u_spa, 'seed.advisor.spa', 'ZZ-SALES Sunita SPA (Advisor)', r_adv, 'active', false, now() - interval '5 days')
  on conflict (id) do nothing;

  perform set_config('request.jwt.claim.sub', u_sa::text, true);
  select id into a_aarav from public.associates where full_name = 'Aarav Sharma' and approval_status = 'approved' limit 1;
  select id into a_rohan from public.associates where full_name = 'Rohan Verma' and approval_status = 'approved' limit 1;

  -- ---- hierarchy -----------------------------------------------------------------------------------------------------------------------------
  -- Aarav (CBP, login seed.advisor.lead) -> TM -> SPA (login seed.advisor.spa) -> PA (login seed.advisor.pa), PA, ; TM -> SPA -> PA ; TM -> PA (missing SPA rank)
  a_tm   := (public.rpc_create_associate('ZZ-SALES Root TM',    (rk ->> 'TM')::uuid,  v_today - 300, null, gen_random_uuid(), a_aarav, '9100000001', null) ->> 'id')::uuid;
  a_spa  := (public.rpc_create_associate('ZZ-SALES Sunita SPA', (rk ->> 'SPA')::uuid, v_today - 250, null, gen_random_uuid(), a_tm,    '9100000002', null) ->> 'id')::uuid;
  a_pa   := (public.rpc_create_associate('ZZ-SALES Tarun PA',   (rk ->> 'PA')::uuid,  v_today - 200, null, gen_random_uuid(), a_spa,   '9100000003', null) ->> 'id')::uuid;
  a_pa2  := (public.rpc_create_associate('ZZ-SALES Uma PA',     (rk ->> 'PA')::uuid,  v_today - 190, null, gen_random_uuid(), a_spa,   '9100000004', null) ->> 'id')::uuid;
  a_spa2 := (public.rpc_create_associate('ZZ-SALES Vijay SPA',  (rk ->> 'SPA')::uuid, v_today - 240, null, gen_random_uuid(), a_tm,    '9100000005', null) ->> 'id')::uuid;
  a_pa3  := (public.rpc_create_associate('ZZ-SALES Wasim PA',   (rk ->> 'PA')::uuid,  v_today - 180, null, gen_random_uuid(), a_spa2,  '9100000006', null) ->> 'id')::uuid;
  a_pa4  := (public.rpc_create_associate('ZZ-SALES Zoya PA under TM', (rk ->> 'PA')::uuid, v_today - 170, null, gen_random_uuid(), a_tm, '9100000007', null) ->> 'id')::uuid;
  -- Rohan (BM, login seed.advisor.mid) -> AGM -> TM -> SPA -> PA (deep chain, all different ranks)
  a_agm  := (public.rpc_create_associate('ZZ-SALES Bela AGM',   (rk ->> 'AGM')::uuid, v_today - 260, null, gen_random_uuid(), a_rohan, '9100000008', null) ->> 'id')::uuid;
  a_tm2  := (public.rpc_create_associate('ZZ-SALES Chetan TM',  (rk ->> 'TM')::uuid,  v_today - 230, null, gen_random_uuid(), a_agm,   '9100000009', null) ->> 'id')::uuid;
  a_spa3 := (public.rpc_create_associate('ZZ-SALES Dev SPA',    (rk ->> 'SPA')::uuid, v_today - 210, null, gen_random_uuid(), a_tm2,   '9100000010', null) ->> 'id')::uuid;
  a_pa5  := (public.rpc_create_associate('ZZ-SALES Esha PA',    (rk ->> 'PA')::uuid,  v_today - 150, null, gen_random_uuid(), a_spa3,  '9100000011', null) ->> 'id')::uuid;
  a_pa6  := (public.rpc_create_associate('ZZ-SALES Faiz PA under TM', (rk ->> 'PA')::uuid, v_today - 140, null, gen_random_uuid(), a_tm2, '9100000012', null) ->> 'id')::uuid;
  perform public.rpc_set_associate_login(a_spa, u_spa);
  perform public.rpc_set_associate_login(a_pa, u_pa);

  -- ---- public join requests: two pending, one rejected, one approved ----------------------------------------------------------------------------
  select sponsor_code::text into v_code from public.associates where id = a_spa;
  v_res := public.rpc_join_associate(v_code, 'ZZ-SALES Pending Gita', '9200000001', 'gita.pending@example.invalid');
  v_res := public.rpc_join_associate(v_code, 'ZZ-SALES Pending Harsh', '9200000002', null);
  v_res := public.rpc_join_associate(v_code, 'ZZ-SALES Rejected Indu', '9200000003', null);
  perform public.rpc_decide_join((v_res ->> 'id')::uuid, false, 'Duplicate lead (seed example)');
  v_res := public.rpc_join_associate(v_code, 'ZZ-SALES Approved Jai', '9200000004', null);
  perform public.rpc_decide_join((v_res ->> 'id')::uuid, true, null);

  -- ---- project, plots, customers -----------------------------------------------------------------------------------------------------------------
  insert into public.projects (name, location) values ('ZZ-SALES Demo Project', 'Dhanbad') returning id into proj;
  select id into src from public.master_items where master_type = 'customer_source' order by sort_order limit 1;
  insert into public.customers (name, source_id) values ('ZZ-SALES Staff Customer', src) returning id into c_staff;
  perform set_config('request.jwt.claim.sub', u_pa::text, true);
  insert into public.customers (name, source_id) values ('ZZ-SALES Customer of Tarun', src) returning id into c_pa;
  perform set_config('request.jwt.claim.sub', u_spa::text, true);
  insert into public.customers (name, source_id) values ('ZZ-SALES Customer of Sunita', src) returning id into c_spa;
  insert into public.customers (name, source_id) values ('ZZ-SALES Second Customer of Sunita', src) returning id into c_pa2;
  perform set_config('request.jwt.claim.sub', u_sa::text, true);

  -- ---- sales -------------------------------------------------------------------------------------------------------------------------------------
  -- Tarun (PA) books 10 plots as himself -> target reached (10), incentive lines, eligible for promotion to SPA
  perform set_config('request.jwt.claim.sub', u_pa::text, true);
  for i in 1..10 loop
    n_plot := n_plot + 1;
    insert into public.plots (project_id, plot_no, rate) values (proj, 'S-' || n_plot, 100000 + i * 1000) returning id into v_plot;
    v_bk := public.rpc_reserve_plot(v_plot, c_pa);
    perform public.rpc_confirm_booking(v_bk, 100000 + i * 1000, 2000, 'full');
  end loop;
  -- Sunita (SPA) books 2 plots as herself
  perform set_config('request.jwt.claim.sub', u_spa::text, true);
  for i in 1..2 loop
    n_plot := n_plot + 1;
    insert into public.plots (project_id, plot_no, rate) values (proj, 'S-' || n_plot, 150000) returning id into v_plot;
    v_bk := public.rpc_reserve_plot(v_plot, case when i = 1 then c_spa else c_pa2 end);
    perform public.rpc_confirm_booking(v_bk, 150000, 0, 'emi');
  end loop;
  -- staff-made sales: for Uma (PA), Esha (PA), Faiz (PA directly under a TM) and a COMPANY sale (no associate, no commission)
  perform set_config('request.jwt.claim.sub', u_sadm::text, true);
  for i in 1..4 loop
    n_plot := n_plot + 1;
    insert into public.plots (project_id, plot_no, rate) values (proj, 'S-' || n_plot, 120000) returning id into v_plot;
    v_bk := public.rpc_reserve_plot(v_plot, c_staff, case i when 1 then a_pa2 when 2 then a_pa5 when 3 then a_pa6 else null end);
    perform public.rpc_confirm_booking(v_bk, 120000, 5000, 'full');
  end loop;
  -- a reservation that is not confirmed yet (no commission) and an Available plot for UI testing
  n_plot := n_plot + 1;
  insert into public.plots (project_id, plot_no, rate) values (proj, 'S-' || n_plot, 110000) returning id into v_plot;
  v_bk := public.rpc_reserve_plot(v_plot, c_staff, a_pa3);
  for i in 1..3 loop
    n_plot := n_plot + 1;
    insert into public.plots (project_id, plot_no, rate) values (proj, 'S-' || n_plot, 100000);
  end loop;

  -- ---- payouts: Tarun's lines go through every stage; Sunita's stop at Verified; the rest stay Generated; later sales stay unpaid -----------------
  perform set_config('request.jwt.claim.sub', u_acc::text, true);
  perform public.rpc_generate_payouts(null);
  select id into v_pay from public.payouts where associate_id = a_pa order by generated_at desc limit 1;
  perform public.rpc_payout_verify(v_pay);
  perform set_config('request.jwt.claim.sub', u_mgmt::text, true);
  perform public.rpc_payout_approve(v_pay);
  perform set_config('request.jwt.claim.sub', u_acc::text, true);
  perform public.rpc_payout_payable(v_pay);
  perform public.rpc_payout_paid(v_pay, v_today - 1, 'SEED-UTR-0001');
  select id into v_pay from public.payouts where associate_id = a_spa order by generated_at desc limit 1;
  perform public.rpc_payout_verify(v_pay);
  -- two more sales AFTER the payout run: unpaid "generated" lines for the next run
  perform set_config('request.jwt.claim.sub', u_sa::text, true);
  for i in 1..2 loop
    n_plot := n_plot + 1;
    insert into public.plots (project_id, plot_no, rate) values (proj, 'S-' || n_plot, 130000) returning id into v_plot;
    v_bk := public.rpc_reserve_plot(v_plot, c_staff, a_pa4);
    perform public.rpc_confirm_booking(v_bk, 130000, 0, 'full');
  end loop;

  -- ---- promotion request waiting for Management (demo of the approvals list; the criteria are re-checked when it is decided) --------------------
  insert into public.promotion_requests (associate_id, from_rank_id, to_rank_id, requested_by)
  values (a_spa2, (rk ->> 'SPA')::uuid, (rk ->> 'TM')::uuid, u_sa);

  -- ---- investors ------------------------------------------------------------------------------------------------------------------------------
  select sponsor_code::text into v_code from public.associates where id = a_spa;
  v_res := public.rpc_create_investment('ZZ-SALES Investor Isha', '9300000001', null, 500000, proj, v_code, 'Seed: pending, sponsored by Sunita', gen_random_uuid());
  v_res := public.rpc_create_investment('ZZ-SALES Investor Jatin', '9300000002', null, 1200000, proj, v_code, 'Seed: verified, sponsored by Sunita', gen_random_uuid());
  perform public.rpc_verify_investment((v_res ->> 'id')::uuid, 'SEED-INV-UTR-1');
  perform public.rpc_set_investor_login((v_res ->> 'investorId')::uuid, u_investor);
  v_res := public.rpc_create_investment('ZZ-SALES Investor Kiran', '9300000003', null, 250000, null, null, 'Seed: no sponsor, pending', gen_random_uuid());
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
