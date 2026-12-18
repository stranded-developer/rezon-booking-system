-- D131: an account with free hours and no membership, and buying a membership from it later.
begin;
select plan(31);

update public.sessions set status = 'voided', closed_at = greatest(now(), opened_at), closed_by = opened_by,
  total_cents = 0, gst_cents = 0, pricing_snapshot = '{}', void_reason = 'pgtap isolation'
where status = 'open';
update public.shifts set closed_at = now(), closed_by = staff_id, expected_cash_cents = 0, counted_cash_cents = 0,
  cash_variance_cents = 0, pos_card_total_cents = 0, terminal_card_total_cents = 0, card_variance_cents = 0
where closed_at is null;

insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-00000000a251', 'owner25@test.local', 'authenticated', 'authenticated');
insert into public.staff (id, auth_user_id, display_name, role, pin_hash)
values ('00000000-0000-0000-0000-00000000b251', '00000000-0000-0000-0000-00000000a251', 'Owner', 'superadmin', 'x');
update membership_tiers set stripe_price_id = 'price_pgtap25_' || lower(name::text) where name in ('Silver', 'Gold') and stripe_price_id is null;

create temp table t as select
  (select id from membership_tiers where hours_only) as hours,
  (select id from membership_tiers where name = 'Silver') as silver,
  (select id from membership_tiers where name = 'Gold') as gold,
  (select monthly_price_cents from membership_tiers where name = 'Silver') as silver_price,
  '00000000-0000-0000-0000-00000000b251'::uuid as owner;
create function pg_temp.bal(p uuid) returns bigint language sql as $$ select coalesce(sum(delta_minutes), 0) from public.member_balance_ledger where member_id = p $$;
create function pg_temp.tier(p uuid) returns text language sql as $$ select mt.name::text from public.members m join public.membership_tiers mt on mt.id = m.tier_id where m.id = p $$;

-- The tier gives nothing, and can't be made to.
select is((select count(*) from membership_tiers where hours_only), 1::bigint, 'there is one hours-only tier');
select throws_ok($$ update membership_tiers set discount_bp = 500 where hours_only $$, '23514', null, 'it can''t have a discount');
select throws_ok($$ update membership_tiers set monthly_price_cents = 100 where hours_only $$, '23514', null, 'it can''t have a price');
select throws_ok($$ update membership_tiers set stripe_price_id = 'price_x' where hours_only $$, '23514', null, 'it can''t be put on Stripe');

-- Added with hours, in one step, onto the record they already have.
insert into customers (id, name, email) values ('00000000-0000-0000-0000-00000000c251', 'Guest Before', 'Before@test.local');
create temp table a as select * from admin_create_member((select owner from t),
  jsonb_build_object('name', 'Guest Before', 'email', 'before@test.local', 'phone', '0400 000 251', 'tierId', (select hours from t), 'minutes', 120), 'Prize');
select is((select customer_id from a), '00000000-0000-0000-0000-00000000c251'::uuid, 'someone who booked as a guest keeps one record');
select is((select phone from customers where id = '00000000-0000-0000-0000-00000000c251'), '0400 000 251', 'a missing phone is filled in');
select is(pg_temp.bal((select id from a)), 120::numeric::bigint, 'the hours are there');
select is((select reason from member_balance_ledger where member_id = (select id from a)), 'Prize', 'with the reason');
select is((select after ->> 'minutes_given' from audit_log where entity_id = (select id::text from a) and action = 'member.create_complimentary'), '120', 'and audited');
select throws_like($$ select admin_create_member((select owner from t), jsonb_build_object('name', 'Again', 'email', 'BEFORE@test.local', 'tierId', (select hours from t)), 'x') $$,
  'RG:already_member:%', 'nobody is added twice');
select throws_like($$ select admin_create_member((select owner from t), jsonb_build_object('name', 'Neg', 'email', 'neg25@test.local', 'tierId', (select hours from t), 'minutes', -5), 'x') $$,
  'RG:invalid:%', 'no negative hours');
select is(pg_temp.bal((select id from admin_create_member((select owner from t), jsonb_build_object('name', 'None', 'phone', '0400 000 252', 'tierId', (select hours from t)), 'x'))), 0::bigint, 'hours are optional');

