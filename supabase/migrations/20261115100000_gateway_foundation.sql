-- SIGNATURE · Week 3 / Sub-milestone 3E-A — ONLINE-PAYMENT (GATEWAY) FOUNDATION: schema + state rules only. LOCAL; not pushed.
-- Refs: FR-PGW-001, 003, 005; Table 20 (`pg_transactions`); SEC-06 (no card data stored), SEC-07 (no keys in the database), SEC-09, SEC-13;
--       Table 14 P18 (gateway transactions: success / failed / pending); docs/WEEK_3E_RAZORPAY_PLAN.md.
-- WHAT THIS DOES NOT DO (open decisions — nothing below resolves them):
--   OI-14  no gateway fee is added anywhere; the order amount is exactly the amount the CRM intended to collect;
--   CD-4   no payment type / mode values are created (the order simply points at master items that exist);
--   CD-15  NO keys, secrets or signatures are stored anywhere in the database (keys live only in server environment variables);
--   CD-17 / OI-18  no refund, no late-success financial resolution: a payment the CRM cannot safely post becomes 'needs_review';
--   CD-20  no notifications;  CD-22  no public endpoint is decided here;  OI-2  no investor payments.
-- This migration creates NO payment, ledger entry, receipt, allocation or order. Existing financial rows are untouched.

