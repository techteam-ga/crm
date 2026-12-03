-- Explicit service_role privileges required by server-side auth/session operations.
-- Hosted projects may not retain Supabase's default service_role table grants.
grant select on public.settings to service_role;
grant insert on public.audit_logs to service_role;
