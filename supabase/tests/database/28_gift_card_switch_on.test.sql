-- D136: a gift card switched on by hand, and packing one that is already on. Run as the API's role.
begin;
select plan(17);

insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-00000000a281', 'cashier28@test.local', 'authenticated', 'authenticated');
insert into staff (id, auth_user_id, display_name, role, pin_hash) values
  ('00000000-0000-0000-0000-00000000b281', '00000000-0000-0000-0000-00000000a281', 'Cashier', 'cashier', 'x');
create temp table t as select (select id from gift_card_products where minutes = 60) as p60;
insert into referral_codes (code, kind, gift_product_id, gift_minutes, discount_type, discount_value, max_uses, valid_until, active)
select v.code, 'gift_card', p60, 60, 'percent', 10000, 1, v.until, v.active
from t, (values ('HAND28', null, true), ('DATE28', '2099-12-31 23:59+11'::timestamptz, true), ('PAST28', now() - interval '1 day', true),
                ('OFFF28', null, false), ('BLNK28', null, true)) as v (code, until, active);
insert into referral_codes (code, discount_type, discount_value, max_uses) values ('PRMA28', 'percent', 1000, 5);

create temp table o (n int, id uuid);
insert into o select n, (gift_order_create(jsonb_build_object(
  'items', jsonb_build_array(jsonb_build_object('productId', (select p60 from t), 'quantity', q, 'unitPriceCents', 5800)),
  'buyer', jsonb_build_object('name', 'Buyer', 'email', 'buyer28@test.local'),
  'address', jsonb_build_object('recipient', 'Racer', 'line1', '1 Test St', 'suburb', 'Alexandria', 'state', 'NSW', 'postcode', '2015'),
  'shippingCents', 1200, 'shippingSource', 'fallback', 'totalCents', 5800 * q + 1200, 'gstCents', private.gst_of(5800 * q + 1200),
  'tokenHash', repeat(n::text, 64)))).id from (values (1, 2), (2, 1)) v (n, q);
select gift_order_confirm((select id from o where n = 1), '{"paymentIntentId":"pi_28a","amountPaidCents":12800}');
select gift_order_confirm((select id from o where n = 2), '{"paymentIntentId":"pi_28b","amountPaidCents":7000}');
grant select on o to service_role;

create function pg_temp.on_(c text, why text default 'Prize', at timestamptz default now()) returns text language sql as
  $$ select (public.gift_card_switch_on(c, '00000000-0000-0000-0000-00000000b281', why, at)).code::text $$;

select ok(not has_function_privilege('authenticated', 'public.gift_card_switch_on(text, uuid, text, timestamptz)', 'execute')
      and not has_function_privilege('anon', 'public.gift_card_switch_on(text, uuid, text, timestamptz)', 'execute'), 'only the API can switch a card on');

set local role service_role;
select throws_like($$ select pg_temp.on_('HAND28', '  ') $$, '%invalid%', 'a reason is needed');
select throws_like($$ select pg_temp.on_('NONE28') $$, '%not_found%', 'no such code');
select throws_like($$ select pg_temp.on_('PRMA28') $$, '%not_gift_card%', 'a referral code needs no switching on');
select throws_like($$ select pg_temp.on_('OFFF28') $$, '%gift_card_off%', 'a card turned off stays off');
select throws_like($$ select pg_temp.on_('PAST28') $$, '%gift_card_expired%', 'a card past its date stays off');
select is(pg_temp.on_('rg:r:hand28', 'Sold at counter', now() - interval '1 hour'), 'HAND28', 'a scanned blank card is switched on');
select is(pg_temp.on_('DATE28'), 'DATE28', 'and one with a date');
select throws_like($$ select pg_temp.on_('HAND28') $$, '%already_on%', 'only once');
reset role;

select is((select valid_until from referral_codes where code = 'HAND28'), now() - interval '1 hour' + interval '3 years', 'three years without a date');
select is((select valid_until from referral_codes where code = 'DATE28'), '2099-12-31 23:59+11'::timestamptz, 'the printed date is kept');
select is((select activated_by from referral_codes where code = 'HAND28'), '00000000-0000-0000-0000-00000000b281'::uuid, 'who did it is on the card');
select results_eq($$ select a.actor_staff_id, a.reason from audit_log a join referral_codes c on c.id::text = a.entity_id
                      where c.code = 'HAND28' and a.action = 'gift_card.switched_on' $$,
                  $$ values ('00000000-0000-0000-0000-00000000b281'::uuid, 'Sold at counter') $$, 'and in the audit log, with why');

set local role service_role;
select lives_ok($$ select gift_order_post((select id from o where n = 1), '00000000-0000-0000-0000-00000000b281', '{"codes":["HAND28","BLNK28"],"trackingNumber":"33ABC1234528"}') $$,
                'a card already on is packed next to a blank one');
select throws_like($$ select gift_order_post((select id from o where n = 2), '00000000-0000-0000-0000-00000000b281', '{"codes":["HAND28"],"trackingNumber":"33ABC1234529"}') $$,
                   '%gift_card_unusable%', 'a card goes in one order only');
reset role;
select is((select activated_at from referral_codes where code = 'HAND28'), now() - interval '1 hour', 'the card already on is left as it was');
select ok((select activated_at is not null and activated_by is null and gift_order_id is not null from referral_codes where code = 'BLNK28'), 'the blank one was switched on by posting');

select * from finish();
rollback;
