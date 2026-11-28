-- SIGNATURE Real Estate CRM — Comprehensive Development & QA Seed Dataset
-- Covers every shipped module, page, feature, user level, role, permission, rank hierarchy, edge case, and use case.
--
-- IMPORTANT:
--   1. Run AFTER all migrations and `supabase/seed.sql` (which holds the SRS reference baseline).
--   2. Safe & idempotent: re-running checks for existing seed marker and exits cleanly without overwriting edits.
--   3. PGlite / test shim: inserts stub rows into `auth.users(id, email)`.
--      Real Supabase (GoTrue): run `npm run db:seed:comprehensive` (`scripts/seed-comprehensive.mts`) which creates
--      real Supabase Auth users via `admin.auth.admin.createUser(...)` and uploads real Storage files (KYC + Receipt PDFs).
--   4. No credentials or secrets are stored in this file (SEC-07).

do $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;

  -- Roles (7 SRS roles + 4 custom/edge-case roles)
  r_super_admin       uuid;
  r_management        uuid;
  r_accounts          uuid;
  r_sales_admin       uuid;
  r_advisor           uuid;
  r_customer          uuid;
  r_investor          uuid;
  r_delegated_admin   uuid := '10000000-0000-4000-8000-000000000101';
  r_auditor           uuid := '10000000-0000-4000-8000-000000000102';
  r_investor_bookings uuid := '10000000-0000-4000-8000-000000000103';
  r_legacy_inactive   uuid := '10000000-0000-4000-8000-000000000104';

  -- Users (all roles, panels, user levels, and auth edge cases)
  u_super_admin       uuid := '20000000-0000-4000-8000-000000000001';
  u_super_backup      uuid := '20000000-0000-4000-8000-000000000002';
  u_management        uuid := '20000000-0000-4000-8000-000000000003';
  u_accounts          uuid := '20000000-0000-4000-8000-000000000004';
  u_sales_admin       uuid := '20000000-0000-4000-8000-000000000005';
  u_delegated_admin   uuid := '20000000-0000-4000-8000-000000000006';
  u_auditor           uuid := '20000000-0000-4000-8000-000000000007';
  u_advisor_lead      uuid := '20000000-0000-4000-8000-000000000008';
  u_advisor_mid       uuid := '20000000-0000-4000-8000-000000000009';
  u_advisor_unlinked  uuid := '20000000-0000-4000-8000-000000000010';
  u_advisor_frozen    uuid := '20000000-0000-4000-8000-000000000011';
  u_customer_active   uuid := '20000000-0000-4000-8000-000000000012';
  u_customer_unlinked uuid := '20000000-0000-4000-8000-000000000013';
  u_investor          uuid := '20000000-0000-4000-8000-000000000014';
  u_investor_bookings uuid := '20000000-0000-4000-8000-000000000015';
  u_must_change       uuid := '20000000-0000-4000-8000-000000000016';
  u_locked            uuid := '20000000-0000-4000-8000-000000000017';
  u_lock_expired      uuid := '20000000-0000-4000-8000-000000000018';
  u_warned            uuid := '20000000-0000-4000-8000-000000000019';
  u_inactive_user     uuid := '20000000-0000-4000-8000-000000000020';
  u_inactive_role_usr uuid := '20000000-0000-4000-8000-000000000021';

  -- Ranks (1..9)
  rk_pa  uuid; rk_spa uuid; rk_tm  uuid;
  rk_agm uuid; rk_bm  uuid; rk_rbm uuid;
  rk_zbm uuid; rk_ebp uuid; rk_cbp uuid;

  -- Master items: customer_source
  src_direct   uuid; src_web uuid; src_cp uuid; src_ref uuid; src_other uuid;
  -- Master items: payment_mode
  pm_cash   uuid := '30000000-0000-4000-8000-000000000101';
  pm_cheque uuid := '30000000-0000-4000-8000-000000000102';
  pm_neft   uuid := '30000000-0000-4000-8000-000000000103';
  pm_upi    uuid := '30000000-0000-4000-8000-000000000104';
  pm_card   uuid := '30000000-0000-4000-8000-000000000105';
  pm_legacy uuid := '30000000-0000-4000-8000-000000000106';
  -- Master items: payment_type
  pt_token  uuid := '30000000-0000-4000-8000-000000000201';
  pt_down   uuid := '30000000-0000-4000-8000-000000000202';
  pt_emi    uuid := '30000000-0000-4000-8000-000000000203';
  pt_full   uuid := '30000000-0000-4000-8000-000000000204';
  pt_part   uuid := '30000000-0000-4000-8000-000000000205';
  pt_legacy uuid := '30000000-0000-4000-8000-000000000206';
  -- Master items: document_type
  dt_aadhaar uuid := '30000000-0000-4000-8000-000000000301';
  dt_pan     uuid := '30000000-0000-4000-8000-000000000302';
  dt_pass    uuid := '30000000-0000-4000-8000-000000000303';
  dt_addr    uuid := '30000000-0000-4000-8000-000000000304';
  dt_gst     uuid := '30000000-0000-4000-8000-000000000305';
  dt_legacy  uuid := '30000000-0000-4000-8000-000000000306';
  -- Master items: expense_head
  eh_dev     uuid := '30000000-0000-4000-8000-000000000401';
  eh_wall    uuid := '30000000-0000-4000-8000-000000000402';
  eh_road    uuid := '30000000-0000-4000-8000-000000000403';
  eh_infra   uuid := '30000000-0000-4000-8000-000000000404';
  eh_legal   uuid := '30000000-0000-4000-8000-000000000405';
  eh_legacy  uuid := '30000000-0000-4000-8000-000000000406';

  -- Projects (4 projects: P1 paginated 30 plots, P2 EMI cases, P3 Cancellation/PG cases, P4 Empty)
  p_meadows uuid := '40000000-0000-4000-8000-000000000001';
  p_gold    uuid := '40000000-0000-4000-8000-000000000002';
  p_palms   uuid := '40000000-0000-4000-8000-000000000003';
  p_horizon uuid := '40000000-0000-4000-8000-000000000004';

  -- Key plots
  pl_m_res_active  uuid := '41000000-0000-4000-8000-000000000001';
  pl_m_res_expired uuid := '41000000-0000-4000-8000-000000000002';
  pl_m_bk_full_adv uuid := '41000000-0000-4000-8000-000000000003';
  pl_m_bk_full_mid uuid := '41000000-0000-4000-8000-000000000004';
  pl_m_bk_cust     uuid := '41000000-0000-4000-8000-000000000005';
  pl_m_blocked_1   uuid := '41000000-0000-4000-8000-000000000006';
  pl_m_blocked_2   uuid := '41000000-0000-4000-8000-000000000007';
  pl_m_rebooked    uuid := '41000000-0000-4000-8000-000000000008';

  pl_g_emi_green   uuid := '42000000-0000-4000-8000-000000000001';
  pl_g_emi_orange  uuid := '42000000-0000-4000-8000-000000000002';
  pl_g_emi_yellow  uuid := '42000000-0000-4000-8000-000000000003';
  pl_g_emi_red_p   uuid := '42000000-0000-4000-8000-000000000004';
  pl_g_emi_red_a1  uuid := '42000000-0000-4000-8000-000000000005';
  pl_g_emi_red_a2  uuid := '42000000-0000-4000-8000-000000000006';
  pl_g_emi_red_rej uuid := '42000000-0000-4000-8000-000000000007';
  pl_g_emi_cd8     uuid := '42000000-0000-4000-8000-000000000008';
  pl_g_emi_cancel  uuid := '42000000-0000-4000-8000-000000000009';
  pl_g_emi_cust    uuid := '42000000-0000-4000-8000-000000000010';
  pl_g_emi_inv_bk  uuid := '42000000-0000-4000-8000-000000000011';

  pl_p_can_await   uuid := '43000000-0000-4000-8000-000000000001';
  pl_p_can_hold    uuid := '43000000-0000-4000-8000-000000000002';
  pl_p_can_appr_pg uuid := '43000000-0000-4000-8000-000000000003';
  pl_p_can_comp_0  uuid := '43000000-0000-4000-8000-000000000004';
  pl_p_can_comp_p  uuid := '43000000-0000-4000-8000-000000000005';
  pl_p_can_comp_f  uuid := '43000000-0000-4000-8000-000000000006';
  pl_p_can_res     uuid := '43000000-0000-4000-8000-000000000007';
  pl_p_pg_cases    uuid := '43000000-0000-4000-8000-000000000008';
  pl_p_pg_late     uuid := '43000000-0000-4000-8000-000000000009';
  pl_p_avail       uuid := '43000000-0000-4000-8000-000000000010';

  -- Customers (12 customers covering all sources, linked login, duplicates, minimal/full fields)
  c_linked_cust  uuid := '50000000-0000-4000-8000-000000000001';
  c_rajesh       uuid := '50000000-0000-4000-8000-000000000002';
  c_anita        uuid := '50000000-0000-4000-8000-000000000003';
  c_suresh       uuid := '50000000-0000-4000-8000-000000000004';
  c_minimal      uuid := '50000000-0000-4000-8000-000000000005';
  c_dup_1        uuid := '50000000-0000-4000-8000-000000000006';
  c_dup_2        uuid := '50000000-0000-4000-8000-000000000007';
  c_corporate    uuid := '50000000-0000-4000-8000-000000000008';
  c_nri          uuid := '50000000-0000-4000-8000-000000000009';
  c_emi_defaulter uuid := '50000000-0000-4000-8000-000000000010';
  c_inv_customer uuid := '50000000-0000-4000-8000-000000000011';
  c_kiran        uuid := '50000000-0000-4000-8000-000000000012';

  -- Bookings
  bk_res_active    uuid := '60000000-0000-4000-8000-000000000001';
  bk_res_expired   uuid := '60000000-0000-4000-8000-000000000002';
  bk_released_hist uuid := '60000000-0000-4000-8000-000000000003';
  bk_rebooked      uuid := '60000000-0000-4000-8000-000000000004';
  bk_full_adv      uuid := '60000000-0000-4000-8000-000000000005';
  bk_full_mid      uuid := '60000000-0000-4000-8000-000000000006';
  bk_full_cust     uuid := '60000000-0000-4000-8000-000000000007';
  bk_emi_green     uuid := '60000000-0000-4000-8000-000000000008';
  bk_emi_orange    uuid := '60000000-0000-4000-8000-000000000009';
  bk_emi_yellow    uuid := '60000000-0000-4000-8000-000000000010';
  bk_emi_red_p     uuid := '60000000-0000-4000-8000-000000000011';
  bk_emi_red_a1    uuid := '60000000-0000-4000-8000-000000000012';
  bk_emi_red_a2    uuid := '60000000-0000-4000-8000-000000000013';
  bk_emi_red_rej   uuid := '60000000-0000-4000-8000-000000000014';
  bk_emi_cd8       uuid := '60000000-0000-4000-8000-000000000015';
  bk_emi_cancel    uuid := '60000000-0000-4000-8000-000000000016';
  bk_emi_cust      uuid := '60000000-0000-4000-8000-000000000017';
  bk_emi_inv       uuid := '60000000-0000-4000-8000-000000000018';
  bk_can_await     uuid := '60000000-0000-4000-8000-000000000019';
  bk_can_hold      uuid := '60000000-0000-4000-8000-000000000020';
  bk_can_appr_pg   uuid := '60000000-0000-4000-8000-000000000021';
  bk_can_comp_0    uuid := '60000000-0000-4000-8000-000000000022';
  bk_can_comp_p    uuid := '60000000-0000-4000-8000-000000000023';
  bk_can_comp_f    uuid := '60000000-0000-4000-8000-000000000024';
  bk_can_res       uuid := '60000000-0000-4000-8000-000000000025';
  bk_pg_cases      uuid := '60000000-0000-4000-8000-000000000026';
  bk_pg_late       uuid := '60000000-0000-4000-8000-000000000027';

  -- Selected instalment IDs
  ins_green_1 uuid; ins_green_2 uuid; ins_green_3 uuid;
  ins_orange_1 uuid; ins_orange_2 uuid;
  ins_yellow_1 uuid;
  ins_cd8_2 uuid;
  ins_cancel_1 uuid; ins_cancel_2 uuid;
  ins_cust_1 uuid;
  ins_pg_target uuid;

  -- Selected gateway transactions
  pg_created uuid; pg_pending uuid; pg_failed uuid;
  pg_succ_bk uuid; pg_succ_emi uuid;
  pg_rev_amt uuid; pg_rev_cur uuid; pg_rev_mode uuid; pg_rev_inst uuid; pg_rev_bk uuid; pg_rev_post uuid;

  -- Selected Red approvals
  red_a2_id uuid;
  red_rej_id uuid;

  -- Selected Cancellation cases
  case_id uuid;
  case_hold_wd uuid := '80000000-0000-4000-8000-000000000001';
  case_await   uuid := '80000000-0000-4000-8000-000000000002';
  case_hold    uuid := '80000000-0000-4000-8000-000000000003';
  case_appr_pg uuid := '80000000-0000-4000-8000-000000000004';
  case_appr_red uuid := '80000000-0000-4000-8000-000000000005';
  case_comp_0  uuid := '80000000-0000-4000-8000-000000000006';
  case_comp_p  uuid := '80000000-0000-4000-8000-000000000007';
  case_comp_f  uuid := '80000000-0000-4000-8000-000000000008';
  case_comp_r  uuid := '80000000-0000-4000-8000-000000000009';
  case_comp_emi uuid := '80000000-0000-4000-8000-000000000010';

  -- Helpers
  v_idx integer;
  v_plot_id uuid;
  v_pay_res jsonb;
  v_rcpt_id uuid;
  v_assoc_res jsonb;
  v_assoc_id uuid;
  v_rp_id uuid;
  v_has_gotrue boolean;
