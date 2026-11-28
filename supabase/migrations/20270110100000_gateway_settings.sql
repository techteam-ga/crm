-- SIGNATURE · Week 3 / PGW-006 foundation — Settings > Payment Gateway (FR-PGW-006, FR-SET-007, P39).
-- Lets an authorised administrator turn the gateway ON / OFF and choose test / live. The two persisted values stay exactly where they already are:
--   public.settings 'payments.gateway_enabled' and 'payments.gateway_mode'  (no new configuration system, no new settings rows).
-- NO credentials are entered, stored or shown anywhere: keys live only in server environment variables (SEC-07, CD-15 recommendation).
-- Additive only. No existing booking, payment, ledger entry, receipt, EMI, gateway, expense, cancellation or refund row is touched.
--
-- Reference data added (justified): ONE permission module row 'settings_gateway' (view / edit). No role is granted it: by default only the
-- Super Admin (implicit) can open the page or change the values, exactly like every other Settings & Masters item (Table 9).
-- Why a NEW narrow module and not 'settings_security': that module governs sign-in security (FR-AUT-005 / 006). Reusing it would silently let a
-- role delegated login-lockout editing also switch money collection on (and the reverse). 'online_payments' is the Online Payments LIST module and
-- grants no editing at all. A dedicated view / edit pair is the least privilege that fits.

insert into public.permission_modules (key, label, sort_order, released, srs_refs)
values ('settings_gateway', 'Settings - Payment Gateway', 245, true, 'FR-PGW-006, FR-SET-007; P39 (Settings & Masters: Super Admin by default)')
on conflict (key) do nothing;

-- ---- read: ONLY the two flags (never any other setting) ---------------------------------------------------------------------------
-- The `settings` table is readable only by holders of the users / roles / security settings permissions, so the Online Payments screen (Accounts,
-- Management, Sales Admin) could never read the flags and always showed "Disabled". This function returns just the two values to anyone who may
-- legitimately see the gateway status: the Settings page (settings_gateway view) or the Online Payments screen (online_payments view).
create function public.rpc_gateway_settings() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_en jsonb; v_mode jsonb;
begin
  if auth.uid() is null or not (app.has_permission('settings_gateway', 'view') or app.has_permission('online_payments', 'view')) then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to view the payment gateway settings' using errcode = '42501';
  end if;
  select s.value into v_en from public.settings s where s.key = 'payments.gateway_enabled';
  select s.value into v_mode from public.settings s where s.key = 'payments.gateway_mode';
  return jsonb_build_object('enabled', coalesce(v_en = 'true'::jsonb, false), 'mode', case when v_mode = '"live"'::jsonb then 'live' else 'test' end);
end;
$$;
revoke all on function public.rpc_gateway_settings() from public;
grant execute on function public.rpc_gateway_settings() to authenticated;

-- ---- write: the only path (the table has no write privilege for end users) ----------------------------------------------------------------
-- The database cannot see server environment variables, so p_live_configuration_present is the SERVER's assertion that the real-gateway
-- configuration exists. Enabling the gateway in LIVE mode without it is refused here as well as in the API. (An authorised administrator who calls
-- this function directly could still assert it; that is a deliberate act by someone who already holds the permission, not an accident.)
-- Audit: the existing settings row trigger records the actor, the setting key and the old / new value, and writes nothing for a no-op update.
create function public.rpc_update_gateway_settings(p_enabled boolean, p_mode text, p_live_configuration_present boolean default false)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_old_en jsonb; v_old_mode jsonb; v_changed boolean := false;
begin
  if auth.uid() is null or not app.has_permission('settings_gateway', 'edit') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to change the payment gateway settings' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'SIGNATURE_INVALID: choose whether the gateway is enabled' using errcode = '22023';
  end if;
  if p_mode is null or p_mode not in ('test', 'live') then
    raise exception 'SIGNATURE_INVALID: the mode must be test or live' using errcode = '22023';
  end if;
  if p_enabled and p_mode = 'live' and not coalesce(p_live_configuration_present, false) then
    raise exception 'SIGNATURE_CONFLICT: the gateway cannot be enabled in live mode until its live configuration is present on the server' using errcode = '55000';
  end if;

  select s.value into v_old_en from public.settings s where s.key = 'payments.gateway_enabled' for update;
  select s.value into v_old_mode from public.settings s where s.key = 'payments.gateway_mode' for update;
  if v_old_en is null or v_old_mode is null then
    raise exception 'SIGNATURE_INVALID: the gateway settings are missing' using errcode = '22023';
  end if;
  if v_old_en is distinct from to_jsonb(p_enabled) then
    update public.settings set value = to_jsonb(p_enabled) where key = 'payments.gateway_enabled';
    v_changed := true;
  end if;
  if v_old_mode is distinct from to_jsonb(p_mode) then
    update public.settings set value = to_jsonb(p_mode) where key = 'payments.gateway_mode';
    v_changed := true;
  end if;
  return jsonb_build_object('enabled', p_enabled, 'mode', p_mode, 'changed', v_changed);
end;
$$;
revoke all on function public.rpc_update_gateway_settings(boolean, text, boolean) from public;
grant execute on function public.rpc_update_gateway_settings(boolean, text, boolean) to authenticated;
