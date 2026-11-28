-- Notifications: per-user archive (hide a notification without deleting it). Only read_at and archived_at may ever change.
alter table public.notifications add column archived_at timestamptz;
create index notifications_active_idx on public.notifications (user_id, created_at desc, id) where archived_at is null;

create or replace function app.notifications_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then return old; end if;
  if (to_jsonb(new) - 'read_at' - 'archived_at') is distinct from (to_jsonb(old) - 'read_at' - 'archived_at') then
    raise exception 'SIGNATURE_INVALID: a notification cannot be edited' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- archive / restore one of the caller's own notifications (archiving also marks it read)
create function public.rpc_archive_notification(p_id uuid, p_archive boolean default true) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  if auth.uid() is null or not app.has_permission('notifications', 'view') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to use notifications' using errcode = '42501';
  end if;
  update public.notifications
     set archived_at = case when p_archive then coalesce(archived_at, now()) else null end,
         read_at = case when p_archive then coalesce(read_at, now()) else read_at end
   where id = p_id and user_id = auth.uid();
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'SIGNATURE_NOT_FOUND: notification not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', p_id, 'archived', p_archive);
end;
$$;
revoke all on function public.rpc_archive_notification(uuid, boolean) from public;
grant execute on function public.rpc_archive_notification(uuid, boolean) to authenticated;
