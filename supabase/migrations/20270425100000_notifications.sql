-- SIGNATURE · Finance Phase 3 / G11 — NOTIFICATIONS (BRD P35, FR-NOT-001..005, FR-EMI-003, API GET /notifications · POST /notifications/{id}/read · /read-all).
-- One in-app inbox per user. A user reads and marks read ONLY their own rows (RLS + the two RPCs). Rows are created by database triggers INSIDE the transaction
-- of the event that causes them, so a rolled-back event leaves no notification and no code path can forget to emit one.
--
-- EVENTS (PLACEHOLDER recipient rules – client to confirm; BRD lists the notification scope as Open in P35):
--   payment_received      payment recorded (manual or gateway)              -> the customer (login linked to the customer record)
--   emi_missed            the daily check moved a booking to Orange / Yellow / Red -> the customer + the associate who brought the customer
--                         (customers.associate_id) + the selling associate (bookings.associate_id)
--   red_emi_approval      a Red EMI approval request was created             -> every user holding the action emi_red.approve (and the Super Admin)
--   plot_decision         a Red EMI request was approved (release authorised) / rejected (plot kept) -> approvers + the two associates
--   plot_released         a cancellation was completed (plot released)       -> the customer + the two associates
--   online_payment_failed a gateway transaction failed                       -> the customer + the person who started it
--   payout_status         a payout changed stage                             -> the associate's login
-- pg_cron stays OFF (see docs/PG_CRON_ACTIVATION_NOTE.md): the EMI-missed events fire whenever the daily check runs (manually or once scheduled).
-- Nothing existing is modified. The module 'notifications' becomes released; every role already holds "view, own" for it (seed.sql).

update public.permission_modules set released = true where key = 'notifications';

create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users (id) on delete cascade,   -- the recipient
  kind         text not null check (kind ~ '^[a-z][a-z_]*$'),
  title        text not null check (length(title) between 1 and 160),
  body         text check (body is null or length(body) <= 500),
  entity_type  text,
  entity_id    uuid,
  link         text check (link is null or (link ~ '^/[A-Za-z0-9/_\-?=&.]*$' and length(link) <= 200)),   -- an in-app path, never a URL
  dedupe_key   text,                                                              -- one notification per (user, event)
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);
create unique index notifications_dedupe_idx on public.notifications (user_id, dedupe_key) where dedupe_key is not null;
create index notifications_user_idx on public.notifications (user_id, created_at desc, id);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- nothing but read_at may ever change (defence in depth for every writer); rows are removed only when the user is
create function app.notifications_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then return old; end if;
  if (to_jsonb(new) - 'read_at') is distinct from (to_jsonb(old) - 'read_at') then
    raise exception 'SIGNATURE_INVALID: a notification cannot be edited' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger notifications_guard before update on public.notifications for each row execute function app.notifications_guard();

