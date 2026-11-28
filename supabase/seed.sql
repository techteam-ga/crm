-- SIGNATURE · Week 1 reference seed. IDEMPOTENT (safe to run repeatedly; never overwrites edits).
-- Contains ONLY values stated in the SRS v1.2. No credentials, no users (see scripts/bootstrap-super-admin.ts).
-- Local: runs automatically on `supabase db reset`. Hosted environments: apply deliberately (see supabase/README.md);
-- `supabase db push` does NOT run seed files.

-- ===== Permission modules (SRS Table 9 rows; Settings & Masters split per approved D-4) ==============
insert into public.permission_modules (key, label, sort_order, released, srs_refs) values
  ('plots',              'Plot Inventory & Layout',   10, true,  'FR-PLT-001..007; Table 9 (covers Projects and Plots)'),
  ('bookings',           'Bookings & Sales',          20, true,  'FR-BKG-001..007; Table 9'),
  ('customers',          'Customer CRM',              30, true,  'FR-CRM-001..005; Table 9 (customers, nominees, KYC documents)'),
  ('accounts',           'Accounts / Money Receipts', 40, true,  'FR-ACC-001..008; Table 9'),
  ('expenses',           'Project Expenses',          45, true,  'FR-ACC-001; Table 14 P32 (no Table 9 row: provisional grants, CD-16d)'),
  ('emi',                'EMI Tracking',              50, true,  'FR-EMI-001..007; Table 9'),
  ('associates',         'Associates & Team',         60, true,  'FR-ASC-001..007; Table 9'),
  ('commission_payout',  'Commission & Payout',       70, false, 'FR-COM-*, FR-PAY-*; Table 9'),
  ('career',             'Career & Promotion',        80, false, 'FR-CAR-001..008; Table 9'),
  ('investors',          'Investor Management',       90, false, 'FR-INV-001..011; Table 9'),
  ('reports',            'Reports & Dashboard',      100, true,  'FR-RPT-001..005; Table 9'),
  ('online_payments',    'Online Payments',          110, true,  'FR-PGW-001..008; Table 9'),
  ('notifications',      'Notifications',            120, true,  'FR-NOT-001..005; Table 9'),
  ('masters',            'Masters',                  200, true,  'FR-SET-008; Table 9 (Settings & Masters)'),
  ('settings_roles',     'Settings - Roles & Permissions', 210, true, 'FR-ROL-001..005, FR-SET-005; Table 9 (Settings & Masters)'),
  ('settings_users',     'Settings - Users',         220, true,  'FR-ROL-005, FR-AUT-001..006, FR-SET-005; Table 9 (Settings & Masters)'),
  ('settings_audit_log', 'Settings - Audit Log',     230, true,  'FR-AUT-007; Table 9 (Settings & Masters)'),
  ('settings_security',  'Settings - Security',      240, true,  'FR-AUT-005, FR-AUT-006; Table 10; Table 9 (Settings & Masters)'),
  ('settings_gateway',   'Settings - Payment Gateway', 245, true, 'FR-PGW-006, FR-SET-007; P39 (Settings & Masters: Super Admin by default)'),
  ('settings_penalty',   'Settings - Late Penalty',  246, true,  'FR-ACC-005, FR-SET-004; P39 (Settings: Super Admin by default)')
on conflict (key) do nothing;

-- ===== Special actions (SRS Table 9 non-CRUD cells; FR-NOT-005; API §14 "Who") =======================
insert into public.permission_actions (key, module_key, label, srs_refs) values
  ('emi_red.approve',    'emi',               'Approve / reject Red EMI plot release', 'FR-EMI-004, 006, 007'),
  ('payout.verify',      'commission_payout', 'Verify payout',                         'FR-PAY-001; Table 9 (Accounts: Verify / Approve)'),
  ('payout.approve',     'commission_payout', 'Approve payout',                        'FR-PAY-001; Table 9 (Management: Approve)'),
  ('promotion.approve',  'career',            'Approve ZBM / EBP / CBP promotion',     'FR-CAR-007, FR-NOT-005; API (Management)'),
  ('investment.verify',  'investors',         'Mark investor payment Received & Verified', 'FR-INV-011; API (Accounts / Super Admin)'),
  ('payout.generate',    'commission_payout', 'Generate payouts from unpaid commission', 'FR-PAY-001; PLACEHOLDER (Q-W4-39)'),
  ('payout.pay',         'commission_payout', 'Mark payout Payable / Paid',               'FR-PAY-001; PLACEHOLDER (Q-W4-40,41)'),
  ('report.financial',   'reports',           'View / export Collection, Outstanding and Accounts reports', 'FR-RPT-001, 002; Table 9 (Accounts reports); PLACEHOLDER'),
  ('report.payout',      'reports',           'View / export the Payout report',       'FR-RPT-001, 002; PLACEHOLDER'),
  ('report.sales',       'reports',           'View / export the Sales and Inventory report', 'FR-RPT-001, 002; Table 9 (Sales / inventory); PLACEHOLDER'),
  ('payment.reconcile',  'online_payments',   'Reconcile online payments',             'FR-PGW-005; Table 9 (Accounts: View + reconcile)'),
  ('cancellation.record_refund', 'accounts',    'Record refund payment',                 'Client decision Q2 (Super Admin and Accounts); refund recording after Cancel & Release'),
  ('payment.reverse',    'accounts',          'Reverse a recorded payment',            'SEC-13, CD-11; PLACEHOLDER grant: Accounts (client to confirm)')
