-- D121–D125: physical gift cards.
begin;
select plan(26);

select results_eq(
  $$ select name, minutes, price_cents, follow_session_price from gift_card_products order by sort $$,
  $$ values ('1 Hour Session', 60, 5800, false), ('1 Hour 30 Minutes Session', 90, 9300, false), ('2 Hour Session', 120, 11600, false) $$,
  'launch gift cards at typed-in prices'
);

insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-00000000a001', 'owner@test.local', 'authenticated', 'authenticated');
insert into staff (id, auth_user_id, display_name, role, pin_hash) values
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-00000000a001', 'Owner', 'superadmin', 'x');

create temp table t as select
  (select id from gift_card_products where minutes = 60) as p60,
  (select id from gift_card_products where minutes = 90) as p90,
  (select id from resources where label = 'Sim 1') as sim,
  (select id from resources where label = 'Table 1') as tbl;
insert into referral_codes (code, kind, gift_product_id, gift_minutes, discount_type, discount_value, max_uses)
select v.code, 'gift_card', v.p, v.m, 'percent', 10000, 1
from t, lateral (values ('GFTAAA', t.p60, 60), ('GFTBBB', t.p60, 60), ('GFTCCC', t.p90, 90), ('GFTDDD', t.p60, 60)) as v (code, p, m);
insert into referral_codes (code, discount_type, discount_value, max_uses) values ('PRMAAA', 'percent', 10000, 5);

select throws_ok($$ insert into referral_codes (kind, discount_type, discount_value, max_uses) values ('gift_card', 'percent', 10000, 1) $$, '23514', null, 'a gift card needs its session');
select throws_ok($$ update referral_codes set max_uses = 2 where code = 'GFTAAA' $$, '23514', null, 'a gift card is used once');
select throws_ok($$ update referral_codes set gift_minutes = 60 where code = 'PRMAAA' $$, '23514', null, 'a promotional code is not a gift card');

-- ── Ordering ────────────────────────────────────────────────────────────────
create or replace function pg_temp.order_json(q int, unit int, ship int, total int) returns jsonb language sql as $$
  select jsonb_build_object(
    'items', jsonb_build_array(jsonb_build_object('productId', (select p60 from t), 'quantity', q, 'unitPriceCents', unit)),
    'buyer', jsonb_build_object('name', 'Buyer', 'email', 'buyer@test.local'),
    'address', jsonb_build_object('recipient', 'Racer', 'line1', '1 Test St', 'suburb', 'Alexandria', 'state', 'NSW', 'postcode', '2015'),
    'shippingCents', ship, 'shippingSource', 'fallback', 'totalCents', total, 'gstCents', private.gst_of(total),
    'tokenHash', repeat('a', 64))
$$;

select throws_like($$ select gift_order_create(pg_temp.order_json(1, 100, 1200, 1300)) $$, '%quote_changed%', 'a typed-in price can''t be changed by the caller');
select throws_like($$ select gift_order_create(pg_temp.order_json(1, 5800, 1200, 5800)) $$, '%quote_changed%', 'the total has to include the postage');
create temp table o as select (gift_order_create(pg_temp.order_json(2, 5800, 1200, 12800))).*;
select is((select status || ':' || total_cents from o), 'held:12800', 'an order waits for payment: 2 cards + postage');

select throws_like($$ select gift_order_post((select id from o), '00000000-0000-0000-0000-00000000b001', '{"codes":["GFTAAA","GFTBBB"],"trackingNumber":"33ABC1234567"}') $$, '%order_not_ready%', 'an unpaid order can''t be posted');
select throws_like($$ select gift_order_confirm((select id from o), '{"paymentIntentId":"pi_1","amountPaidCents":100}') $$, '%amount_mismatch%', 'the whole total has to be paid');
select gift_order_release((select id from o));
select is((select gift_order_confirm((select id from o), '{"paymentIntentId":"pi_1","amountPaidCents":12800}') ->> 'confirmed'), 'true', 'a payment that lands after the checkout expired still makes the order');
select is((select gift_order_confirm((select id from o), '{"paymentIntentId":"pi_1","amountPaidCents":12800}') ->> 'reason'), 'duplicate', 'the same payment twice is one order');
select results_eq($$ select method, amount_cents, gst_cents from payments where gift_card_order_id = (select id from o) $$, $$ values ('stripe', 12800, 1164) $$, 'one payment row');