-- Starting to buy online changes nothing until it is paid.
select lives_ok($$ select membership_checkout_prepare(null, 'Guest Before', 'before@test.local', '', (select silver from t)) $$, 'they can start buying Silver');
select lives_ok($$ select membership_checkout_prepare(null, 'Guest Before', 'before@test.local', '', (select gold from t)) $$, 'or change their mind to Gold');
select is(pg_temp.tier((select id from a)), 'Hours only', 'no discount without paying');
select is((select pending_tier_id from members where id = (select id from a)), null, 'and nothing left waiting');
select is(membership_sync_subscription((select id from a), '{"subscriptionId":"sub_25_unpaid","stripeStatus":"incomplete"}'), 'active', 'a card that fails');
select is(membership_sync_subscription((select id from a), '{"subscriptionId":"sub_25_unpaid","stripeStatus":"incomplete_expired"}'), 'active', 'never ends the account');
select is((select stripe_subscription_id from members where id = (select id from a)), null, 'or ties it to an unpaid subscription');

-- Paying for the Silver one makes them Silver, and keeps the hours.
select membership_sync_subscription((select id from a), '{"subscriptionId":"sub_25","stripeStatus":"active"}');
select is(pg_temp.tier((select id from a)), 'Hours only', 'still nothing before the invoice is paid');
select membership_apply_invoice((select id from a), jsonb_build_object('invoiceId', 'in_25', 'subscriptionId', 'sub_25', 'amountPaidCents', (select silver_price from t), 'tierId', (select silver from t)));
select is(pg_temp.tier((select id from a)), 'Silver', 'they get the tier they paid for');
select is(pg_temp.bal((select id from a)), 120 + (select monthly_free_minutes from membership_tiers where name = 'Silver')::bigint, 'and keep their hours');
select throws_like($$ select membership_checkout_prepare(null, 'Guest Before', 'before@test.local', '', (select gold from t)) $$, 'RG:already_member:%', 'a paying member still can''t buy a second one');

-- A later renewal follows the member's tier, not what was first sold.
update members set pending_tier_id = (select gold from t) where id = (select id from a);
select membership_apply_invoice((select id from a), jsonb_build_object('invoiceId', 'in_25b', 'subscriptionId', 'sub_25', 'amountPaidCents', 1, 'tierId', (select silver from t)));
select is(pg_temp.tier((select id from a)), 'Gold', 'a tier change at renewal still works');

-- At the counter.
select pos_open_shift((select owner from t), 0);
select throws_like($$ select pos_sell_membership((select owner from t), jsonb_build_object('name', 'X', 'email', 'x25@test.local', 'tierId', (select hours from t), 'months', 1, 'method', 'cash', 'amountCents', 0)) $$,
  'RG:invalid:Choose an active tier', 'hours only is never sold');
create temp table b as select * from admin_create_member((select owner from t),
  jsonb_build_object('name', 'Dated', 'email', 'dated25@test.local', 'tierId', (select hours from t), 'minutes', 90, 'validUntil', now() + interval '300 days'), 'Prize');
select pos_sell_membership((select owner from t), jsonb_build_object('name', 'Dated', 'email', 'dated25@test.local', 'tierId', (select silver from t), 'months', 1, 'method', 'cash', 'amountCents', (select silver_price from t)));
select is(pg_temp.tier((select id from b)), 'Silver', 'sold Silver at the counter');
select ok((select current_period_end < now() + interval '32 days' from members where id = (select id from b)), 'one month of Silver is one month, not added to the hours'' end date');
select is(pg_temp.bal((select id from b)), 90 + (select monthly_free_minutes from membership_tiers where name = 'Silver')::bigint, 'and keeps the hours');

-- A membership that ended can come back with hours only.
update members set status = 'ended', ended_at = now(), qr_token_hash = repeat('a', 64) where id = (select id from b);
select is((select id from admin_create_member((select owner from t), jsonb_build_object('name', 'Dated', 'email', 'dated25@test.local', 'tierId', (select hours from t), 'minutes', 30), 'Back')),
  (select id from b), 'the same record');
select results_eq($$ select status, qr_token_hash is null, current_period_end is null from members where id = (select id from b) $$, $$ values ('active', true, true) $$, 'active again, no end date, old card dead');
select is(pg_temp.tier((select id from b)), 'Hours only', 'with no membership');

select * from finish();
rollback;