on conflict (key) do nothing;

-- ===== Roles (SRS §3.3, §6). Super Admin is the protected system role (D-3). =========================
insert into public.roles (name, description, panel, is_system) values
  ('Super Admin',      'Full access. Protected system role.',                     'admin',    true),
  ('Management',       'Management role (SRS Table 5 / 9).',                      'admin',    false),
  ('Accounts',         'Accounts role (SRS Table 5 / 9).',                        'admin',    false),
  ('Sales Admin',      'Sales Admin / CRM role (SRS Table 5 / 9).',               'admin',    false),
  ('Property Advisor', 'Associate who shows and books plots (SRS Table 5 / 9).',  'advisor',  false),
  ('Customer',         'Customer portal user (SRS Table 5 / 9).',                 'customer', false),
  ('Investor',         'Investor portal user (SRS Table 5 / 9).',                 'investor', false)
on conflict (name) do nothing;

-- ===== Default role permissions = SRS Table 9 ("Derived; editable by Super Admin") ===================
-- Super Admin has implicit full access (roles.is_system) and NO stored rows.
-- Mapping rules: View -> view only; Full -> view/add/edit/delete; No -> no row; "Own" -> view, scope own;
-- "Self + downline" -> view, scope self_downline; "Create + own" -> view+add, scope own.
-- Table 9 cells that cannot be expressed as View/Add/Edit/Delete without guessing are deliberately NOT
-- seeded (least privilege; Super Admin configures them when the module ships):
--   Reports for Accounts ("Accounts reports"), Sales Admin ("Sales / inventory"), Advisor ("Own / team"),
--   Investor ("Own"); Customer "Pay own dues" and Investor "Pay own investment (Open)" for Online Payments;
--   Investor Bookings "If permitted" (granted by Super Admin per FR-INV-008).
-- Settings & Masters rows: "No" for every non-Super-Admin role -> nothing seeded.
insert into public.role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope)
select r.id, v.module_key, v.v, v.a, v.e, v.d, v.scope
from (values
  -- Management
  ('Management','plots',true,false,false,false,'all'), ('Management','bookings',true,false,false,false,'all'),
  ('Management','customers',true,false,false,false,'all'), ('Management','accounts',true,false,false,false,'all'),
  ('Management','emi',true,false,false,false,'all'), ('Management','associates',true,false,false,false,'all'),
  ('Management','commission_payout',true,false,false,false,'all'), ('Management','career',true,false,false,false,'all'),
  ('Management','investors',true,false,false,false,'all'), ('Management','reports',true,true,true,true,'all'),
  ('Management','online_payments',true,false,false,false,'all'), ('Management','notifications',true,false,false,false,'own'),
  ('Management','expenses',true,false,false,false,'all'),
  -- Accounts
  ('Accounts','plots',true,false,false,false,'all'), ('Accounts','bookings',true,false,false,false,'all'),
  ('Accounts','customers',true,false,false,false,'all'), ('Accounts','accounts',true,true,true,true,'all'),
  ('Accounts','emi',true,true,true,true,'all'), ('Accounts','commission_payout',true,false,false,false,'all'),
  ('Accounts','online_payments',true,false,false,false,'all'), ('Accounts','notifications',true,false,false,false,'own'),
  ('Accounts','expenses',true,true,true,false,'all'),
  ('Accounts','reports',true,false,false,false,'all'), ('Sales Admin','reports',true,false,false,false,'all'),
  -- Sales Admin
  ('Sales Admin','plots',true,true,true,true,'all'), ('Sales Admin','bookings',true,true,true,true,'all'),
  ('Sales Admin','customers',true,true,true,true,'all'), ('Sales Admin','accounts',true,false,false,false,'all'),
  ('Sales Admin','emi',true,false,false,false,'all'), ('Sales Admin','associates',true,false,false,false,'all'),
  ('Sales Admin','online_payments',true,false,false,false,'all'), ('Sales Admin','notifications',true,false,false,false,'own'),
  -- Property Advisor
  ('Property Advisor','plots',true,false,false,false,'all'), ('Property Advisor','bookings',true,true,false,false,'own'),
  ('Property Advisor','customers',true,true,false,false,'own'), ('Property Advisor','emi',true,false,false,false,'own'),
  ('Property Advisor','accounts',true,false,false,false,'own'),   -- Finance Phase 4 (G13): read-only own payments / receipts (bookings I sold); PLACEHOLDER CD-21
  ('Property Advisor','associates',true,false,false,false,'self_downline'),
  ('Property Advisor','commission_payout',true,false,false,false,'own'),
  ('Property Advisor','career',true,false,false,false,'self_downline'),
  ('Property Advisor','investors',true,false,false,false,'own'), ('Property Advisor','notifications',true,false,false,false,'own'),
  -- Customer
  ('Customer','bookings',true,false,false,false,'own'), ('Customer','customers',true,false,false,false,'own'),
  ('Customer','accounts',true,false,false,false,'own'), ('Customer','emi',true,false,false,false,'own'),
  ('Customer','online_payments',true,true,false,false,'own'),   -- Finance Phase 4 (G12): Pay Now for own dues; PLACEHOLDER default, client to confirm
  ('Customer','notifications',true,false,false,false,'own'),
  -- Investor
  ('Investor','plots',true,false,false,false,'all'), ('Investor','investors',true,false,false,false,'own'),
  ('Investor','notifications',true,false,false,false,'own')
) as v(role_name, module_key, v, a, e, d, scope)
join public.roles r on r.name = v.role_name
on conflict (role_id, module_key) do nothing;

