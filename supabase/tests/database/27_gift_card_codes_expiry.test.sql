-- D134: a gift card's own code. D135: a card keeps the expiry date printed on it.
begin;
select plan(10);

insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-00000000a271', 'owner27@test.local', 'authenticated', 'authenticated');
insert into staff (id, auth_user_id, display_name, role, pin_hash) values
  ('00000000-0000-0000-0000-00000000b271', '00000000-0000-0000-0000-00000000a271', 'Owner', 'superadmin', 'x');
create temp table t as select (select id from gift_card_products where minutes = 60) as p60;

-- ── What a code can look like ───────────────────────────────────────────────
select lives_ok($$ insert into referral_codes (code, kind, gift_product_id, gift_minutes, discount_type, discount_value, max_uses)
                   select 'XMAS-2026', 'gift_card', p60, 60, 'percent', 10000, 1 from t $$, 'a gift card can have its own code');
select throws_ok($$ insert into referral_codes (code, kind, gift_product_id, gift_minutes, discount_type, discount_value, max_uses)
                    select 'XMAS-2026', 'gift_card', p60, 60, 'percent', 10000, 1 from t $$, '23505', null, 'the same code twice is refused');
select throws_ok($$ insert into referral_codes (code, kind, gift_product_id, gift_minutes, discount_type, discount_value, max_uses)
                    select 'AB', 'gift_card', p60, 60, 'percent', 10000, 1 from t $$, '23514', null, 'too short');
select throws_ok($$ insert into referral_codes (code, discount_type, discount_value, max_uses) values ('SUMMER2026', 'percent', 1000, 5) $$,
                 '23514', null, 'a promotional code keeps the made 6-character form');

-- ── Posting keeps the card's own expiry date ────────────────────────────────
insert into referral_codes (code, kind, gift_product_id, gift_minutes, discount_type, discount_value, max_uses, valid_until)
select v.code, 'gift_card', p60, 60, 'percent', 10000, 1, v.until
from t, (values ('EXPD27', now() - interval '1 day'), ('KEEP27', '2027-12-31 23:59+11'::timestamptz), ('NULL27', null)) as v (code, until);

create temp table o as select (gift_order_create(jsonb_build_object(
  'items', jsonb_build_array(jsonb_build_object('productId', (select p60 from t), 'quantity', 2, 'unitPriceCents', 5800)),
  'buyer', jsonb_build_object('name', 'Buyer', 'email', 'buyer27@test.local'),
  'address', jsonb_build_object('recipient', 'Racer', 'line1', '1 Test St', 'suburb', 'Alexandria', 'state', 'NSW', 'postcode', '2015'),
  'shippingCents', 1200, 'shippingSource', 'fallback', 'totalCents', 12800, 'gstCents', private.gst_of(12800),
  'tokenHash', repeat('c', 64)))).*;
select gift_order_confirm((select id from o), '{"paymentIntentId":"pi_27","amountPaidCents":12800}');

select throws_like($$ select gift_order_post((select id from o), '00000000-0000-0000-0000-00000000b271', '{"codes":["EXPD27","KEEP27"],"trackingNumber":"33ABC1234527"}') $$,
                   '%gift_card_expired%', 'a card past its date can''t be sent');
select is((select activated_at from referral_codes where code = 'KEEP27'), null, 'and nothing was posted');
select lives_ok($$ select gift_order_post((select id from o), '00000000-0000-0000-0000-00000000b271', '{"codes":["keep27","NULL27"],"trackingNumber":"33ABC1234527"}') $$,
                'two good cards are posted');
select is((select valid_until from referral_codes where code = 'KEEP27'), '2027-12-31 23:59+11'::timestamptz, 'a card keeps the date printed on it');
select ok((select valid_until between now() + interval '3 years' - interval '1 minute' and now() + interval '3 years' + interval '1 minute'
             from referral_codes where code = 'NULL27'), 'a card without a date works for three years');
select is((select count(*)::int from referral_codes where code in ('KEEP27', 'NULL27') and activated_at is not null), 2, 'both now work');

select * from finish();
rollback;