begin
  -- Idempotency guard: if comprehensive seed already ran, exit cleanly.
  if exists (select 1 from public.users where user_id = 'seed.super.admin') then
    return;
  end if;

  -- ========================================================================================================
  -- 1. ROLES & PERMISSIONS (7 SRS roles + 4 custom/edge-case roles covering all panels and scopes)
  -- ========================================================================================================
  select id into r_super_admin from public.roles where is_system = true;
  select id into r_management  from public.roles where name = 'Management';
  select id into r_accounts    from public.roles where name = 'Accounts';
  select id into r_sales_admin from public.roles where name = 'Sales Admin';
  select id into r_advisor     from public.roles where name = 'Property Advisor';
  select id into r_customer    from public.roles where name = 'Customer';
  select id into r_investor    from public.roles where name = 'Investor';

  insert into public.roles (id, name, description, panel, is_system, is_active) values
    (r_delegated_admin,   'Delegated User Admin',  'Admin delegate: manages users and views roles/inventory within authority.', 'admin',    false, true),
    (r_auditor,           'Compliance Auditor',    'Read-only internal audit role across inventory, CRM, finance and audit log.', 'admin',    false, true),
    (r_investor_bookings, 'Investor With Bookings','Investor portal role granted own-scope booking visibility (FR-INV-008).',   'investor', false, true),
    (r_legacy_inactive,   'Legacy Trainee Role',   'Deactivated advisor role used to test inactive-role login denial.',          'advisor',  false, false)
  on conflict (name) do nothing;

  select id into r_delegated_admin   from public.roles where name = 'Delegated User Admin';
  select id into r_auditor           from public.roles where name = 'Compliance Auditor';
  select id into r_investor_bookings from public.roles where name = 'Investor With Bookings';
  select id into r_legacy_inactive   from public.roles where name = 'Legacy Trainee Role';

  insert into public.role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope) values
    -- Delegated User Admin
    (r_delegated_admin, 'settings_users',     true, true,  true,  false, 'all'),
    (r_delegated_admin, 'settings_roles',     true, false, false, false, 'all'),
    (r_delegated_admin, 'plots',              true, false, false, false, 'all'),
    (r_delegated_admin, 'customers',          true, false, false, false, 'all'),
    -- Compliance Auditor (read-only + audit log)
    (r_auditor,         'plots',              true, false, false, false, 'all'),
    (r_auditor,         'bookings',           true, false, false, false, 'all'),
    (r_auditor,         'customers',          true, false, false, false, 'all'),
    (r_auditor,         'accounts',           true, false, false, false, 'all'),
    (r_auditor,         'expenses',           true, false, false, false, 'all'),
    (r_auditor,         'emi',                true, false, false, false, 'all'),
    (r_auditor,         'associates',         true, false, false, false, 'all'),
    (r_auditor,         'online_payments',    true, false, false, false, 'all'),
    (r_auditor,         'settings_audit_log', true, false, false, false, 'all'),
    -- Investor With Bookings
    (r_investor_bookings, 'plots',            true, false, false, false, 'all'),
    (r_investor_bookings, 'bookings',         true, false, false, false, 'own'),
    (r_investor_bookings, 'investors',        true, false, false, false, 'own'),
    (r_investor_bookings, 'notifications',    true, false, false, false, 'own'),
    -- Legacy Trainee (inactive role, minimal grants)
    (r_legacy_inactive, 'plots',              true, false, false, false, 'all')
  on conflict (role_id, module_key) do nothing;

  -- ========================================================================================================
  -- 2. USERS (every role, panel, user level, and auth/lockout/status edge case)
  -- ========================================================================================================
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password'
  ) into v_has_gotrue;

  if not v_has_gotrue then
    insert into auth.users (id, email) values
      (u_super_admin,       'seed.super.admin@users.signature.invalid'),
      (u_super_backup,      'seed.super.backup@users.signature.invalid'),
      (u_management,        'seed.mgmt@users.signature.invalid'),
      (u_accounts,          'seed.accounts@users.signature.invalid'),
      (u_sales_admin,       'seed.sales.admin@users.signature.invalid'),
      (u_delegated_admin,   'seed.delegated.admin@users.signature.invalid'),
      (u_auditor,           'seed.viewer.auditor@users.signature.invalid'),
      (u_advisor_lead,      'seed.advisor.lead@users.signature.invalid'),
      (u_advisor_mid,       'seed.advisor.mid@users.signature.invalid'),
      (u_advisor_unlinked,  'seed.advisor.unlinked@users.signature.invalid'),
      (u_advisor_frozen,    'seed.advisor.frozen@users.signature.invalid'),
      (u_customer_active,   'seed.customer.active@users.signature.invalid'),
      (u_customer_unlinked, 'seed.customer.unlinked@users.signature.invalid'),
      (u_investor,          'seed.investor@users.signature.invalid'),
      (u_investor_bookings, 'seed.investor.bookings@users.signature.invalid'),
      (u_must_change,       'seed.user.mustchange@users.signature.invalid'),
      (u_locked,            'seed.user.locked@users.signature.invalid'),
      (u_lock_expired,      'seed.user.lockexpired@users.signature.invalid'),
      (u_warned,            'seed.user.warned@users.signature.invalid'),
      (u_inactive_user,     'seed.user.inactive@users.signature.invalid'),
      (u_inactive_role_usr, 'seed.user.inactiverole@users.signature.invalid')
    on conflict (id) do nothing;
  end if;

  -- Keep auth.uid() NULL during user setup so users_guard permits setting exact auth states
  insert into public.users (
    id, user_id, full_name, role_id, status, must_change_password,
    failed_login_count, last_failed_login_at, locked_until, last_login_at, password_changed_at, deactivated_by
  ) values
    (u_super_admin,       'seed.super.admin',       'Aditi Rao (Super Admin)',            r_super_admin,       'active',   false, 0, null,                         null,                          now() - interval '1 hour',  now() - interval '30 days', null),
    (u_super_backup,      'seed.super.backup',      'Karan Mehta (Backup Super Admin)',   r_super_admin,       'active',   false, 0, null,                         null,                          now() - interval '2 days',  now() - interval '25 days', null),
    (u_management,        'seed.mgmt',              'Sandeep Kulkarni (Management)',      r_management,        'active',   false, 0, null,                         null,                          now() - interval '3 hours', now() - interval '20 days', null),
    (u_accounts,          'seed.accounts',          'Meenakshi Iyer (Accounts)',          r_accounts,          'active',   false, 0, null,                         null,                          now() - interval '2 hours', now() - interval '20 days', null),
    (u_sales_admin,       'seed.sales.admin',       'Vikramaditya Sen (Sales Admin)',     r_sales_admin,       'active',   false, 0, null,                         null,                          now() - interval '4 hours', now() - interval '20 days', null),
    (u_delegated_admin,   'seed.delegated.admin',   'Nisha Kapoor (Delegated Admin)',     r_delegated_admin,   'active',   false, 0, null,                         null,                          now() - interval '1 day',   now() - interval '15 days', null),
    (u_auditor,           'seed.viewer.auditor',    'Harish Menon (Auditor)',             r_auditor,           'active',   false, 0, null,                         null,                          now() - interval '1 day',   now() - interval '15 days', null),
    (u_advisor_lead,      'seed.advisor.lead',      'Aarav Sharma (CBP Advisor)',         r_advisor,           'active',   false, 0, null,                         null,                          now() - interval '5 hours', now() - interval '12 days', null),
    (u_advisor_mid,       'seed.advisor.mid',       'Rohan Verma (BM Advisor)',           r_advisor,           'active',   false, 0, null,                         null,                          now() - interval '6 hours', now() - interval '12 days', null),
    (u_advisor_unlinked,  'seed.advisor.unlinked',  'Tarun Bose (Unlinked Advisor)',      r_advisor,           'active',   false, 0, null,                         null,                          now() - interval '2 days',  now() - interval '10 days', null),
    (u_advisor_frozen,    'seed.advisor.frozen',    'Deepak Bansal (Frozen Link Advisor)',r_advisor,           'active',   false, 0, null,                         null,                          now() - interval '3 days',  now() - interval '10 days', null),
    (u_customer_active,   'seed.customer.active',   'Raghavendra Hegde (Customer)',       r_customer,          'active',   false, 0, null,                         null,                          now() - interval '8 hours', now() - interval '10 days', null),
    (u_customer_unlinked, 'seed.customer.unlinked', 'Pooja Bhatt (Unlinked Customer)',    r_customer,          'active',   false, 0, null,                         null,                          null,                       now() - interval '10 days', null),
    (u_investor,          'seed.investor',          'Arvind Singhania (Investor)',        r_investor,          'active',   false, 0, null,                         null,                          now() - interval '1 day',   now() - interval '10 days', null),
    (u_investor_bookings, 'seed.investor.bookings', 'Devika Oberoi (Investor+Bookings)',  r_investor_bookings, 'active',   false, 0, null,                         null,                          now() - interval '1 day',   now() - interval '10 days', null),
    (u_must_change,       'seed.user.mustchange',   'Fresh Hire (Must Change Password)',  r_accounts,          'active',   true,  0, null,                         null,                          null,                       null,                       null),
    (u_locked,            'seed.user.locked',       'Locked User (5 Failures)',           r_sales_admin,       'active',   false, 5, now() - interval '1 minute',  now() + interval '15 minutes', now() - interval '5 days',  now() - interval '15 days', null),
    (u_lock_expired,      'seed.user.lockexpired',  'Expired Lock User (Auto-Unlocks)',   r_sales_admin,       'active',   false, 5, now() - interval '25 minutes',now() - interval '10 minutes', now() - interval '4 days',  now() - interval '15 days', null),
    (u_warned,            'seed.user.warned',       'Warned Advisor (3 Failures)',        r_advisor,           'active',   false, 3, now() - interval '2 minutes', null,                          now() - interval '3 days',  now() - interval '15 days', null),
    (u_inactive_user,     'seed.user.inactive',     'Former Staff (Deactivated)',         r_sales_admin,       'inactive', false, 0, null,                         null,                          now() - interval '20 days', now() - interval '40 days', u_super_admin),
    (u_inactive_role_usr, 'seed.user.inactiverole', 'Legacy Trainee (Inactive Role)',     r_legacy_inactive,   'active',   false, 0, null,                         null,                          null,                       now() - interval '15 days', null)
  on conflict (user_id) do nothing;

  -- ========================================================================================================
  -- 3. SETTINGS & MASTERS (gateway enabled in test mode; all 5 master types populated incl. inactive items)
  -- ========================================================================================================
  update public.settings set value = 'true'::jsonb where key = 'payments.gateway_enabled';

  select id into src_direct from public.master_items where master_type = 'customer_source' and label = 'Direct Inquiry';
  select id into src_web    from public.master_items where master_type = 'customer_source' and label = 'Website';
  select id into src_cp     from public.master_items where master_type = 'customer_source' and label = 'Channel Partner';
  select id into src_ref    from public.master_items where master_type = 'customer_source' and label = 'Reference';
  select id into src_other  from public.master_items where master_type = 'customer_source' and label = 'Other';

  -- Act as Super Admin for audited configuration / master creation
  perform set_config('request.jwt.claim.sub', u_super_admin::text, true);

  insert into public.master_items (id, master_type, label, code, sort_order, is_active) values
    ('30000000-0000-4000-8000-000000000006', 'customer_source', 'Legacy Print Ad', 'PRINT', 6, false),

    (pm_cash,   'payment_mode', 'Cash',                 'CASH',   1, true),
    (pm_cheque, 'payment_mode', 'Cheque',               'CHQ',    2, true),
    (pm_neft,   'payment_mode', 'NEFT / RTGS',          'NEFT',   3, true),
    (pm_upi,    'payment_mode', 'UPI',                  'UPI',    4, true),
    (pm_card,   'payment_mode', 'Online Gateway / Card','PG',     5, true),
    (pm_legacy, 'payment_mode', 'Legacy Bearer Draft',  'DRAFT',  6, false),

    (pt_token,  'payment_type', 'Booking Token',        'TOKEN',  1, true),
    (pt_down,   'payment_type', 'Down Payment',         'DP',     2, true),
    (pt_emi,    'payment_type', 'EMI Instalment',       'EMI',    3, true),
    (pt_full,   'payment_type', 'Full Settlement',      'FULL',   4, true),
    (pt_part,   'payment_type', 'Part Payment',         'PART',   5, true),
    (pt_legacy, 'payment_type', 'Legacy Holding Fee',   'HOLD',   6, false),

    (dt_aadhaar,'document_type','Aadhaar Card',         'AADHAAR',1, true),
    (dt_pan,    'document_type','PAN Card',             'PAN',    2, true),
    (dt_pass,   'document_type','Passport',             'PASS',   3, true),
    (dt_addr,   'document_type','Address Proof',        'ADDR',   4, true),
    (dt_gst,    'document_type','GST Certificate',      'GST',    5, true),
    (dt_legacy, 'document_type','Legacy Ration Card',   'RATION', 6, false),

    (eh_dev,    'expense_head', 'Land Development & Levelling',      'DEV',   1, true),
    (eh_wall,   'expense_head', 'Boundary Wall & Fencing',           'WALL',  2, true),
    (eh_road,   'expense_head', 'Internal Roads & Drainage',         'ROAD',  3, true),
    (eh_infra,  'expense_head', 'Electricity & Water Infrastructure','INFRA', 4, true),
    (eh_legal,  'expense_head', 'Legal & RERA Compliance',           'LEGAL', 5, true),
    (eh_legacy, 'expense_head', 'Temporary Site Clearing (Archived)','ARCH',  6, true) -- deactivated after historical expense
  on conflict (master_type, lower(label)) do nothing;

  -- ========================================================================================================
  -- 4. ASSOCIATES & ALL 9 RANKS (30 associates for pagination + all 9 ranks + linked/unlinked/inactive)
  -- ========================================================================================================
  select id into rk_pa  from public.ranks where code = 'PA';
  select id into rk_spa from public.ranks where code = 'SPA';
  select id into rk_tm  from public.ranks where code = 'TM';
  select id into rk_agm from public.ranks where code = 'AGM';
  select id into rk_bm  from public.ranks where code = 'BM';
  select id into rk_rbm from public.ranks where code = 'RBM';
  select id into rk_zbm from public.ranks where code = 'ZBM';
  select id into rk_ebp from public.ranks where code = 'EBP';
  select id into rk_cbp from public.ranks where code = 'CBP';

  -- Rank 9..1 core fixtures via real RPCs
  v_assoc_res := public.rpc_create_associate('Aarav Sharma',    rk_cbp, v_today - 900, '29AABCS1429B1ZB', '70000000-0000-4000-8000-000000000001');
  perform public.rpc_set_associate_login((v_assoc_res ->> 'id')::uuid, u_advisor_lead);

  perform public.rpc_create_associate('Priya Deshmukh',  rk_ebp, v_today - 820, '27AADCP8821K1Z5', '70000000-0000-4000-8000-000000000002');
  perform public.rpc_create_associate('Vikram Malhotra', rk_zbm, v_today - 730, null,              '70000000-0000-4000-8000-000000000003');
  perform public.rpc_create_associate('Neha Kulkarni',   rk_rbm, v_today - 640, '29AAACK9102R1Z2', '70000000-0000-4000-8000-000000000004');

  v_assoc_res := public.rpc_create_associate('Rohan Verma',     rk_bm,  v_today - 520, '29AAACV4411M1Z8', '70000000-0000-4000-8000-000000000005');
  perform public.rpc_set_associate_login((v_assoc_res ->> 'id')::uuid, u_advisor_mid);

  perform public.rpc_create_associate('Ananya Iyer',     rk_agm, v_today - 430, null,              '70000000-0000-4000-8000-000000000006');
  perform public.rpc_create_associate('Siddharth Nair',  rk_tm,  v_today - 360, '32AAACN7731P1Z1', '70000000-0000-4000-8000-000000000007');
  perform public.rpc_create_associate('Kavita Joshi',    rk_spa, v_today - 270, null,              '70000000-0000-4000-8000-000000000008');
  perform public.rpc_create_associate('Arjun Patel',     rk_pa,  v_today - 180, null,              '70000000-0000-4000-8000-000000000009');

  -- Edited active associate (audits associates.updated)
  v_assoc_res := public.rpc_create_associate('Meera Krishnan', rk_pa, v_today - 120, null, '70000000-0000-4000-8000-000000000010');
  perform public.rpc_update_associate((v_assoc_res ->> 'id')::uuid, 'Meera Krishnan Nair', v_today - 115, '29AAACM5509L1Z3');

  -- Inactive associate WITH frozen linked advisor login
  v_assoc_res := public.rpc_create_associate('Deepak Bansal',   rk_spa, v_today - 400, '29AAACB6620J1Z9', '70000000-0000-4000-8000-000000000011');
  v_assoc_id  := (v_assoc_res ->> 'id')::uuid;
  perform public.rpc_set_associate_login(v_assoc_id, u_advisor_frozen);
  perform public.rpc_deactivate_associate(v_assoc_id);

  -- Inactive associate without login
  v_assoc_res := public.rpc_create_associate('Sonal Kapoor',    rk_tm,  v_today - 310, null, '70000000-0000-4000-8000-000000000012');
  perform public.rpc_deactivate_associate((v_assoc_res ->> 'id')::uuid);

  -- 18 more active associates (total 30 associates -> tests directory pagination > 25)
  for v_idx in 13..30 loop
    perform public.rpc_create_associate(
      'Associate Member ' || lpad(v_idx::text, 2, '0'),
      case (v_idx % 6)
        when 0 then rk_rbm when 1 then rk_pa when 2 then rk_spa
        when 3 then rk_tm  when 4 then rk_agm else rk_bm
      end,
      v_today - (v_idx * 10),
      case when v_idx % 3 = 0 then '29AAACS' || lpad(v_idx::text, 4, '0') || 'A1Z5' else null end,
      ('70000000-0000-4000-8000-' || lpad(v_idx::text, 12, '0'))::uuid
    );
  end loop;

  -- ========================================================================================================
  -- 5. PROJECTS & PLOTS (4 projects, 54 plots, natural sorting, >25 pagination, blocked, corner/premium)
  -- ========================================================================================================
  insert into public.projects (id, name, location) values
    (p_meadows, 'Emerald Meadows Phase 1', 'North Ridge, Bengaluru'),
    (p_gold,    'Signature Gold Enclave',  'Whitefield Annex, Bengaluru'),
    (p_palms,   'Royal Palms Residency',   'Devanahalli Corridor, Bengaluru'),
    (p_horizon, 'Horizon Vista (Upcoming)','Mysuru Road, Bengaluru');

  -- Project 1: Emerald Meadows Phase 1 (30 plots: key named plots + paginated A-1..A-10, B-1..B-10, 1..2)
  insert into public.plots (id, project_id, plot_no, size, area, rate, facing, is_corner, premium, status) values
    (pl_m_res_active,  p_meadows, '1',   '30x40 ft', 1200.00, 4500.00, 'East',       false, 0.00,      'available'),
    (pl_m_res_expired, p_meadows, '2',   '30x40 ft', 1200.00, 4500.00, 'North',      false, 0.00,      'available'),
    (pl_m_bk_full_adv, p_meadows, '10',  '40x60 ft', 2400.00, 5200.00, 'North-East', true,  350000.00, 'available'),
    (pl_m_bk_full_mid, p_meadows, 'A-1', '30x50 ft', 1500.00, 4800.00, 'East',       false, 100000.00, 'available'),
    (pl_m_bk_cust,     p_meadows, 'A-2', '40x50 ft', 2000.00, 5000.00, 'West',       true,  250000.00, 'available'),
    (pl_m_blocked_1,   p_meadows, 'A-3', '30x40 ft', 1200.00, 4500.00, 'South',      false, null,      'available'),
    (pl_m_blocked_2,   p_meadows, 'A-10','50x60 ft', 3000.00, 5500.00, 'North-East', true,  500000.00, 'available'),
    (pl_m_rebooked,    p_meadows, 'B-1', '30x40 ft', 1200.00, 4600.00, 'East',       false, 50000.00,  'available');

  for v_idx in 2..10 loop
    insert into public.plots (project_id, plot_no, size, area, rate, facing, is_corner, premium, status)
    values (
      p_meadows,
      'B-' || v_idx::text,
      case when v_idx % 2 = 0 then '30x40 ft' else '30x50 ft' end,
      case when v_idx % 2 = 0 then 1200.00 else 1500.00 end,
      4500.00 + (v_idx * 50),
      case (v_idx % 4) when 0 then 'East' when 1 then 'North' when 2 then 'West' else 'South' end,
      (v_idx % 5 = 0),
      case when v_idx % 5 = 0 then 150000.00 else null end,
      'available'
    );
  end loop;
  for v_idx in 1..13 loop
    insert into public.plots (project_id, plot_no, size, area, rate, facing, is_corner, premium, status)
    values (
      p_meadows,
      'C-' || v_idx::text,
      case when v_idx = 13 then null else '40x60 ft' end,
      case when v_idx = 13 then null else 2400.00 end,
      case when v_idx = 13 then null else 5100.00 end,
      case when v_idx = 13 then null else 'North' end,
      false, null, 'available'
    );
  end loop;

  -- Manual block on 2 plots (FR-PLT-006)
  update public.plots set status = 'blocked' where id in (pl_m_blocked_1, pl_m_blocked_2);

  -- Project 2: Signature Gold Enclave (14 plots: EMI scenarios + available)
  insert into public.plots (id, project_id, plot_no, size, area, rate, facing, is_corner, premium, status) values
    (pl_g_emi_green,   p_gold, 'G-01', '30x40 ft', 1200.00, 6000.00, 'East',       false, 0.00,      'available'),
    (pl_g_emi_orange,  p_gold, 'G-02', '30x40 ft', 1200.00, 6000.00, 'North',      false, 0.00,      'available'),
    (pl_g_emi_yellow,  p_gold, 'G-03', '30x50 ft', 1500.00, 6200.00, 'East',       false, 100000.00, 'available'),
    (pl_g_emi_red_p,   p_gold, 'G-04', '40x60 ft', 2400.00, 6500.00, 'North-East', true,  400000.00, 'available'),
    (pl_g_emi_red_a1,  p_gold, 'G-05', '40x60 ft', 2400.00, 6500.00, 'West',       false, 0.00,      'available'),
    (pl_g_emi_red_a2,  p_gold, 'G-06', '40x60 ft', 2400.00, 6500.00, 'South',      false, 0.00,      'available'),
    (pl_g_emi_red_rej, p_gold, 'G-07', '30x50 ft', 1500.00, 6200.00, 'North',      true,  200000.00, 'available'),
    (pl_g_emi_cd8,     p_gold, 'G-08', '30x40 ft', 1200.00, 6000.00, 'East',       false, 0.00,      'available'),
    (pl_g_emi_cancel,  p_gold, 'G-09', '30x40 ft', 1200.00, 6000.00, 'West',       false, 0.00,      'available'),
    (pl_g_emi_cust,    p_gold, 'G-10', '30x50 ft', 1500.00, 6100.00, 'North-East', true,  150000.00, 'available'),
    (pl_g_emi_inv_bk,  p_gold, 'G-11', '40x60 ft', 2400.00, 6400.00, 'East',       false, 0.00,      'available');
  for v_idx in 12..14 loop
    insert into public.plots (project_id, plot_no, size, area, rate, facing, is_corner, premium, status)
    values (p_gold, 'G-' || v_idx::text, '30x40 ft', 1200.00, 6000.00, 'North', false, null, 'available');
  end loop;

  -- Project 3: Royal Palms Residency (10 plots: Cancellations, Refunds, Gateway cases)
  insert into public.plots (id, project_id, plot_no, size, area, rate, facing, is_corner, premium, status) values
    (pl_p_can_await,   p_palms, 'RP-101', '40x60 ft', 2400.00, 5800.00, 'East',       true,  300000.00, 'available'),
    (pl_p_can_hold,    p_palms, 'RP-102', '30x40 ft', 1200.00, 5400.00, 'West',       false, 0.00,      'available'),
    (pl_p_can_appr_pg, p_palms, 'RP-103', '30x50 ft', 1500.00, 5600.00, 'North',      false, 0.00,      'available'),
    (pl_p_can_comp_0,  p_palms, 'RP-104', '30x40 ft', 1200.00, 5400.00, 'South',      false, 0.00,      'available'),
    (pl_p_can_comp_p,  p_palms, 'RP-105', '40x60 ft', 2400.00, 5800.00, 'North-East', true,  250000.00, 'available'),
    (pl_p_can_comp_f,  p_palms, 'RP-106', '40x50 ft', 2000.00, 5700.00, 'East',       false, 100000.00, 'available'),
    (pl_p_can_res,     p_palms, 'RP-107', '30x40 ft', 1200.00, 5400.00, 'North',      false, 0.00,      'available'),
    (pl_p_pg_cases,    p_palms, 'RP-108', '50x60 ft', 3000.00, 6200.00, 'North-East', true,  450000.00, 'available'),
    (pl_p_pg_late,     p_palms, 'RP-109', '30x40 ft', 1200.00, 5400.00, 'East',       false, 0.00,      'available'),
    (pl_p_avail,       p_palms, 'RP-110', '30x50 ft', 1500.00, 5600.00, 'West',       false, 0.00,      'available');

  -- ========================================================================================================
  -- 6. PROJECT EXPENSES (multiple heads + deactivated-head historical expense edge case)
  -- ========================================================================================================
  perform set_config('request.jwt.claim.sub', u_accounts::text, true);
  perform public.rpc_add_project_expense(p_meadows, eh_dev,    1250000.00, '71000000-0000-4000-8000-000000000001');
  perform public.rpc_add_project_expense(p_meadows, eh_wall,    480000.00, '71000000-0000-4000-8000-000000000002');
  perform public.rpc_add_project_expense(p_meadows, eh_road,    920000.50, '71000000-0000-4000-8000-000000000003');
  perform public.rpc_add_project_expense(p_meadows, eh_legacy,  175000.00, '71000000-0000-4000-8000-000000000004');
  perform public.rpc_add_project_expense(p_gold,    eh_infra,   640000.00, '71000000-0000-4000-8000-000000000005');
  perform public.rpc_add_project_expense(p_gold,    eh_legal,   210000.00, '71000000-0000-4000-8000-000000000006');
  perform public.rpc_add_project_expense(p_palms,   eh_dev,     850000.00, '71000000-0000-4000-8000-000000000007');
  perform public.rpc_add_project_expense(p_palms,   eh_legal,   115000.75, '71000000-0000-4000-8000-000000000008');

  -- Deactivate legacy expense head AFTER historical expense creation (tests 3F-A1 historical preservation)
  perform set_config('request.jwt.claim.sub', u_super_admin::text, true);
  update public.master_items set is_active = false where id = eh_legacy;

  -- ========================================================================================================
  -- 7. CUSTOMERS, NOMINEES & KYC DOCUMENTS (all 5 sources, linked login, duplicates, PDF/JPEG/PNG docs)
  -- ========================================================================================================
  insert into public.customers (id, name, phone, email, address, gst, source_id, user_id) values
    (c_linked_cust,   'Raghavendra Hegde',      '+91-9845011101', 'raghav.hegde@example.in',    '42 Indiranagar 2nd Stage, Bengaluru 560038', '29AABCH1122K1Z4', src_direct, u_customer_active),
    (c_rajesh,        'Rajeshwari Sundaram',    '+91-9845011102', 'rajeshwari.s@example.in',    '18 Jayanagar 4th Block, Bengaluru 560011',   null,              src_web,    null),
    (c_anita,         'Anita Deshpande',        '+91-9845011103', 'anita.deshpande@example.in', '7 Koregaon Park, Pune 411001',               null,              src_cp,     null),
    (c_suresh,        'Suresh Babu G',          '+91-9845011104', 'suresh.babu@example.in',     '109 Jubilee Hills, Hyderabad 500033',        '36AAACS2211M1Z2', src_ref,    null),
    (c_minimal,       'Mahesh Verma',           null,             null,                         null,                                         null,              src_other,  null),
    (c_dup_1,         'Amit Kumar',             '+91-9845011106', 'amit.k.north@example.in',    'Sector 14, Gurugram 122001',                 null,              src_direct, null),
    (c_dup_2,         'Amit Kumar',             '+91-9845011107', 'amit.k.south@example.in',    'HSR Layout Sector 2, Bengaluru 560102',      null,              src_web,    null),
    (c_corporate,     'Apex Realty Ventures LLP','+91-8041234567','accounts@apexventures.in',   'MG Road, Bengaluru 560001',                  '29AAIFA9012L1Z1', src_cp,     null),
    (c_nri,           'Karthik Subramanian',    '+971-501234567', 'karthik.nri@example.in',     'Dubai Marina / Adyar Chennai',               null,              src_ref,    null),
    (c_emi_defaulter, 'Prashant Tiwari',        '+91-9845011110', 'prashant.t@example.in',      'Civil Lines, Jaipur 302006',                 null,              src_direct, null),
    (c_inv_customer,  'Devika Oberoi',          '+91-9845011111', 'devika.o@example.in',        'Worli Sea Face, Mumbai 400018',              '27AAACO7711E1Z7', src_ref,    null),
    (c_kiran,         'Kiranmai Reddy',         '+91-9845011112', 'kiranmai.r@example.in',      'Banjara Hills, Hyderabad 500034',            null,              src_web,    null);

  -- Nominees (0, 1, multiple)
  insert into public.nominees (customer_id, name, relationship, phone) values
    (c_linked_cust,   'Sowmya Hegde',      'Spouse',   '+91-9845099001'),
    (c_linked_cust,   'Pranav Hegde',      'Son',      null),
    (c_rajesh,        'Venkatesh Sundaram','Spouse',   '+91-9845099002'),
    (c_anita,         'Milind Deshpande',  'Father',   '+91-9845099003'),
    (c_suresh,        'Lakshmi G',         'Mother',   '+91-9845099004'),
    (c_corporate,     'Nikhil Kapoor',     'Partner',  '+91-9845099005'),
    (c_emi_defaulter, 'Ritu Tiwari',       'Spouse',   '+91-9845099006');

  -- KYC Documents (PDF, JPEG, PNG; minimal customer has 0 documents)
  insert into public.customer_documents (id, customer_id, document_type_id, storage_path, original_filename, content_type, size_bytes, sha256) values
    ('51000000-0000-4000-8000-000000000001', c_linked_cust, dt_aadhaar, 'customers/' || c_linked_cust || '/51000000-0000-4000-8000-000000000001.pdf', 'raghav_aadhaar.pdf',   'application/pdf', 142500, repeat('a', 64)),
    ('51000000-0000-4000-8000-000000000002', c_linked_cust, dt_pan,     'customers/' || c_linked_cust || '/51000000-0000-4000-8000-000000000002.jpg', 'raghav_pan.jpg',       'image/jpeg',       84200, repeat('b', 64)),
    ('51000000-0000-4000-8000-000000000003', c_rajesh,      dt_pan,     'customers/' || c_rajesh      || '/51000000-0000-4000-8000-000000000003.png', 'rajeshwari_pan.png',   'image/png',        96400, repeat('c', 64)),
    ('51000000-0000-4000-8000-000000000004', c_corporate,   dt_gst,     'customers/' || c_corporate   || '/51000000-0000-4000-8000-000000000004.pdf', 'apex_gst_cert.pdf',    'application/pdf', 210300, repeat('d', 64)),
    ('51000000-0000-4000-8000-000000000005', c_nri,         dt_pass,    'customers/' || c_nri         || '/51000000-0000-4000-8000-000000000005.pdf', 'karthik_passport.pdf', 'application/pdf', 318000, repeat('e', 64));

  -- ========================================================================================================
  -- 8. BOOKINGS & RESERVATIONS (active, derived expired, released, rebooked, booked full/emi, advisor own)
  -- ========================================================================================================
  -- 8a. Active reservation (created by Sales Admin)
  perform set_config('request.jwt.claim.sub', u_sales_admin::text, true);
  perform set_config('app.plot_status_via', 'booking', true);
  update public.plots set status = 'reserved' where id = pl_m_res_active;
  insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
  values (bk_res_active, pl_m_res_active, c_rajesh, 'reserved', now() - interval '6 hours', now() + interval '42 hours');

  -- 8b. Expired reservation (status='reserved', reserved_until in the past -> displayStatus='expired', eligible for Release)
  update public.plots set status = 'reserved' where id = pl_m_res_expired;
  insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
  values (bk_res_expired, pl_m_res_expired, c_anita, 'reserved', now() - interval '72 hours', now() - interval '24 hours');

  -- 8c. Released historical reservation on pl_m_rebooked, followed by a fresh confirmed booking on the SAME plot
  update public.plots set status = 'reserved' where id = pl_m_rebooked;
  insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
  values (bk_released_hist, pl_m_rebooked, c_minimal, 'reserved', now() - interval '120 hours', now() - interval '72 hours');
  update public.plots set status = 'available' where id = pl_m_rebooked;
  update public.bookings set status = 'released', released_at = now() - interval '60 hours', released_by = u_sales_admin where id = bk_released_hist;

  update public.plots set status = 'reserved' where id = pl_m_rebooked;
  insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
  values (bk_rebooked, pl_m_rebooked, c_suresh, 'reserved', now() - interval '48 hours', now() - interval '1 hour');
  update public.plots set status = 'booked' where id = pl_m_rebooked;
  update public.bookings set status = 'booked', rate = 4600.00, discount = 20000.00, payment_plan = 'full', booked_at = now() - interval '47 hours' where id = bk_rebooked;

  -- 8d. Full Payment bookings created by Advisor Lead, Advisor Mid, and for Linked Customer
  perform set_config('request.jwt.claim.sub', u_advisor_lead::text, true);
  update public.plots set status = 'reserved' where id = pl_m_bk_full_adv;
  insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
  values (bk_full_adv, pl_m_bk_full_adv, c_corporate, 'reserved', now() - interval '20 days', now() - interval '18 days');
  update public.plots set status = 'booked' where id = pl_m_bk_full_adv;
  update public.bookings set status = 'booked', rate = 5200.00, discount = 100000.00, payment_plan = 'full', booked_at = now() - interval '19 days' where id = bk_full_adv;

  perform set_config('request.jwt.claim.sub', u_advisor_mid::text, true);
  update public.plots set status = 'reserved' where id = pl_m_bk_full_mid;
  insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
  values (bk_full_mid, pl_m_bk_full_mid, c_dup_1, 'reserved', now() - interval '15 days', now() - interval '13 days');
  update public.plots set status = 'booked' where id = pl_m_bk_full_mid;
  update public.bookings set status = 'booked', rate = 4800.00, discount = 0.00, payment_plan = 'full', booked_at = now() - interval '14 days' where id = bk_full_mid;

  perform set_config('request.jwt.claim.sub', u_sales_admin::text, true);
  update public.plots set status = 'reserved' where id = pl_m_bk_cust;
  insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
  values (bk_full_cust, pl_m_bk_cust, c_linked_cust, 'reserved', now() - interval '30 days', now() - interval '28 days');
  update public.plots set status = 'booked' where id = pl_m_bk_cust;
  update public.bookings set status = 'booked', rate = 5000.00, discount = 50000.00, payment_plan = 'full', booked_at = now() - interval '29 days' where id = bk_full_cust;

  -- 8e. Confirmed EMI bookings (Project 2)
  for v_plot_id, case_id in values
    (pl_g_emi_green,   bk_emi_green),
    (pl_g_emi_orange,  bk_emi_orange),
    (pl_g_emi_yellow,  bk_emi_yellow),
    (pl_g_emi_red_p,   bk_emi_red_p),
    (pl_g_emi_red_a1,  bk_emi_red_a1),
    (pl_g_emi_red_a2,  bk_emi_red_a2),
    (pl_g_emi_red_rej, bk_emi_red_rej),
    (pl_g_emi_cd8,     bk_emi_cd8),
    (pl_g_emi_cancel,  bk_emi_cancel),
    (pl_g_emi_cust,    bk_emi_cust)
  loop
    update public.plots set status = 'reserved' where id = v_plot_id;
    insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
    values (
      case_id, v_plot_id,
      case case_id
        when bk_emi_cust then c_linked_cust
        when bk_emi_red_p then c_emi_defaulter
        when bk_emi_green then c_rajesh
        when bk_emi_orange then c_anita
        when bk_emi_yellow then c_nri
        when bk_emi_cd8 then c_dup_2
        else c_kiran
      end,
      'reserved', now() - interval '120 days', now() - interval '118 days'
    );
    update public.plots set status = 'booked' where id = v_plot_id;
    update public.bookings set status = 'booked', rate = 6000.00, discount = 25000.00, payment_plan = 'emi', booked_at = now() - interval '119 days' where id = case_id;
  end loop;

  -- Investor-with-bookings own EMI booking (created_by = u_investor_bookings so own-scope RLS matches)
  perform set_config('request.jwt.claim.sub', u_investor_bookings::text, true);
  update public.plots set status = 'reserved' where id = pl_g_emi_inv_bk;
  insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
  values (bk_emi_inv, pl_g_emi_inv_bk, c_inv_customer, 'reserved', now() - interval '120 days', now() - interval '118 days');
  update public.plots set status = 'booked' where id = pl_g_emi_inv_bk;
  update public.bookings set status = 'booked', rate = 6000.00, discount = 25000.00, payment_plan = 'emi', booked_at = now() - interval '119 days' where id = bk_emi_inv;
  perform set_config('request.jwt.claim.sub', u_sales_admin::text, true);

  -- 8f. Project 3 bookings (Cancellations + Gateway scenarios)
  for v_plot_id, case_id in values
    (pl_p_can_await,   bk_can_await),
    (pl_p_can_hold,    bk_can_hold),
    (pl_p_can_appr_pg, bk_can_appr_pg),
    (pl_p_can_comp_0,  bk_can_comp_0),
    (pl_p_can_comp_p,  bk_can_comp_p),
    (pl_p_can_comp_f,  bk_can_comp_f),
    (pl_p_pg_cases,    bk_pg_cases),
    (pl_p_pg_late,     bk_pg_late)
  loop
    update public.plots set status = 'reserved' where id = v_plot_id;
    insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
    values (
      case_id, v_plot_id,
      case case_id
        when bk_can_comp_f then c_linked_cust
        when bk_pg_cases   then c_corporate
        else c_suresh
      end,
      'reserved', now() - interval '45 days', now() - interval '43 days'
    );
    update public.plots set status = 'booked' where id = v_plot_id;
    update public.bookings set status = 'booked', rate = 5600.00, discount = 15000.00, payment_plan = 'full', booked_at = now() - interval '44 days' where id = case_id;
  end loop;

  -- Reservation-only booking for Reserve -> Cancel & Release (0 paid, 0 refund)
  update public.plots set status = 'reserved' where id = pl_p_can_res;
  insert into public.bookings (id, plot_id, customer_id, status, reserved_at, reserved_until)
  values (bk_can_res, pl_p_can_res, c_minimal, 'reserved', now() - interval '10 hours', now() + interval '38 hours');

  perform set_config('app.plot_status_via', '', true);

  -- ========================================================================================================
  -- 9. EMI SCHEDULES (all colours: green, orange, yellow, red, CD-8 NULL, due today, partial, cancelled)
  -- ========================================================================================================
  perform set_config('request.jwt.claim.sub', u_accounts::text, true);

  -- 9a. Green (includes paid on time + due TODAY partial + future pending)
  perform public.rpc_create_emi_schedule(bk_emi_green, c_rajesh, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 60)::text, 'amount', '100000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today - 30)::text, 'amount', '100000.00'),
    jsonb_build_object('seq', 3, 'dueDate', v_today::text,        'amount', '100000.00'),
    jsonb_build_object('seq', 4, 'dueDate', (v_today + 30)::text, 'amount', '100000.00')
  ));

  -- 9b. Orange (1 missed, part-paid overdue!)
  perform public.rpc_create_emi_schedule(bk_emi_orange, c_anita, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 45)::text, 'amount', '80000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today - 15)::text, 'amount', '80000.00'),
    jsonb_build_object('seq', 3, 'dueDate', (v_today + 15)::text, 'amount', '80000.00'),
    jsonb_build_object('seq', 4, 'dueDate', (v_today + 45)::text, 'amount', '80000.00')
  ));

  -- 9c. Yellow (2 consecutive missed)
  perform public.rpc_create_emi_schedule(bk_emi_yellow, c_nri, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 75)::text, 'amount', '120000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today - 45)::text, 'amount', '120000.00'),
    jsonb_build_object('seq', 3, 'dueDate', (v_today - 15)::text, 'amount', '120000.00'),
    jsonb_build_object('seq', 4, 'dueDate', (v_today + 15)::text, 'amount', '120000.00')
  ));

  -- 9d. Red (Pending approval)
  perform public.rpc_create_emi_schedule(bk_emi_red_p, c_emi_defaulter, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 100)::text, 'amount', '150000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today - 70)::text,  'amount', '150000.00'),
    jsonb_build_object('seq', 3, 'dueDate', (v_today - 40)::text,  'amount', '150000.00'),
    jsonb_build_object('seq', 4, 'dueDate', (v_today - 10)::text,  'amount', '150000.00'),
    jsonb_build_object('seq', 5, 'dueDate', (v_today + 20)::text,  'amount', '150000.00')
  ));

  -- 9e. Red (Approved, unlinked - ready to open cancellation)
  perform public.rpc_create_emi_schedule(bk_emi_red_a1, c_kiran, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 95)::text, 'amount', '90000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today - 65)::text, 'amount', '90000.00'),
    jsonb_build_object('seq', 3, 'dueDate', (v_today - 35)::text, 'amount', '90000.00'),
    jsonb_build_object('seq', 4, 'dueDate', (v_today + 25)::text, 'amount', '90000.00')
  ));

  -- 9f. Red (Approved, linked to approved cancellation case)
  perform public.rpc_create_emi_schedule(bk_emi_red_a2, c_kiran, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 95)::text, 'amount', '110000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today - 65)::text, 'amount', '110000.00'),
    jsonb_build_object('seq', 3, 'dueDate', (v_today - 35)::text, 'amount', '110000.00'),
    jsonb_build_object('seq', 4, 'dueDate', (v_today + 25)::text, 'amount', '110000.00')
  ));

  -- 9g. Red (Rejected - booking stays active)
  perform public.rpc_create_emi_schedule(bk_emi_red_rej, c_kiran, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 95)::text, 'amount', '75000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today - 65)::text, 'amount', '75000.00'),
    jsonb_build_object('seq', 3, 'dueDate', (v_today - 35)::text, 'amount', '75000.00'),
    jsonb_build_object('seq', 4, 'dueDate', (v_today + 25)::text, 'amount', '75000.00')
  ));

  -- 9h. CD-8 "Needs a rule" (NULL colour: #1 missed, #2 PAID, #3 missed)
  perform public.rpc_create_emi_schedule(bk_emi_cd8, c_dup_2, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 75)::text, 'amount', '60000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today - 45)::text, 'amount', '60000.00'),
    jsonb_build_object('seq', 3, 'dueDate', (v_today - 15)::text, 'amount', '60000.00'),
    jsonb_build_object('seq', 4, 'dueDate', (v_today + 15)::text, 'amount', '60000.00')
  ));

  -- 9i. EMI schedule that will be cancelled (testing closed/paid/superseded Red)
  perform public.rpc_create_emi_schedule(bk_emi_cancel, c_kiran, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 100)::text, 'amount', '50000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today - 70)::text,  'amount', '50000.00'),
    jsonb_build_object('seq', 3, 'dueDate', (v_today - 40)::text,  'amount', '50000.00'),
    jsonb_build_object('seq', 4, 'dueDate', (v_today + 20)::text,  'amount', '50000.00')
  ));

  -- 9j. Customer's own EMI schedule (Linked Customer portal visibility)
  perform public.rpc_create_emi_schedule(bk_emi_cust, c_linked_cust, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 30)::text, 'amount', '85000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today + 10)::text, 'amount', '85000.00'),
    jsonb_build_object('seq', 3, 'dueDate', (v_today + 40)::text, 'amount', '85000.00')
  ));

  -- 9k. Investor booking EMI schedule (including gateway target instalment)
  perform public.rpc_create_emi_schedule(bk_emi_inv, c_inv_customer, jsonb_build_array(
    jsonb_build_object('seq', 1, 'dueDate', (v_today - 10)::text, 'amount', '200000.00'),
    jsonb_build_object('seq', 2, 'dueDate', (v_today + 20)::text, 'amount', '200000.00')
  ));

  -- Look up instalment IDs
  select id into ins_green_1  from public.emi_instalments where booking_id = bk_emi_green  and seq = 1;
  select id into ins_green_2  from public.emi_instalments where booking_id = bk_emi_green  and seq = 2;
  select id into ins_green_3  from public.emi_instalments where booking_id = bk_emi_green  and seq = 3;
  select id into ins_orange_1 from public.emi_instalments where booking_id = bk_emi_orange and seq = 1;
  select id into ins_orange_2 from public.emi_instalments where booking_id = bk_emi_orange and seq = 2;
  select id into ins_yellow_1 from public.emi_instalments where booking_id = bk_emi_yellow and seq = 1;
  select id into ins_cd8_2    from public.emi_instalments where booking_id = bk_emi_cd8    and seq = 2;
  select id into ins_cancel_1 from public.emi_instalments where booking_id = bk_emi_cancel and seq = 1;
  select id into ins_cancel_2 from public.emi_instalments where booking_id = bk_emi_cancel and seq = 2;
  select id into ins_cust_1   from public.emi_instalments where booking_id = bk_emi_cust   and seq = 1;
  select id into ins_pg_target from public.emi_instalments where booking_id = bk_emi_inv   and seq = 2;

  -- ========================================================================================================
  -- 10. MANUAL PAYMENTS, RECEIPTS, LEDGER & EMI ALLOCATIONS
  -- ========================================================================================================
  -- Booking-level payments (Full bookings, cancellation bookings, cash w/o ref, fractional paise)
  v_pay_res := public.rpc_record_payment(bk_full_adv, c_corporate, 500000.00, pt_token, pm_neft, 'NEFT-ADV-001', v_today - 18, '72000000-0000-4000-8000-000000000001', null);
  v_rcpt_id := (v_pay_res ->> 'receipt_id')::uuid;
  insert into public.receipt_documents (receipt_id, storage_path, size_bytes, sha256)
  values (v_rcpt_id, 'receipts/' || c_corporate || '/' || v_rcpt_id || '.pdf', 18420, repeat('1', 64));

  perform public.rpc_record_payment(bk_full_adv, c_corporate, 1250000.50, pt_full, pm_cheque, 'CHQ-992101', v_today - 10, '72000000-0000-4000-8000-000000000002', null);
  perform public.rpc_record_payment(bk_full_mid, c_dup_1,     150000.00,  pt_token, pm_cash,   null,         v_today - 12, '72000000-0000-4000-8000-000000000003', null);

  v_pay_res := public.rpc_record_payment(bk_full_cust, c_linked_cust, 450000.00, pt_down, pm_upi, 'UPI-CUST-001', v_today - 25, '72000000-0000-4000-8000-000000000004', null);
  v_rcpt_id := (v_pay_res ->> 'receipt_id')::uuid;
  insert into public.receipt_documents (receipt_id, storage_path, size_bytes, sha256)
  values (v_rcpt_id, 'receipts/' || c_linked_cust || '/' || v_rcpt_id || '.pdf', 19110, repeat('2', 64));

  perform public.rpc_record_payment(bk_rebooked, c_suresh, 225000.00, pt_part, pm_neft, 'NEFT-REB-01', v_today - 1, '72000000-0000-4000-8000-000000000005', null);

  -- EMI-allocated manual payments (on time, late, partial, multi-part)
  perform public.rpc_record_payment(bk_emi_green, c_rajesh, 100000.00, pt_emi, pm_neft, 'NEFT-GRN-01', v_today - 62, '72000000-0000-4000-8000-000000000006', ins_green_1);
  perform public.rpc_record_payment(bk_emi_green, c_rajesh, 100000.00, pt_emi, pm_upi,  'UPI-GRN-02',  v_today - 30, '72000000-0000-4000-8000-000000000007', ins_green_2);
  perform public.rpc_record_payment(bk_emi_green, c_rajesh,  50000.00, pt_emi, pm_cash, null,          v_today,      '72000000-0000-4000-8000-000000000008', ins_green_3); -- due TODAY partial

  perform public.rpc_record_payment(bk_emi_orange, c_anita, 80000.00, pt_emi, pm_neft, 'NEFT-ORG-01', v_today - 40, '72000000-0000-4000-8000-000000000009', ins_orange_1); -- paid late
  perform public.rpc_record_payment(bk_emi_orange, c_anita, 32000.00, pt_emi, pm_upi,  'UPI-ORG-02',  v_today - 10, '72000000-0000-4000-8000-000000000010', ins_orange_2); -- part-paid overdue

  perform public.rpc_record_payment(bk_emi_yellow, c_nri,  120000.00, pt_emi, pm_neft, 'NEFT-YLW-01', v_today - 76, '72000000-0000-4000-8000-000000000011', ins_yellow_1);
  perform public.rpc_record_payment(bk_emi_cd8,    c_dup_2, 60000.00, pt_emi, pm_upi,  'UPI-CD8-02',  v_today - 45, '72000000-0000-4000-8000-000000000012', ins_cd8_2);

  perform public.rpc_record_payment(bk_emi_cancel, c_kiran, 50000.00, pt_emi, pm_neft, 'NEFT-CAN-01', v_today - 102,'72000000-0000-4000-8000-000000000013', ins_cancel_1);
  perform public.rpc_record_payment(bk_emi_cancel, c_kiran, 20000.00, pt_emi, pm_cash, null,          v_today - 68, '72000000-0000-4000-8000-000000000014', ins_cancel_2); -- part-paid before cancel

  perform public.rpc_record_payment(bk_emi_cust, c_linked_cust, 85000.00, pt_emi, pm_upi, 'UPI-CUST-E1', v_today - 31, '72000000-0000-4000-8000-000000000015', ins_cust_1);

  -- Payments on cancellation & gateway test bookings
  perform public.rpc_record_payment(bk_can_await,   c_suresh,      250000.00, pt_down, pm_neft, 'NEFT-CA-01', v_today - 35, '72000000-0000-4000-8000-000000000016', null);
  perform public.rpc_record_payment(bk_can_hold,    c_suresh,       50000.00, pt_token,pm_cash, null,         v_today - 35, '72000000-0000-4000-8000-000000000017', null);
  perform public.rpc_record_payment(bk_can_appr_pg, c_suresh,      140000.00, pt_down, pm_neft, 'NEFT-CP-01', v_today - 35, '72000000-0000-4000-8000-000000000018', null);
  perform public.rpc_record_payment(bk_can_comp_0,  c_suresh,      180000.00, pt_down, pm_neft, 'NEFT-C0-01', v_today - 35, '72000000-0000-4000-8000-000000000019', null);
  perform public.rpc_record_payment(bk_can_comp_p,  c_suresh,      175000.00, pt_down, pm_cheque,'CHQ-CP-01', v_today - 35, '72000000-0000-4000-8000-000000000020', null);
  perform public.rpc_record_payment(bk_can_comp_f,  c_linked_cust, 150000.00, pt_down, pm_neft, 'NEFT-CF-01', v_today - 35, '72000000-0000-4000-8000-000000000021', null);
  perform public.rpc_record_payment(bk_pg_late,     c_suresh,      100000.00, pt_down, pm_neft, 'NEFT-PL-01', v_today - 35, '72000000-0000-4000-8000-000000000022', null);

  -- ========================================================================================================
  -- 11. DAILY EMI CHECK RUNS (historical progression -> orange -> yellow -> red + CD-8 + Red approvals)
  -- ========================================================================================================
  perform set_config('request.jwt.claim.sub', '', true);
  perform app.run_emi_daily_check(v_today - 95);
  perform app.run_emi_daily_check(v_today - 65);
  perform app.run_emi_daily_check(v_today - 35);
  perform app.run_emi_daily_check(v_today - 5);
  perform app.run_emi_daily_check(v_today);

  -- Decide Red approvals (keep bk_emi_red_p and bk_emi_cancel PENDING; approve a1 & a2; reject red_rej)
  perform set_config('request.jwt.claim.sub', u_super_admin::text, true);
  select id into red_a2_id  from public.emi_red_approvals where booking_id = bk_emi_red_a2;
  select id into red_rej_id from public.emi_red_approvals where booking_id = bk_emi_red_rej;

  perform public.rpc_decide_emi_red(
    (select id from public.emi_red_approvals where booking_id = bk_emi_red_a1),
    'approved', 'Customer requested cancellation after 3 missed EMIs.'
  );
  perform public.rpc_decide_emi_red(
    red_a2_id,
    'approved', 'Approved for cancellation & plot release.'
  );
  perform public.rpc_decide_emi_red(
    red_rej_id,
    'rejected', 'Customer committed to settle dues next week; keep plot active.'
  );

  -- ========================================================================================================
  -- 12. ONLINE PAYMENTS / GATEWAY TRANSACTIONS & WEBHOOK EVENTS (all statuses & all 6 review_reasons)
  -- ========================================================================================================
  perform set_config('request.jwt.claim.sub', u_accounts::text, true);

  -- 12a. created
  pg_created := (public.rpc_create_gateway_order(bk_pg_cases, c_corporate, 25000.00, pt_part, pm_card, '73000000-0000-4000-8000-000000000001', null) ->> 'id')::uuid;
  perform public.rpc_attach_gateway_order(pg_created, 'order_seed_created_01');

  -- 12b. pending (on bk_can_appr_pg -> blocks Cancel & Release!)
  pg_pending := (public.rpc_create_gateway_order(bk_can_appr_pg, c_suresh, 30000.00, pt_part, pm_card, '73000000-0000-4000-8000-000000000002', null) ->> 'id')::uuid;
  perform public.rpc_attach_gateway_order(pg_pending, 'order_seed_pending_02');
  perform public.rpc_gateway_note_checkout('order_seed_pending_02');

  -- 12c. failed
  pg_failed := (public.rpc_create_gateway_order(bk_pg_cases, c_corporate, 40000.00, pt_part, pm_card, '73000000-0000-4000-8000-000000000003', null) ->> 'id')::uuid;
  perform public.rpc_attach_gateway_order(pg_failed, 'order_seed_failed_03');
  perform public.rpc_apply_gateway_event('evt_seed_failed_03', 'payment.failed', 'order_seed_failed_03', null, 'failed', 4000000, 'INR', repeat('f', 64), 'webhook', null, 'PAYMENT_DECLINED');

  -- 12d. success (booking-level via webhook -> posts CRM payment + receipt + ledger!)
  pg_succ_bk := (public.rpc_create_gateway_order(bk_pg_cases, c_corporate, 100000.00, pt_down, pm_card, '73000000-0000-4000-8000-000000000004', null) ->> 'id')::uuid;
  perform public.rpc_attach_gateway_order(pg_succ_bk, 'order_seed_succ_bk_04');
  perform public.rpc_apply_gateway_event('evt_seed_succ_bk_04', 'payment.captured', 'order_seed_succ_bk_04', 'pay_seed_succ_bk_04', 'captured', 10000000, 'INR', repeat('1', 64), 'webhook', now() - interval '2 days', null);
  -- Duplicate/second capture attempt on already-posted order (audit evidence only)
  perform public.rpc_apply_gateway_event('evt_seed_succ_bk_dup', 'payment.captured', 'order_seed_succ_bk_04', 'pay_seed_succ_bk_dup', 'captured', 10000000, 'INR', repeat('2', 64), 'webhook', now() - interval '1 day', null);

  -- 12e. success (EMI instalment-level via server_fetch -> posts CRM payment + receipt + ledger + allocation!)
  pg_succ_emi := (public.rpc_create_gateway_order(bk_emi_inv, c_inv_customer, 200000.00, pt_emi, pm_card, '73000000-0000-4000-8000-000000000005', ins_pg_target) ->> 'id')::uuid;
  perform public.rpc_attach_gateway_order(pg_succ_emi, 'order_seed_succ_emi_05');
  perform public.rpc_apply_gateway_event(null, null, 'order_seed_succ_emi_05', 'pay_seed_succ_emi_05', 'captured', 20000000, 'INR', null, 'server_fetch', now() - interval '1 day', null);

  -- 12f. needs_review: amount_mismatch
  pg_rev_amt := (public.rpc_create_gateway_order(bk_pg_cases, c_corporate, 50000.00, pt_part, pm_card, '73000000-0000-4000-8000-000000000006', null) ->> 'id')::uuid;
  perform public.rpc_attach_gateway_order(pg_rev_amt, 'order_seed_rev_amt_06');
  perform public.rpc_apply_gateway_event('evt_seed_rev_amt_06', 'payment.captured', 'order_seed_rev_amt_06', 'pay_seed_rev_amt_06', 'captured', 4900000, 'INR', repeat('3', 64), 'webhook', now(), null);

  -- 12g. needs_review: currency_mismatch
  pg_rev_cur := (public.rpc_create_gateway_order(bk_pg_cases, c_corporate, 55000.00, pt_part, pm_card, '73000000-0000-4000-8000-000000000007', null) ->> 'id')::uuid;
  perform public.rpc_attach_gateway_order(pg_rev_cur, 'order_seed_rev_cur_07');
  perform public.rpc_apply_gateway_event('evt_seed_rev_cur_07', 'payment.captured', 'order_seed_rev_cur_07', 'pay_seed_rev_cur_07', 'captured', 5500000, 'USD', repeat('4', 64), 'webhook', now(), null);

  -- 12h. needs_review: instalment_not_payable (instalment paid manually after order created)
  pg_rev_inst := (public.rpc_create_gateway_order(bk_emi_green, c_rajesh, 50000.00, pt_emi, pm_card, '73000000-0000-4000-8000-000000000008', ins_green_3) ->> 'id')::uuid;
  perform public.rpc_attach_gateway_order(pg_rev_inst, 'order_seed_rev_inst_08');
  perform public.rpc_record_payment(bk_emi_green, c_rajesh, 50000.00, pt_emi, pm_cash, null, v_today, '72000000-0000-4000-8000-000000000023', ins_green_3);
  perform public.rpc_apply_gateway_event('evt_seed_rev_inst_08', 'payment.captured', 'order_seed_rev_inst_08', 'pay_seed_rev_inst_08', 'captured', 5000000, 'INR', repeat('5', 64), 'webhook', now(), null);

  -- 12i. needs_review: booking_not_eligible (late capture after booking cancelled) — order created now, webhook fired after 13f
  pg_rev_bk := (public.rpc_create_gateway_order(bk_pg_late, c_suresh, 25000.00, pt_part, pm_card, '73000000-0000-4000-8000-000000000009', null) ->> 'id')::uuid;
  perform public.rpc_attach_gateway_order(pg_rev_bk, 'order_seed_rev_bk_09');
  perform public.rpc_apply_gateway_event('evt_seed_rev_bk_fail', 'payment.failed', 'order_seed_rev_bk_09', null, 'failed', 2500000, 'INR', repeat('6', 64), 'webhook', null, 'TIMEOUT');

  -- 12j. unknown_order & ignored webhook events
  perform public.rpc_apply_gateway_event('evt_seed_unknown_10', 'payment.captured', 'order_nonexistent_99', 'pay_nonexistent_99', 'captured', 100000, 'INR', repeat('7', 64), 'webhook', now(), null);
  perform public.rpc_apply_gateway_event('evt_seed_ignored_11', 'order.paid',       'order_seed_created_01', null,                'ignored',  null,   null,  repeat('8', 64), 'webhook', null, null);

  -- ========================================================================================================
  -- 13. CANCELLATIONS & REFUND PAYMENTS (all states, origins, deduction types, refund statuses)
  -- ========================================================================================================
  perform set_config('request.jwt.claim.sub', u_super_admin::text, true);

  -- 13a. Awaiting approval (manual, booked, GST + commission + 2 govt fees + 2 other deductions)
  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_await, bk_can_await, c_suresh, pl_p_can_await, 'booked', 'manual', 'awaiting_approval',
    'Customer relocating abroad and requested cancellation.',
    250000.00, 0.00, 250000.00, 1,
    15000.00, 'Associate booking commission recovery', true, 18.0000, 15000.00, 2700.00,
    31200.00, 218800.00, null, md5('seed-case-await'), u_super_admin, '81000000-0000-4000-8000-000000000001'
  );
  insert into public.cancellation_government_fees (case_id, amount, description, reference) values
    (case_await, 5000.00, 'Stamp duty cancellation filing fee', 'CHALLAN-2026-881'),
    (case_await, 2500.00, 'Municipal mutation cancellation charge', null);
  insert into public.cancellation_other_deductions (case_id, amount, reason) values
    (case_await, 4000.00, 'Legal agreement drafting & verification charges'),
    (case_await, 2000.00, 'Administrative processing fee');

  -- 13b. On hold (deductions > paid_total -> shortfall_amount) + a previously withdrawn on_hold case on the same booking!
  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_hold_wd, bk_can_hold, c_suresh, pl_p_can_hold, 'booked', 'manual', 'on_hold',
    'Initial cancellation draft with overstated commission.',
    50000.00, 0.00, 50000.00, 1,
    60000.00, 'Overstated initial commission figure', false, null, null, 0.00,
    60000.00, null, 10000.00, md5('seed-case-hold-wd'), u_super_admin, '81000000-0000-4000-8000-000000000002'
  );
  update public.cancellation_cases
     set state = 'withdrawn', withdrawn_by = u_super_admin, withdrawn_at = now() - interval '2 days',
         withdrawn_reason = 'Commission figure entered incorrectly; re-opening corrected case.'
   where id = case_hold_wd;

  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_hold, bk_can_hold, c_suresh, pl_p_can_hold, 'booked', 'manual', 'on_hold',
    'Deductions still exceed token amount paid; awaiting customer top-up settlement.',
    50000.00, 0.00, 50000.00, 1,
    45000.00, 'Full brokerage recovery', true, 18.0000, 45000.00, 8100.00,
    58100.00, null, 8100.00, md5('seed-case-hold'), u_super_admin, '81000000-0000-4000-8000-000000000003'
  );
  insert into public.cancellation_other_deductions (case_id, amount, reason) values
    (case_hold, 5000.00, 'Documentation recovery');

  -- 13c. Approved (manual, blocked from Cancel & Release by pending PG transaction pg_pending!)
  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_appr_pg, bk_can_appr_pg, c_suresh, pl_p_can_appr_pg, 'booked', 'manual', 'awaiting_approval',
    'Mutual cancellation; blocked until in-flight gateway attempt settles.',
    140000.00, 0.00, 140000.00, 1,
    10000.00, 'Partial commission recovery', false, null, null, 0.00,
    12000.00, 128000.00, null, md5('seed-case-appr-pg'), u_super_admin, '81000000-0000-4000-8000-000000000004'
  );
  insert into public.cancellation_other_deductions (case_id, amount, reason) values
    (case_appr_pg, 2000.00, 'Processing charge');
  update public.cancellation_cases
     set state = 'approved', approved_by = u_super_admin, approved_at = now() - interval '1 day',
         approval_remark = 'Approved; wait for gateway attempt to resolve before Cancel & Release.'
   where id = case_appr_pg;

  -- 13d. Approved (origin = 'emi_red', ready for Cancel & Release)
  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, red_approval_id, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_appr_red, bk_emi_red_a2, c_kiran, pl_g_emi_red_a2, 'booked', 'emi_red', red_a2_id, 'awaiting_approval',
    'Opened from approved Red EMI case.',
    0.00, 0.00, 0.00, 0,
    0.00, null, false, null, null, 0.00,
    0.00, 0.00, null, md5('seed-case-appr-red'), u_super_admin, '81000000-0000-4000-8000-000000000005'
  );
  update public.cancellation_cases
     set state = 'approved', approved_by = u_super_admin, approved_at = now() - interval '6 hours',
         approval_remark = 'Approved for execution.'
   where id = case_appr_red;

  -- 13e. Completed cases (not_started, partially_paid, paid multi-part, 0 refund reserved, EMI cancelled)
  -- e1: completed + refund_status = 'not_started'
  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_comp_0, bk_can_comp_0, c_suresh, pl_p_can_comp_0, 'booked', 'manual', 'awaiting_approval',
    'Plot swap cancellation; refund yet to be disbursed.',
    180000.00, 0.00, 180000.00, 1,
    0.00, null, false, null, null, 0.00,
    5000.00, 175000.00, null, md5('seed-case-comp-0'), u_super_admin, '81000000-0000-4000-8000-000000000006'
  );
  insert into public.cancellation_other_deductions (case_id, amount, reason) values (case_comp_0, 5000.00, 'Re-allotment admin charge');
  update public.cancellation_cases set state = 'approved', approved_by = u_super_admin, approved_at = now() - interval '4 days', approval_remark = 'Approved for Cancel & Release.' where id = case_comp_0;
  perform public.rpc_cancel_and_release(case_comp_0);

  -- e2: completed + refund_status = 'partially_paid'
  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_comp_p, bk_can_comp_p, c_suresh, pl_p_can_comp_p, 'booked', 'manual', 'awaiting_approval',
    'Family emergency cancellation; refund in 2 tranches.',
    175000.00, 0.00, 175000.00, 1,
    12000.00, 'Standard brokerage recovery', true, 18.0000, 12000.00, 2160.00,
    15000.00, 160000.00, null, md5('seed-case-comp-p'), u_super_admin, '81000000-0000-4000-8000-000000000007'
  );
  insert into public.cancellation_other_deductions (case_id, amount, reason) values (case_comp_p, 840.00, 'Document handling fee');
  update public.cancellation_cases set state = 'approved', approved_by = u_super_admin, approved_at = now() - interval '6 days', approval_remark = 'Approved for tranche refund.' where id = case_comp_p;
  perform public.rpc_cancel_and_release(case_comp_p);

  -- e3: completed + refund_status = 'paid' (multi-part by Accounts + Super Admin, linked Customer!)
  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_comp_f, bk_can_comp_f, c_linked_cust, pl_p_can_comp_f, 'booked', 'manual', 'awaiting_approval',
    'Customer upgraded to larger plot; previous booking settled.',
    150000.00, 0.00, 150000.00, 1,
    10000.00, 'Adjusted commission', false, null, null, 0.00,
    10000.00, 140000.00, null, md5('seed-case-comp-f'), u_super_admin, '81000000-0000-4000-8000-000000000008'
  );
  update public.cancellation_cases set state = 'approved', approved_by = u_super_admin, approved_at = now() - interval '10 days', approval_remark = 'Full refund approved.' where id = case_comp_f;
  perform public.rpc_cancel_and_release(case_comp_f);

  -- e4: completed from 'reserved' (0 paid -> 0 refund -> refund_status = 'paid')
  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_comp_r, bk_can_res, c_minimal, pl_p_can_res, 'reserved', 'manual', 'awaiting_approval',
    'Reserved plot released early at customer request.',
    0.00, 0.00, 0.00, 0,
    0.00, null, false, null, null, 0.00,
    0.00, 0.00, null, md5('seed-case-comp-r'), u_super_admin, '81000000-0000-4000-8000-000000000009'
  );
  update public.cancellation_cases set state = 'approved', approved_by = u_super_admin, approved_at = now() - interval '1 day', approval_remark = 'Reservation cancelled.' where id = case_comp_r;
  perform public.rpc_cancel_and_release(case_comp_r);

  -- e5: completed on EMI booking (supersedes pending Red approval, closes unpaid instalments)
  insert into public.cancellation_cases (
    id, booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    case_comp_emi, bk_emi_cancel, c_kiran, pl_g_emi_cancel, 'booked', 'manual', 'awaiting_approval',
    'Cancelled manually while Red EMI request was pending.',
    70000.00, 0.00, 70000.00, 2,
    5000.00, 'Partial commission deduction', false, null, null, 0.00,
    5000.00, 65000.00, null, md5('seed-case-comp-emi'), u_super_admin, '81000000-0000-4000-8000-000000000010'
  );
  update public.cancellation_cases set state = 'approved', approved_by = u_super_admin, approved_at = now() - interval '1 day', approval_remark = 'Manual cancel supersedes pending Red request.' where id = case_comp_emi;
  perform public.rpc_cancel_and_release(case_comp_emi);

  -- 13f. Cancel bk_pg_late, then fire late gateway capture -> needs_review: booking_not_eligible!
  insert into public.cancellation_cases (
    booking_id, customer_id, plot_id, booking_status_at_open, origin, state, reason,
    paid_manual, paid_gateway, paid_total, paid_count,
    commission_amount, commission_reason, gst_applicable, gst_rate, gst_base_amount, gst_amount,
    total_deductions, refund_amount, shortfall_amount, input_fingerprint, initiated_by, idempotency_key
  ) values (
    bk_pg_late, c_suresh, pl_p_pg_late, 'booked', 'manual', 'awaiting_approval',
    'Cancelled before late gateway capture arrived.',
    100000.00, 0.00, 100000.00, 1,
    0.00, null, false, null, null, 0.00,
    0.00, 100000.00, null, md5('seed-case-pg-late'), u_super_admin, '81000000-0000-4000-8000-000000000011'
  ) returning id into case_id;
  update public.cancellation_cases set state = 'approved', approved_by = u_super_admin, approved_at = now() - interval '1 day', approval_remark = 'Approved.' where id = case_id;
  perform public.rpc_cancel_and_release(case_id);
  perform public.rpc_apply_gateway_event('evt_seed_rev_bk_late', 'payment.captured', 'order_seed_rev_bk_09', 'pay_seed_rev_bk_09', 'captured', 2500000, 'INR', repeat('9', 64), 'webhook', now(), null);

  -- Record Refund Payments (creates ledger DEBITs!) as both Accounts and Super Admin
  perform set_config('request.jwt.claim.sub', u_accounts::text, true);
  perform public.rpc_record_refund_payment(case_comp_p, 60000.00, v_today - 3, 'NEFT-REF-PART-1', '82000000-0000-4000-8000-000000000001');
  perform public.rpc_record_refund_payment(case_comp_f, 80000.00, v_today - 5, 'NEFT-REF-FULL-1', '82000000-0000-4000-8000-000000000002');

  perform set_config('request.jwt.claim.sub', u_super_admin::text, true);
  perform public.rpc_record_refund_payment(case_comp_f, 60000.00, v_today - 2, 'RTGS-REF-FULL-2', '82000000-0000-4000-8000-000000000003');

  -- ========================================================================================================
  -- 14. EXPLICIT AUDIT TRAIL EVENTS (ensure every allowed audit event family is represented)
  -- ========================================================================================================
  perform set_config('request.jwt.claim.sub', '', true);
  perform app.write_audit('auth.login_success',    u_super_admin, 'seed.super.admin',   'success', 'users', u_super_admin::text, null, '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('auth.login_failed',     u_warned,      'seed.user.warned',   'failure', 'users', u_warned::text,      jsonb_build_object('reason', 'bad_password', 'failed_count', 3), '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('auth.account_locked',   u_locked,      'seed.user.locked',   'success', 'users', u_locked::text,      jsonb_build_object('failed_count', 5, 'lockout_minutes', 15), '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('auth.account_unlocked', u_lock_expired,'seed.user.lockexpired','success','users',u_lock_expired::text,jsonb_build_object('reason', 'lock_expired'), '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('auth.password_changed', u_accounts,    'seed.accounts',      'success', 'users', u_accounts::text,    null, '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('auth.password_reset',   u_super_admin, 'seed.super.admin',   'success', 'users', u_must_change::text, jsonb_build_object('target_user_id', 'seed.user.mustchange'), '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('auth.logout',           u_management,  'seed.mgmt',          'success', 'users', u_management::text,  null, '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('auth.session_expired',  u_sales_admin, 'seed.sales.admin',   'success', 'users', u_sales_admin::text, jsonb_build_object('idle_minutes', 30), '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('users.deactivated',     u_super_admin, 'seed.super.admin',   'success', 'users', u_inactive_user::text, jsonb_build_object('target_user_id', 'seed.user.inactive'), '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('customer_documents.accessed', u_sales_admin, 'seed.sales.admin', 'success', 'customer_documents', '51000000-0000-4000-8000-000000000001', jsonb_build_object('customer_id', c_linked_cust), '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('receipts.accessed',     u_accounts,    'seed.accounts',      'success', 'receipts', (select id::text from public.receipts order by receipt_seq limit 1), null, '127.0.0.1'::inet, 'Seed/1.0');
  perform app.write_audit('pg.rechecked',          u_accounts,    'seed.accounts',      'success', 'pg_transactions', pg_pending::text, jsonb_build_object('result', 'pending'), '127.0.0.1'::inet, 'Seed/1.0');
end $$;
