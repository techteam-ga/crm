-- Supabase's service_role is server-only and bypasses RLS. Explicitly restore
-- the table privileges expected by server-side application services on hosted DBs.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Audit history remains append-only, including for service_role.
revoke update, delete, truncate on public.audit_logs from service_role;
