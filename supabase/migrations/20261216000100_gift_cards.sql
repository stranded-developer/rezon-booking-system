-- Physical gift cards (D121–D125).
--
-- A gift card is a referral code of its own kind: 100% off, one use, for one simulator session up to
-- the card's length. It reuses the whole referral path (reservations while paying, redemptions, the
-- till), and adds one rule: it does nothing until staff pack it into a paid order.

-- ── What is sold ────────────────────────────────────────────────────────────
create table public.gift_card_products (
  id uuid primary key default gen_random_uuid(),
  resource_type_id uuid not null references public.resource_types (id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  minutes int not null check (minutes > 0 and minutes % 15 = 0),
  price_cents int not null check (price_cents > 0),
  follow_session_price boolean not null default false,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (resource_type_id, minutes)
);
comment on table public.gift_card_products is 'Gift cards on sale (D121)';
comment on column public.gift_card_products.follow_session_price is
  'true = sold at what the same length costs on the website today, worked out by the API; false = price_cents, typed in (D122)';
create trigger gift_card_products_updated_at before update on public.gift_card_products
  for each row execute function private.set_updated_at();
create trigger gift_card_products_audit after insert or update or delete on public.gift_card_products
  for each row execute function private.audit_config_change();

-- Shared by this migration (a venue that already exists) and the seed (a fresh database).
create or replace function private.seed_gift_card_products()
returns void
language sql
set search_path = ''
as $$
  insert into public.gift_card_products (resource_type_id, name, minutes, price_cents, sort)
  select rt.id, v.name, v.minutes, v.price_cents, v.sort
  from (values ('1 Hour Session', 60, 5800, 1), ('1 Hour 30 Minutes Session', 90, 9300, 2), ('2 Hour Session', 120, 11600, 3))
    as v (name, minutes, price_cents, sort)
  cross join public.resource_types rt
  where rt.key = 'sim'
  on conflict (resource_type_id, minutes) do nothing;
$$;
revoke execute on function private.seed_gift_card_products() from public;
select private.seed_gift_card_products();

alter table public.venue_settings
  add column gift_sender_postcode text not null default '2015' check (gift_sender_postcode ~ '^\d{4}$'),
  add column gift_fallback_shipping_cents int not null default 1200 check (gift_fallback_shipping_cents >= 0);
comment on column public.venue_settings.gift_sender_postcode is 'Where gift cards are posted from (D123)';
comment on column public.venue_settings.gift_fallback_shipping_cents is
  'Postage charged when Australia Post''s calculator can''t be reached, so checkout never fails (D123)';

-- ── Orders ──────────────────────────────────────────────────────────────────
create table public.gift_card_orders (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default private.random_code(6)
    check (ref ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$'),
  status text not null default 'held' check (status in ('held', 'paid', 'posted', 'cancelled', 'expired')),
  hold_expires_at timestamptz,
  buyer_name text not null check (length(trim(buyer_name)) > 0),
  buyer_email text not null check (length(trim(buyer_email)) > 0),
  buyer_phone text,
  recipient_name text not null check (length(trim(recipient_name)) > 0),
  address_line1 text not null check (length(trim(address_line1)) > 0),
  address_line2 text,
  suburb text not null check (length(trim(suburb)) > 0),
  state text not null check (state in ('NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT')),
  postcode text not null check (postcode ~ '^\d{4}$'),
  items_cents int not null check (items_cents > 0),
  shipping_cents int not null check (shipping_cents >= 0),
  shipping_source text not null check (shipping_source in ('auspost', 'fallback')),
  total_cents int not null,
  gst_cents int not null,
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text unique,
  paid_at timestamptz,
  tracking_number text check (tracking_number ~ '^[A-Z0-9]{8,40}$'),
  posted_at timestamptz,
  posted_by uuid references public.staff (id) on delete restrict,
  cancelled_at timestamptz,
  cancelled_by uuid references public.staff (id) on delete restrict,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint gift_card_orders_total check (total_cents = items_cents + shipping_cents),
  constraint gift_card_orders_posted check ((status = 'posted') = (posted_at is not null and tracking_number is not null and posted_by is not null)),
  constraint gift_card_orders_paid check (status not in ('paid', 'posted') or paid_at is not null),
  constraint gift_card_orders_cancelled check ((status = 'cancelled') = (cancelled_at is not null))
);
create index gift_card_orders_status_idx on public.gift_card_orders (status, created_at desc);
create trigger gift_card_orders_updated_at before update on public.gift_card_orders
  for each row execute function private.set_updated_at();

create table public.gift_card_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.gift_card_orders (id) on delete restrict,
  product_id uuid not null references public.gift_card_products (id) on delete restrict,
  name text not null,
  minutes int not null,
  quantity int not null check (quantity > 0),
  unit_price_cents int not null check (unit_price_cents > 0),
  unique (order_id, product_id)
);
create trigger gift_card_order_items_append_only before update or delete on public.gift_card_order_items
  for each row execute function private.prevent_modification();

alter table public.payments
  add column gift_card_order_id uuid unique references public.gift_card_orders (id) on delete restrict;
alter table public.payments drop constraint payments_one_target;
alter table public.payments add constraint payments_one_target
  check (num_nonnulls(booking_id, session_id, member_id, tournament_entry_id, gift_card_order_id) = 1);

-- ── The cards themselves ────────────────────────────────────────────────────
alter table public.referral_codes
  add column kind text not null default 'referral' check (kind in ('referral', 'gift_card')),
  add column gift_product_id uuid references public.gift_card_products (id) on delete restrict,
  -- Copied from the product, so a card already printed keeps its length whatever is sold later.
  add column gift_minutes int,
  add column gift_order_id uuid references public.gift_card_orders (id) on delete restrict,
  add column activated_at timestamptz,
  add constraint referral_codes_gift_card check (
    case when kind = 'gift_card'
      then gift_product_id is not null and gift_minutes is not null and gift_minutes > 0
           and discount_type = 'percent' and discount_value = 10000 and max_uses = 1
           and (activated_at is null) = (gift_order_id is null)
      else gift_product_id is null and gift_minutes is null and gift_order_id is null and activated_at is null
    end
  );
create index referral_codes_gift_order_idx on public.referral_codes (gift_order_id);

-- ── What a card can be spent on ─────────────────────────────────────────────
create or replace function private.check_gift_card(p_code uuid, p_resource uuid, p_minutes numeric)
returns void
language plpgsql
set search_path = ''
as $$
declare
  c public.referral_codes;
  v_type uuid;
begin
  select * into c from public.referral_codes where id = p_code;
  if c.kind is distinct from 'gift_card' then
    return;
  end if;
  if c.activated_at is null then
    perform private.fail('gift_card_not_active', 'This gift card hasn''t been activated');
  end if;
  select resource_type_id into v_type from public.resources where id = p_resource;
  if v_type is distinct from (select resource_type_id from public.gift_card_products where id = c.gift_product_id) then
    perform private.fail('gift_card_wrong_session', 'This gift card is for a simulator session');
  end if;
  if p_minutes > c.gift_minutes then
    perform private.fail('gift_card_too_short', format('This gift card covers up to %s minutes', c.gift_minutes));
  end if;
end;
$$;

create or replace function private.guard_booking_gift_card()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.referral_code_id is not null then
    perform private.check_gift_card(new.referral_code_id, new.resource_id, extract(epoch from (upper(new.period) - lower(new.period))) / 60);
    if new.party_size > 1 and (select kind from public.referral_codes where id = new.referral_code_id) = 'gift_card' then
      perform private.fail('gift_card_one_person', 'A gift card is for one person');
    end if;
  end if;
  return new;
end;
$$;
create trigger bookings_guard_gift_card before insert or update of referral_code_id, resource_id, period, party_size on public.bookings
  for each row execute function private.guard_booking_gift_card();

-- A package lasts as long as it was sold for. Open time is charged in 15-minute blocks, so it may
-- run into the last block without going over what the API has already checked.
create or replace function private.guard_session_gift_card()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.referral_code_id is not null and new.referral_code_id is distinct from old.referral_code_id then
    perform private.check_gift_card(
      new.referral_code_id, new.resource_id,
      case when new.package_ends_at is not null then extract(epoch from (new.package_ends_at - new.opened_at)) / 60
           else greatest(0, extract(epoch from (coalesce(new.closed_at, new.opened_at) - new.opened_at)) / 60 - 15) end
    );
  end if;
  return new;
end;
$$;
create trigger sessions_guard_gift_card before update of referral_code_id on public.sessions
  for each row execute function private.guard_session_gift_card();

-- Someone paid for the card, so cancelling what it was used on gives it back (a promotional code stays used).
create or replace function private.restore_gift_card()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.referral_codes set uses_count = uses_count - 1
   where id = new.referral_code_id and kind = 'gift_card' and uses_count > 0;
  return null;
end;
$$;
create trigger bookings_restore_gift_card after update of status on public.bookings
  for each row
  when (new.referral_code_id is not null and new.status = 'cancelled' and old.status = 'confirmed')
  execute function private.restore_gift_card();
create trigger sessions_restore_gift_card after update of status on public.sessions
  for each row
  when (new.referral_code_id is not null and new.status = 'voided' and old.status <> 'voided')
  execute function private.restore_gift_card();

-- ── Buying ──────────────────────────────────────────────────────────────────
/*
 p: items [{ productId, quantity, unitPriceCents }], now, buyer { name, email, phone }, address { recipient, line1, line2,
    suburb, state, postcode }, shippingCents, shippingSource, totalCents, gstCents, tokenHash, holdMinutes
 A typed-in price must match the product here. One that follows the session price is worked out by the
 API with the pricing engine, the same way a booking's price is.
*/
create or replace function public.gift_order_create(p jsonb)
returns public.gift_card_orders
language plpgsql
set search_path = ''
as $$
declare
  st public.venue_settings := private.settings();
  v_now timestamptz := coalesce((p ->> 'now')::timestamptz, now());
  v_items int;
  v_count int;
  v_total int := (p ->> 'totalCents')::int;
  v_order public.gift_card_orders;
begin
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') = 0 then
    perform private.fail('invalid', 'Choose a gift card');
  end if;
  select sum((i ->> 'unitPriceCents')::int * (i ->> 'quantity')::int), count(pr.id) into v_items, v_count
    from jsonb_array_elements(p -> 'items') i
    left join public.gift_card_products pr on pr.id = (i ->> 'productId')::uuid and pr.active;
  if exists (
    select 1 from jsonb_array_elements(p -> 'items') i
      join public.gift_card_products pr on pr.id = (i ->> 'productId')::uuid
     where not pr.follow_session_price and (i ->> 'unitPriceCents')::int is distinct from pr.price_cents
  ) then
    perform private.fail('quote_changed', 'The price has changed. Please check it again.');
  end if;
  if v_count <> jsonb_array_length(p -> 'items') then
    perform private.fail('gift_card_unavailable', 'One of those gift cards is no longer on sale');
  end if;
  if v_total is distinct from v_items + (p ->> 'shippingCents')::int or (p ->> 'gstCents')::int is distinct from private.gst_of(v_total) then
    perform private.fail('quote_changed', 'The price has changed. Please check it again.');
  end if;

  insert into public.gift_card_orders (
    hold_expires_at, buyer_name, buyer_email, buyer_phone, recipient_name, address_line1, address_line2, suburb, state, postcode,
    items_cents, shipping_cents, shipping_source, total_cents, gst_cents, token_hash
  ) values (
    v_now + make_interval(mins => st.hold_ttl_minutes + 10),
    trim(p -> 'buyer' ->> 'name'), trim(p -> 'buyer' ->> 'email'), nullif(trim(p -> 'buyer' ->> 'phone'), ''),
    trim(p -> 'address' ->> 'recipient'), trim(p -> 'address' ->> 'line1'), nullif(trim(p -> 'address' ->> 'line2'), ''),
    trim(p -> 'address' ->> 'suburb'), p -> 'address' ->> 'state', p -> 'address' ->> 'postcode',
    v_items, (p ->> 'shippingCents')::int, p ->> 'shippingSource', v_total, (p ->> 'gstCents')::int, p ->> 'tokenHash'
  ) returning * into v_order;

  insert into public.gift_card_order_items (order_id, product_id, name, minutes, quantity, unit_price_cents)
  select v_order.id, pr.id, pr.name, pr.minutes, (i ->> 'quantity')::int, (i ->> 'unitPriceCents')::int
    from jsonb_array_elements(p -> 'items') i
    join public.gift_card_products pr on pr.id = (i ->> 'productId')::uuid;

  insert into public.audit_log (action, entity, entity_id, after)
  values ('gift_order.create', 'gift_card_orders', v_order.id::text, jsonb_build_object('ref', v_order.ref, 'total_cents', v_total));
  return v_order;
end;
$$;

create or replace function public.gift_order_attach_checkout(p_order uuid, p_checkout_session_id text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.gift_card_orders set stripe_checkout_session_id = p_checkout_session_id where id = p_order and status = 'held';
  if not found then
    perform private.fail('not_found', 'That order is no longer waiting for payment');
  end if;
end;
$$;

-- Nothing scarce is held, so a payment that lands after the checkout expired still makes the order.
create or replace function public.gift_order_confirm(p_order uuid, p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  o public.gift_card_orders;
  v_intent text := nullif(p ->> 'paymentIntentId', '');
  v_payment uuid;
begin
  select * into o from public.gift_card_orders where id = p_order for update;
  if o.id is null then
    perform private.fail('not_found', 'Order not found');
  end if;
  if o.status not in ('held', 'expired') then
    return jsonb_build_object('confirmed', false, 'reason', 'duplicate', 'ref', o.ref);
  end if;
  if v_intent is null then
    perform private.fail('invalid', 'The Stripe payment id is required');
  end if;
  if (p ->> 'amountPaidCents')::int is distinct from o.total_cents then
    perform private.fail('amount_mismatch', 'The amount paid does not match the order');
  end if;
  update public.gift_card_orders set
    status = 'paid', hold_expires_at = null, paid_at = coalesce((p ->> 'now')::timestamptz, now()), stripe_payment_intent_id = v_intent,
    stripe_checkout_session_id = coalesce(nullif(p ->> 'checkoutSessionId', ''), stripe_checkout_session_id)
  where id = o.id;
  insert into public.payments (gift_card_order_id, method, amount_cents, gst_cents, external_ref)
  values (o.id, 'stripe', o.total_cents, o.gst_cents, v_intent)
  returning id into v_payment;
  insert into public.audit_log (action, entity, entity_id, after)
  values ('gift_order.paid', 'gift_card_orders', o.id::text, jsonb_build_object('ref', o.ref, 'amount_cents', o.total_cents, 'payment_id', v_payment));
  return jsonb_build_object('confirmed', true, 'ref', o.ref, 'paymentId', v_payment);
end;
$$;

create or replace function public.gift_order_release(p_order uuid)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  update public.gift_card_orders set status = 'expired', hold_expires_at = null where id = p_order and status = 'held';
  select status into v_status from public.gift_card_orders where id = p_order;
  if v_status is null then
    perform private.fail('not_found', 'Order not found');
  end if;
  return v_status;
end;
$$;

-- ── Posting ─────────────────────────────────────────────────────────────────
-- The cards packed must be exactly what was bought. They start working now, for three years.
create or replace function public.gift_order_post(p_order uuid, p_staff uuid, p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  o public.gift_card_orders;
  v_now timestamptz := coalesce((p ->> 'now')::timestamptz, now());
  v_codes text[] := array(select upper(trim(x)) from jsonb_array_elements_text(p -> 'codes') x);
  v_tracking text := upper(trim(p ->> 'trackingNumber'));
  v_bad text;
begin
  select * into o from public.gift_card_orders where id = p_order for update;
  if o.id is null then
    perform private.fail('not_found', 'Order not found');
  end if;
  if o.status <> 'paid' then
    perform private.fail('order_not_ready', 'Only a paid order that hasn''t been posted can be posted');
  end if;
  if v_tracking is null or v_tracking !~ '^[A-Z0-9]{8,40}$' then
    perform private.fail('invalid', 'Scan or type the tracking number on the label');
  end if;
  if (select count(distinct x) from unnest(v_codes) x) <> cardinality(v_codes) then
    perform private.fail('invalid', 'The same card was scanned twice');
  end if;

  perform 1 from public.referral_codes where code::text = any (v_codes) order by id for update;
  select x into v_bad from unnest(v_codes) x
   where not exists (
     select 1 from public.referral_codes c
     where c.code::text = x and c.kind = 'gift_card' and c.active and c.activated_at is null
   ) limit 1;
  if v_bad is not null then
    perform private.fail('gift_card_unusable', format('%s isn''t a blank gift card. It may already be sold or switched off.', v_bad));
  end if;

  if exists (
    select 1
      from (select minutes, sum(quantity) n from public.gift_card_order_items where order_id = o.id group by minutes) want
      full join (select gift_minutes as minutes, count(*) n from public.referral_codes where code::text = any (v_codes) group by gift_minutes) have
        using (minutes)
     where want.n is distinct from have.n
  ) then
    perform private.fail('cards_mismatch', 'The cards scanned don''t match what was ordered');
  end if;

  update public.referral_codes
     set gift_order_id = o.id, activated_at = v_now, valid_until = v_now + interval '3 years'
   where code::text = any (v_codes);
  update public.gift_card_orders
     set status = 'posted', tracking_number = v_tracking, posted_at = v_now, posted_by = p_staff
   where id = o.id;
  insert into public.audit_log (actor_staff_id, action, entity, entity_id, after)
  values (p_staff, 'gift_order.posted', 'gift_card_orders', o.id::text,
          jsonb_build_object('ref', o.ref, 'tracking_number', v_tracking, 'codes', to_jsonb(v_codes)));
  return jsonb_build_object('ref', o.ref, 'trackingNumber', v_tracking, 'cards', cardinality(v_codes));
end;
$$;

create or replace function public.gift_order_set_tracking(p_order uuid, p_staff uuid, p_tracking text, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  o public.gift_card_orders;
  v_tracking text := upper(trim(p_tracking));
begin
  select * into o from public.gift_card_orders where id = p_order for update;
  if o.status is distinct from 'posted' then
    perform private.fail('order_not_ready', 'This order hasn''t been posted');
  end if;
  if v_tracking is null or v_tracking !~ '^[A-Z0-9]{8,40}$' then
    perform private.fail('invalid', 'Scan or type the tracking number on the label');
  end if;
  update public.gift_card_orders set tracking_number = v_tracking where id = o.id;
  insert into public.audit_log (actor_staff_id, action, entity, entity_id, before, after, reason)
  values (p_staff, 'gift_order.tracking', 'gift_card_orders', o.id::text, jsonb_build_object('tracking_number', o.tracking_number),
          jsonb_build_object('tracking_number', v_tracking), p_reason);
end;
$$;

-- A paid order that hasn't been posted can be refunded in full.
create or replace function public.gift_order_cancel(p_order uuid, p_staff uuid, p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  o public.gift_card_orders;
  v_reason text := nullif(trim(p ->> 'reason'), '');
  v_payment uuid;
begin
  select * into o from public.gift_card_orders where id = p_order for update;
  if o.id is null then
    perform private.fail('not_found', 'Order not found');
  end if;
  if o.status <> 'paid' then
    perform private.fail('order_not_ready', 'Only a paid order that hasn''t been posted can be refunded');
  end if;
  if v_reason is null then
    perform private.fail('invalid', 'A reason is required');
  end if;
  if nullif(p ->> 'stripeRefundId', '') is null then
    perform private.fail('invalid', 'The Stripe refund id is required');
  end if;
  select id into v_payment from public.payments where gift_card_order_id = o.id;
  insert into public.refunds (payment_id, amount_cents, reason, stripe_refund_id, staff_id)
  values (v_payment, o.total_cents, v_reason, p ->> 'stripeRefundId', p_staff);
  update public.gift_card_orders
     set status = 'cancelled', cancelled_at = coalesce((p ->> 'now')::timestamptz, now()), cancelled_by = p_staff, cancel_reason = v_reason
   where id = o.id;
  insert into public.audit_log (actor_staff_id, action, entity, entity_id, before, after, reason)
  values (p_staff, 'gift_order.cancel', 'gift_card_orders', o.id::text, jsonb_build_object('status', o.status),
          jsonb_build_object('status', 'cancelled', 'refund_cents', o.total_cents), v_reason);
  return jsonb_build_object('refundCents', o.total_cents);
end;
$$;

-- ── Security: same rules as every other table (architecture.md §3) ──────────
do $$
declare
  t text;
begin
  foreach t in array array['gift_card_products', 'gift_card_orders', 'gift_card_order_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

revoke execute on function
  public.gift_order_create(jsonb), public.gift_order_attach_checkout(uuid, text), public.gift_order_confirm(uuid, jsonb),
  public.gift_order_release(uuid), public.gift_order_post(uuid, uuid, jsonb), public.gift_order_set_tracking(uuid, uuid, text, text),
  public.gift_order_cancel(uuid, uuid, jsonb)
from public, anon, authenticated;
grant execute on function
  public.gift_order_create(jsonb), public.gift_order_attach_checkout(uuid, text), public.gift_order_confirm(uuid, jsonb),
  public.gift_order_release(uuid), public.gift_order_post(uuid, uuid, jsonb), public.gift_order_set_tracking(uuid, uuid, text, text),
  public.gift_order_cancel(uuid, uuid, jsonb)
to service_role;