-- ---- internal emitter (not callable by end users) ----------------------------------------------------------------------------------------------
create function app.notify(p_user_id uuid, p_kind text, p_title text, p_body text, p_entity_type text, p_entity_id uuid, p_link text, p_dedupe text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_user_id is null then return; end if;
  if not exists (select 1 from public.users u where u.id = p_user_id and u.status = 'active') then return; end if;
  insert into public.notifications (user_id, kind, title, body, entity_type, entity_id, link, dedupe_key)
  values (p_user_id, p_kind, left(p_title, 160), left(p_body, 500), p_entity_type, p_entity_id, p_link, p_dedupe)
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
end;
$$;
revoke all on function app.notify(uuid, text, text, text, text, uuid, text, text) from public;

-- the logins of the people attached to a customer / booking: the customer, the introducing associate, the selling associate
create function app.notification_parties(p_customer_id uuid, p_booking_id uuid) returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select distinct u from (
    select c.user_id as u from public.customers c where c.id = p_customer_id
    union all select a.user_id from public.customers c join public.associates a on a.id = c.associate_id where c.id = p_customer_id
    union all select a.user_id from public.bookings b join public.associates a on a.id = b.associate_id where b.id = p_booking_id
  ) x where u is not null
$$;
revoke all on function app.notification_parties(uuid, uuid) from public;

create function app.notification_approvers() returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select u.id from public.users u join public.roles r on r.id = u.role_id
  where u.status = 'active' and (r.is_system or exists (select 1 from public.role_action_grants g where g.role_id = r.id and g.action_key = 'emi_red.approve'))
$$;
revoke all on function app.notification_approvers() from public;

-- ---- emitters ------------------------------------------------------------------------------------------------------------------------------------
create function app.notify_payment_received() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid;
begin
  select c.user_id into v_user from public.customers c where c.id = new.customer_id;
  perform app.notify(v_user, 'payment_received', 'Payment received',
    'A payment of INR ' || to_char(new.amount, 'FM999G999G999G990D00') || ' was recorded on ' || to_char(new.payment_date, 'DD Mon YYYY') || '.',
    'payments', new.id, '/payments/' || new.id, 'payment_received:' || new.id);
  return null;
end;
$$;
create trigger payments_notify after insert on public.payments for each row execute function app.notify_payment_received();

create function app.notify_emi_missed() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_customer uuid; r uuid;
begin
  if new.colour is null or new.colour = 'green' or new.missed_total < 1 then return null; end if;
  select b.customer_id into v_customer from public.bookings b where b.id = new.booking_id;
  for r in select * from app.notification_parties(v_customer, new.booking_id) loop
    perform app.notify(r, 'emi_missed', 'EMI payment missed',
      new.missed_total || ' instalment(s) are overdue on this booking (status ' || new.colour || ').',
      'bookings', new.booking_id, '/bookings/' || new.booking_id, 'emi_missed:' || new.id);
  end loop;
  return null;
end;
$$;
create trigger emi_status_history_notify after insert on public.emi_status_history for each row execute function app.notify_emi_missed();

create function app.notify_red_request() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare r uuid;
begin
  if tg_op = 'INSERT' then
    for r in select * from app.notification_approvers() loop
      perform app.notify(r, 'red_emi_approval', 'Red EMI approval needed',
        'A booking reached 3 consecutive missed EMIs and needs a decision.', 'emi_red_approvals', new.id, '/emi/red-approvals',
        'red_emi_approval:' || new.id);
    end loop;
  elsif new.decision is distinct from old.decision and new.decision in ('approved', 'rejected') then
    for r in select * from app.notification_approvers() union select * from app.notification_parties(new.customer_id, new.booking_id) loop
      perform app.notify(r, 'plot_decision',
        case new.decision when 'approved' then 'Red EMI: plot release authorised' else 'Red EMI: plot kept' end,
        case new.decision when 'approved' then 'The Red EMI request was approved; the plot may now be released through cancellation.'
                          else 'The Red EMI request was rejected; the booking and its plot are kept.' end,
        'emi_red_approvals', new.id, '/bookings/' || new.booking_id, 'plot_decision:' || new.id || ':' || r);
    end loop;
  end if;
  return null;
end;
$$;
create trigger emi_red_notify after insert or update on public.emi_red_approvals for each row execute function app.notify_red_request();

create function app.notify_plot_released() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare r uuid;
begin
  if new.state = 'completed' and old.state is distinct from 'completed' then
    for r in select * from app.notification_parties(new.customer_id, new.booking_id) loop
      perform app.notify(r, 'plot_released', 'Plot released',
        'The booking was cancelled and its plot has been released.', 'cancellation_cases', new.id, '/cancellations/' || new.id,
        'plot_released:' || new.id || ':' || r);
    end loop;
  end if;
  return null;
end;
$$;
create trigger cancellation_cases_notify after update on public.cancellation_cases for each row execute function app.notify_plot_released();

create function app.notify_online_failed() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_cust uuid; r uuid;
begin
  if new.status = 'failed' and old.status is distinct from 'failed' then
    select c.user_id into v_cust from public.customers c where c.id = new.customer_id;
    for r in select distinct u from (select v_cust as u union all select new.created_by) x where u is not null loop
      perform app.notify(r, 'online_payment_failed', 'Online payment failed',
        'An online payment attempt did not complete. No money was recorded.', 'pg_transactions', new.id, '/online-payments/' || new.id,
        'online_payment_failed:' || new.id || ':' || r);
    end loop;
  end if;
  return null;
end;
$$;
create trigger pg_transactions_notify after update on public.pg_transactions for each row execute function app.notify_online_failed();

create function app.notify_payout_status() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid;
begin
  if new.status is distinct from old.status then
    select a.user_id into v_user from public.associates a where a.id = new.associate_id;
    perform app.notify(v_user, 'payout_status', 'Payout ' || new.status, 'Your payout moved from ' || old.status || ' to ' || new.status || '.',
      'payouts', new.id, '/payouts/' || new.id, 'payout_status:' || new.id || ':' || new.status);
  end if;
  return null;
end;
$$;
create trigger payouts_notify after update on public.payouts for each row execute function app.notify_payout_status();

-- ---- read-state RPCs (the ONLY write path for end users) ---------------------------------------------------------------------------------------------
create function public.rpc_mark_notification_read(p_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  if auth.uid() is null or not app.has_permission('notifications', 'view') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to use notifications' using errcode = '42501';
  end if;
  update public.notifications set read_at = coalesce(read_at, now()) where id = p_id and user_id = auth.uid();
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'SIGNATURE_NOT_FOUND: notification not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', p_id);
end;
$$;
revoke all on function public.rpc_mark_notification_read(uuid) from public;
grant execute on function public.rpc_mark_notification_read(uuid) to authenticated;

create function public.rpc_mark_all_notifications_read() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_n integer;
begin
  if auth.uid() is null or not app.has_permission('notifications', 'view') then
    raise exception 'SIGNATURE_FORBIDDEN: not allowed to use notifications' using errcode = '42501';
  end if;
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null;
  get diagnostics v_n = row_count;
  return jsonb_build_object('marked', v_n);
end;
$$;
revoke all on function public.rpc_mark_all_notifications_read() from public;
grant execute on function public.rpc_mark_all_notifications_read() to authenticated;

-- ---- RLS (default deny): a user sees ONLY their own rows -----------------------------------------------------------------------------------------------
alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid() and app.has_permission('notifications', 'view'));
grant select on public.notifications to authenticated;