-- ---- pg_transactions: ONE row per gateway order (what the CRM intends to collect and how far it got) --------------------------------
-- Status values:  created -> pending -> success | failed | needs_review
--   created      the CRM created the order record (nothing seen from the gateway yet)
--   pending      the gateway reported an attempt in progress / authorised (NOT money received)
--   success      a server-verified CAPTURE was posted as a CRM payment (terminal)
--   failed       the gateway reported a failed attempt (a later successful attempt on the same order may still arrive)
--   needs_review TECHNICAL RECONCILIATION STATE, not a client-defined financial status: money was reported captured but the CRM
--                could not safely post it (see review_reason). No payment / ledger / receipt / allocation exists for it. Terminal in 3E:
--                how such a case is resolved is an open client decision (CD-12/13/17) and is NOT built here.
-- Only gateway identifiers and codes are stored: no raw payload, no signature, no secret, no card / UPI / bank detail, no contact data.
create table public.pg_transactions (
  id               uuid primary key default gen_random_uuid(),
  booking_id       uuid not null,
  customer_id      uuid not null,
  -- explicit EMI target (no automatic / FIFO allocation); NULL = a booking-level payment
  instalment_id    uuid,
  -- CRM money: exact INR. The gateway's integer paise is DERIVED from it (generated), so the two can never drift.
  amount           numeric(14,2) not null check (amount > 0),
  amount_paise     bigint generated always as ((amount * 100)::bigint) stored,
  currency         text not null default 'INR' check (currency = 'INR'),
  gateway          text not null default 'razorpay' check (gateway = 'razorpay'),
  mode             text not null check (mode in ('test', 'live')),
  -- the master items the CRM payment will carry when it is posted (CD-4: the values themselves are the client's)
  payment_type_id  uuid not null references public.master_items (id) on delete restrict,
  payment_mode_id  uuid not null references public.master_items (id) on delete restrict,
  gateway_order_id   text check (gateway_order_id is null or gateway_order_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- the WINNING gateway payment id; set only on success. Failed attempts are not kept on this row.
  gateway_payment_id text check (gateway_payment_id is null or gateway_payment_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  status           text not null default 'created' check (status in ('created', 'pending', 'success', 'failed', 'needs_review')),
  -- how the capture was proven (never a bare "signature_verified" flag): the verified webhook, or a server-side fetch from the gateway
  verified_via     text check (verified_via is null or verified_via in ('webhook', 'server_fetch')),
  review_reason    text check (review_reason is null or review_reason in (
                     'booking_not_eligible', 'amount_mismatch', 'currency_mismatch', 'mode_mismatch', 'instalment_not_payable', 'posting_refused')),
  failure_code     text check (failure_code is null or failure_code ~ '^[A-Za-z0-9_.-]{1,64}$'),
  idempotency_key  uuid not null,
  created_by       uuid not null references public.users (id) on delete restrict,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (booking_id, customer_id) references public.bookings (id, customer_id) on delete restrict,
  foreign key (instalment_id, booking_id, customer_id)
    references public.emi_instalments (id, booking_id, customer_id) on delete restrict,
  -- success <=> a winning payment id AND the proof of capture exist
  check ((status = 'success') = (gateway_payment_id is not null and verified_via is not null)),
  check (status = 'success' or (gateway_payment_id is null and verified_via is null)),
  check ((status = 'needs_review') = (review_reason is not null)),
  check (status <> 'created' or failure_code is null)
);
-- internal idempotency: a repeated request from the same user can never create a second order
create unique index pg_transactions_idempotency_idx on public.pg_transactions (created_by, idempotency_key);
-- external identifiers (partial: they exist only once the gateway has produced them)
create unique index pg_transactions_order_idx on public.pg_transactions (gateway_order_id) where gateway_order_id is not null;
create unique index pg_transactions_payment_idx on public.pg_transactions (gateway_payment_id) where gateway_payment_id is not null;
create index pg_transactions_booking_idx on public.pg_transactions (booking_id, created_at desc);
create index pg_transactions_status_idx on public.pg_transactions (status, created_at desc);

-- ---- pg_webhook_events: signature-valid gateway events, kept for replay protection and evidence ---------------------------------------
-- APPEND-ONLY. Only events whose signature was verified are ever stored (an invalid signature writes NOTHING, so unauthenticated
-- callers cannot fill this table). The raw body is NOT stored: only its SHA-256 (tamper / replay evidence). Not readable by end users.
create table public.pg_webhook_events (
  id                 uuid primary key default gen_random_uuid(),
  event_id           text not null check (event_id ~ '^[A-Za-z0-9_.:-]{1,100}$'),
  event_type         text not null check (event_type ~ '^[A-Za-z0-9_.]{1,64}$'),
  gateway_order_id   text check (gateway_order_id is null or gateway_order_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  gateway_payment_id text check (gateway_payment_id is null or gateway_payment_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  pg_transaction_id  uuid references public.pg_transactions (id) on delete restrict,
  payload_sha256     text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  outcome            text not null check (outcome in ('posted', 'pending', 'recorded_failed', 'needs_review', 'unknown_order', 'ignored')),
  reason_code        text check (reason_code is null or reason_code ~ '^[a-z_]{1,48}$'),
  received_at        timestamptz not null default now()
);
create unique index pg_webhook_events_event_idx on public.pg_webhook_events (event_id);   -- event deduplication
create index pg_webhook_events_order_idx on public.pg_webhook_events (gateway_order_id);

-- ---- guards -------------------------------------------------------------------------------------------------------------------------------
-- pg_transactions is not append-only (its status moves), but: never deleted; what was intended never changes; identifiers are set once;
-- only the legal transitions below are possible; success and needs_review are terminal.
create function app.pg_transactions_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'SIGNATURE_INVALID: gateway transactions cannot be removed' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'created' or new.gateway_order_id is not null or new.gateway_payment_id is not null
       or new.verified_via is not null or new.review_reason is not null or new.failure_code is not null then
      raise exception 'SIGNATURE_INVALID: a gateway transaction starts as created, without gateway identifiers' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.id is distinct from old.id or new.booking_id is distinct from old.booking_id or new.customer_id is distinct from old.customer_id
     or new.instalment_id is distinct from old.instalment_id or new.amount is distinct from old.amount
     or new.currency is distinct from old.currency or new.gateway is distinct from old.gateway or new.mode is distinct from old.mode
     or new.payment_type_id is distinct from old.payment_type_id or new.payment_mode_id is distinct from old.payment_mode_id
     or new.idempotency_key is distinct from old.idempotency_key or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'SIGNATURE_INVALID: what a gateway transaction intended to collect cannot be changed' using errcode = '22023';
  end if;
  if old.gateway_order_id is not null and new.gateway_order_id is distinct from old.gateway_order_id then
    raise exception 'SIGNATURE_INVALID: the gateway order id is set once' using errcode = '22023';
  end if;
  if old.gateway_payment_id is not null and new.gateway_payment_id is distinct from old.gateway_payment_id then
    raise exception 'SIGNATURE_INVALID: the winning payment id is set once' using errcode = '22023';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'created' and new.status in ('pending', 'success', 'failed', 'needs_review'))
    or (old.status = 'pending' and new.status in ('success', 'failed', 'needs_review'))
    or (old.status = 'failed'  and new.status in ('pending', 'success', 'needs_review'))
  ) then
    raise exception 'SIGNATURE_INVALID: a gateway transaction cannot change from % to %', old.status, new.status using errcode = '22023';
  end if;
  if old.status in ('success', 'needs_review') and (
       new.status is distinct from old.status or new.verified_via is distinct from old.verified_via
       or new.review_reason is distinct from old.review_reason or new.failure_code is distinct from old.failure_code) then
    raise exception 'SIGNATURE_INVALID: a finalised gateway transaction cannot be changed' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger pg_transactions_a_guard before insert or update or delete on public.pg_transactions
  for each row execute function app.pg_transactions_guard();
create trigger pg_transactions_touch before update on public.pg_transactions for each row execute function app.touch_updated_at();
create trigger pg_transactions_no_truncate before truncate on public.pg_transactions for each statement execute function app.deny_financial_change();

create trigger pg_webhook_events_no_change before update or delete on public.pg_webhook_events for each row execute function app.deny_financial_change();
create trigger pg_webhook_events_no_truncate before truncate on public.pg_webhook_events for each statement execute function app.deny_financial_change();

-- Audit (established convention) for the signed-in user who creates an order. Status changes made by the server (no signed-in user:
-- webhook / verification) are written as explicit events by the 3E-B functions; the row trigger would be skipped for a null actor.
create trigger pg_transactions_audit after insert on public.pg_transactions for each row execute function app.audit_row_change('id');

-- ---- link from a CRM payment to the gateway order that produced it (additive; payments stay append-only) --------------------------
-- 3A reserved the 'gateway' source for 3E. Existing rows are all manual with no link, so every new constraint holds for them.
alter table public.payments drop constraint payments_source_check;
alter table public.payments add constraint payments_source_check check (source in ('manual', 'gateway'));
alter table public.payments add column pg_transaction_id uuid references public.pg_transactions (id) on delete restrict;
alter table public.payments add constraint payments_gateway_link_check check ((source = 'gateway') = (pg_transaction_id is not null));
create unique index payments_pg_transaction_idx on public.payments (pg_transaction_id) where pg_transaction_id is not null;

-- ---- RLS (default deny) and grants ---------------------------------------------------------------------------------------------------
alter table public.pg_transactions enable row level security;
alter table public.pg_webhook_events enable row level security;   -- no policy, no grant: only the server (service role) touches it

create policy pg_transactions_select on public.pg_transactions for select to authenticated
  using (app.has_permission('online_payments', 'view') and coalesce(app.data_scope('online_payments'), '') = 'all');
-- SELECT only. No INSERT / UPDATE / DELETE for end users: every gateway write goes through the 3E-B functions.
grant select on public.pg_transactions to authenticated;

-- ---- settings (flags only; NO keys, NO secrets) ----------------------------------------------------------------------------------------
-- Enable/disable and mode (FR-PGW-006 / FR-SET-007). The mode is 'test' until go-live; no live use exists in 3E.
insert into public.settings (key, value, category, description, is_placeholder) values
  ('payments.gateway_enabled', 'false'::jsonb, 'payments',
   'Online payments (FR-PGW-006). Off until the client enables the gateway. Gates creating NEW orders only: an order already created is still processed.', false),
  ('payments.gateway_mode', '"test"'::jsonb, 'payments',
   'Gateway mode (FR-PGW-006): test until go-live. Keys are NOT stored here: they live only in server environment variables (SEC-07; CD-15 recommendation, awaiting client confirmation).', false);

-- The `online_payments` permission module (Table 9 "Online Payments", P18) now ships. Role grants and payment.reconcile were seeded in Week 1.
update public.permission_modules set released = true where key = 'online_payments';