insert into public.role_action_grants (role_id, action_key)
select r.id, v.action_key
from (values
  ('Management','payout.approve'), ('Management','promotion.approve'),
  ('Accounts','payout.verify'), ('Accounts','payout.approve'), ('Accounts','payment.reconcile'),
  ('Accounts','cancellation.record_refund'), ('Accounts','payout.generate'), ('Accounts','payout.pay'),
  ('Accounts','payment.reverse'),
  ('Management','report.financial'), ('Management','report.payout'), ('Management','report.sales'),
  ('Accounts','report.financial'), ('Accounts','report.payout'), ('Sales Admin','report.sales')
) as v(role_name, action_key)
join public.roles r on r.name = v.role_name
on conflict (role_id, action_key) do nothing;

-- ===== Ranks (SRS Table 7). Names/order only; % / targets / review periods intentionally NULL. =======
insert into public.ranks (level, code, name) values
  (1, 'PA',  'Property Advisor'),
  (2, 'SPA', 'Senior Property Advisor'),
  (3, 'TM',  'Team Manager'),
  (4, 'AGM', 'Area Growth Manager'),
  (5, 'BM',  'Business Manager'),
  (6, 'RBM', 'Regional Business Manager'),
  (7, 'ZBM', 'Zonal Business Manager'),
  (8, 'EBP', 'Executive Business Partner'),
  (9, 'CBP', 'Crown Business Partner')
on conflict (level) do nothing;

-- ===== Masters (FR-SET-008) ===========================================================================
insert into public.master_types (key, label) values
  ('payment_mode',    'Payment Modes'),
  ('payment_type',    'Payment Types'),
  ('customer_source', 'Customer Sources'),
  ('document_type',   'Document Types'),
  ('expense_head',    'Expense Heads')
on conflict (key) do nothing;

-- Customer sources: the five values listed in FR-CRM-005. payment_mode, payment_type and
-- document_type are intentionally EMPTY — the SRS gives no values (Week-1 item W1-04).
insert into public.master_items (master_type, label, sort_order) values
  ('customer_source', 'Direct Inquiry',   1),
  ('customer_source', 'Website',          2),
  ('customer_source', 'Channel Partner',  3),
  ('customer_source', 'Reference',        4),
  ('customer_source', 'Other',            5)
on conflict (master_type, lower(label)) do nothing;

-- ===== Settings (Week-1 authentication behaviour; SRS Table 10) =======================================
insert into public.settings (key, value, category, description, is_placeholder) values
  ('security.session_timeout_minutes', '30'::jsonb, 'security',
   'Auto-logout after this many minutes of inactivity. SRS Table 10 (Proposed, configurable) - awaiting client confirmation.', false),
  ('security.max_failed_logins', '5'::jsonb, 'security',
   'Failed logins before a temporary lock. SRS Table 10 (Proposed, configurable) - awaiting client confirmation.', false),
  ('security.lockout_minutes', '15'::jsonb, 'security',
   'TEMPORARY DEVELOPMENT DEFAULT. The SRS gives no lock duration (FR-AUT-006) - AWAITING CLIENT CONFIRMATION (W1-01). Not a business rule.', true),
  ('security.password_min_length', '8'::jsonb, 'security',
   'Minimum password length (letters and numbers required). SRS Table 10 (Proposed).', false)
on conflict (key) do nothing;