-- ── Blank cards do nothing ──────────────────────────────────────────────────
create or replace function pg_temp.book(p_code text, p_resource uuid, p_minutes int, p_hour int, p_party int default 1) returns uuid language sql as $$
  insert into bookings (resource_id, customer_id, period, status, hold_expires_at, referral_code_id, cancel_token_hash, party_size)
  select p_resource, (select id from customers where name = 'Gift Guest'),
         tstzrange('2031-03-03 00:00+00'::timestamptz + make_interval(hours => p_hour), '2031-03-03 00:00+00'::timestamptz + make_interval(hours => p_hour, mins => p_minutes), '[)'),
         'held', now() + interval '30 minutes', (select id from referral_codes where code = p_code), repeat('b', 64), p_party
  returning id
$$;
insert into customers (name, email) values ('Gift Guest', 'gift-guest@test.local');
select throws_like($$ select pg_temp.book('GFTAAA', (select sim from t), 60, 1) $$, '%gift_card_not_active%', 'a blank card can''t be used');

-- ── Posting ─────────────────────────────────────────────────────────────────
select throws_like($$ select gift_order_post((select id from o), '00000000-0000-0000-0000-00000000b001', '{"codes":["GFTAAA"],"trackingNumber":"33ABC1234567"}') $$, '%cards_mismatch%', 'every card ordered has to be packed');
select throws_like($$ select gift_order_post((select id from o), '00000000-0000-0000-0000-00000000b001', '{"codes":["GFTAAA","GFTCCC"],"trackingNumber":"33ABC1234567"}') $$, '%cards_mismatch%', 'and be the length ordered');
select throws_like($$ select gift_order_post((select id from o), '00000000-0000-0000-0000-00000000b001', '{"codes":["GFTAAA","PRMAAA"],"trackingNumber":"33ABC1234567"}') $$, '%gift_card_unusable%', 'a promotional code can''t be packed');
select is((select gift_order_post((select id from o), '00000000-0000-0000-0000-00000000b001', '{"codes":["gftaaa","GFTBBB"],"trackingNumber":"33abc1234567"}') ->> 'trackingNumber'), '33ABC1234567', 'the right cards and a label post it');
select is((select count(*) from referral_codes where gift_order_id = (select id from o) and activated_at is not null and valid_until > now() + interval '35 months'), 2::bigint, 'its cards work now, for three years');
select throws_like($$ select gift_order_cancel((select id from o), '00000000-0000-0000-0000-00000000b001', '{"reason":"x","stripeRefundId":"re_1"}') $$, '%order_not_ready%', 'a posted order can''t be refunded');

-- ── Using a card ────────────────────────────────────────────────────────────
select throws_like($$ select pg_temp.book('GFTAAA', (select tbl from t), 60, 1) $$, '%gift_card_wrong_session%', 'not on a billiard table');
select throws_like($$ select pg_temp.book('GFTAAA', (select sim from t), 90, 1) $$, '%gift_card_too_short%', 'not for longer than the card');
select throws_like($$ select pg_temp.book('GFTAAA', (select sim from t), 60, 1, 2) $$, '%gift_card_one_person%', 'not for a group');

create temp table b as select pg_temp.book('GFTAAA', (select sim from t), 60, 1) as id;
update bookings set status = 'confirmed', hold_expires_at = null, total_cents = 0, gst_cents = 0, pricing_snapshot = '{}' where id = (select id from b);
update referral_codes set uses_count = 1 where code = 'GFTAAA';
update bookings set status = 'cancelled', cancelled_at = now() where id = (select id from b);
select is((select uses_count from referral_codes where code = 'GFTAAA'), 0, 'cancelling the booking gives the gift card back');

create temp table b2 as select pg_temp.book('PRMAAA', (select sim from t), 60, 4) as id;
update bookings set status = 'confirmed', hold_expires_at = null, total_cents = 0, gst_cents = 0, pricing_snapshot = '{}' where id = (select id from b2);
update referral_codes set uses_count = 1 where code = 'PRMAAA';
update bookings set status = 'cancelled', cancelled_at = now() where id = (select id from b2);
select is((select uses_count from referral_codes where code = 'PRMAAA'), 1, 'a promotional code stays used, as before');

-- ── A price that follows the session ────────────────────────────────────────
update gift_card_products set follow_session_price = true where minutes = 60;
select is((select total_cents from gift_order_create(pg_temp.order_json(1, 6100, 0, 6100))), 6100, 'one that follows the session price takes the price the API worked out');

select is(
  (select count(*) from information_schema.table_privileges where table_name like 'gift_card_%' and grantee in ('anon', 'authenticated')),
  0::bigint, 'browsers can''t read orders or addresses'
);

select * from finish();
rollback;
