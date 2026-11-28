-- SIGNATURE · Finance BRD alignment, Phase 4 (G13): advisor OWN-scope finance (payments, ledger, receipts, EMI).
-- Refs: BRD §6 / FR-ROL-003 (Advisor: own + downline), §8.2 (Advisor menu: My Payments), FR-CPT-001..004 (Customer: own), CD-21 (Advisor "own" definition).
--
-- Until now accounts / emi scope 'own' meant ONLY "the customer record linked to my own login" (the Customer portal); every other scope failed closed,
-- so an Advisor saw no finance rows at all. The sales-attribution migration (20270207100000) gave bookings a SELLING associate. This migration makes the
-- finance read scope follow it:
--   'all'            -> every row (unchanged)
--   'own'            -> the customer record linked to my login (Customer portal, unchanged) OR a booking I SOLD (bookings.associate_id = my associate)
--   'self_downline'  -> the above OR a booking sold by someone in my downline (existing associate_closure; no downline = self only)
--   anything else    -> nothing (fail closed). An unlinked advisor (no associate) matches nothing.
-- PLACEHOLDER (CD-21, client to confirm): "own" for an Advisor = bookings attributed to him as the selling associate (NOT bookings he merely created).
-- The scope is evaluated PER BOOKING (a customer's other bookings sold by another advisor stay hidden). Read-only: no write path changes.

-- ---- booking-level helper (the new rule) -------------------------------------------------------------------------------------------------------------
create function app.booking_in_finance_scope(p_module text, p_customer_id uuid, p_booking_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope(p_module)
    when 'all' then true
    when 'own' then
      exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
      or exists (select 1 from public.bookings b
                 where b.id = p_booking_id and b.associate_id is not null and b.associate_id = app.current_associate_id())
    when 'self_downline' then
      exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
      or exists (select 1 from public.bookings b where b.id = p_booking_id and app.associate_in_downline(b.associate_id))
    else false
  end
$$;

-- ---- customer-level helpers (kept for every caller that has only a customer id): 'own'/'self_downline' now include customers of bookings I sold ---------
create or replace function app.customer_in_accounts_scope(p_customer_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('accounts')
    when 'all' then true
    when 'own' then
      exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
      or exists (select 1 from public.bookings b where b.customer_id = p_customer_id and b.associate_id is not null
                 and b.associate_id = app.current_associate_id())
    when 'self_downline' then
      exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
      or exists (select 1 from public.bookings b where b.customer_id = p_customer_id and app.associate_in_downline(b.associate_id))
    else false
  end
$$;

create or replace function app.customer_in_emi_scope(p_customer_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case app.data_scope('emi')
    when 'all' then true
    when 'own' then
      exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
      or exists (select 1 from public.bookings b where b.customer_id = p_customer_id and b.associate_id is not null
                 and b.associate_id = app.current_associate_id())
    when 'self_downline' then
      exists (select 1 from public.customers c where c.id = p_customer_id and c.user_id = auth.uid())
      or exists (select 1 from public.bookings b where b.customer_id = p_customer_id and app.associate_in_downline(b.associate_id))
    else false
  end
$$;

-- ---- policies: evaluated per booking ------------------------------------------------------------------------------------------------------------------
drop policy payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated
  using (app.has_permission('accounts', 'view') and app.booking_in_finance_scope('accounts', customer_id, booking_id));
drop policy ledger_entries_select on public.ledger_entries;
create policy ledger_entries_select on public.ledger_entries for select to authenticated
  using (app.has_permission('accounts', 'view') and app.booking_in_finance_scope('accounts', customer_id, booking_id));
drop policy receipts_select on public.receipts;
create policy receipts_select on public.receipts for select to authenticated
  using (app.has_permission('accounts', 'view') and app.booking_in_finance_scope('accounts', customer_id, booking_id));

drop policy emi_instalments_select on public.emi_instalments;
create policy emi_instalments_select on public.emi_instalments for select to authenticated
  using (app.has_permission('emi', 'view') and app.booking_in_finance_scope('emi', customer_id, booking_id));
drop policy emi_allocations_select on public.emi_allocations;
create policy emi_allocations_select on public.emi_allocations for select to authenticated
  using (app.has_permission('emi', 'view') and app.booking_in_finance_scope('emi', customer_id, booking_id));
drop policy emi_red_approvals_select on public.emi_red_approvals;
create policy emi_red_approvals_select on public.emi_red_approvals for select to authenticated
  using (app.has_permission('emi', 'view') and app.booking_in_finance_scope('emi', customer_id, booking_id));

-- ---- default permissions (editable by the Super Admin): Property Advisor reads own payments / receipts (accounts view, scope own). EMI own already exists.
-- Investors keep no finance access (no row is added for them).
insert into public.role_permissions (role_id, module_key, can_view, can_add, can_edit, can_delete, data_scope)
select r.id, 'accounts', true, false, false, false, 'own'
  from public.roles r where r.name = 'Property Advisor' and not r.is_system
on conflict (role_id, module_key) do nothing;

revoke all on function app.booking_in_finance_scope(text, uuid, uuid) from public;
grant execute on function app.booking_in_finance_scope(text, uuid, uuid) to authenticated, service_role;
