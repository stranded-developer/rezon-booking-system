-- D132: times closed to online booking, on one date or every week, for everything or one kind.
begin;
select plan(26);

insert into public.customers (id, name, email) values ('00000000-0000-0000-0000-00000000c261', 'Block Guest', 'block26@test.local');

create temp table t as select
  (select id from resource_types where key = 'sim') as sim_type,
  (select id from resource_types where key = 'billiard') as pool_type,
  (select r.id from resources r join resource_types rt on rt.id = r.resource_type_id where rt.key = 'sim' order by r.sort, r.id limit 1) as sim,
  (select r.id from resources r join resource_types rt on rt.id = r.resource_type_id where rt.key = 'billiard' order by r.sort, r.id limit 1) as pool;

-- A held booking from local Sydney times on a far-off Friday (2098-03-07; the week after is 2098-03-14).
create function pg_temp.hold(p_resource uuid, p_day date, p_from time, p_to time) returns void language sql as $$
  insert into public.bookings (resource_id, customer_id, period, status, hold_expires_at)
  values (p_resource, '00000000-0000-0000-0000-00000000c261',
          tstzrange((p_day + p_from) at time zone 'Australia/Sydney', (p_day + p_to) at time zone 'Australia/Sydney', '[)'),
          'held', now() + interval '30 min');
$$;
grant execute on function pg_temp.hold(uuid, date, time, time) to public;
grant select on t to service_role;

select is(extract(isodow from date '2098-03-07')::int, 5, '2098-03-07 is a Friday');

-- ── One date, everything ───────────────────────────────────────────────────
insert into booking_blocks (on_date, start_time, end_time, note) values ('2098-03-07', '12:00', '17:00', 'Private event');

select throws_like($$ select pg_temp.hold((select pool from t), '2098-03-07', '12:30', '13:00') $$, '%time_blocked%', 'billiards inside the closed time is refused');
select throws_like($$ select pg_temp.hold((select sim from t), '2098-03-07', '16:30', '17:30') $$, '%time_blocked%', 'a booking running into it is refused');
select throws_like($$ select pg_temp.hold((select sim from t), '2098-03-07', '11:00', '18:00') $$, '%time_blocked%', 'a booking around it is refused');
select lives_ok($$ select pg_temp.hold((select pool from t), '2098-03-07', '11:30', '12:00') $$, 'up to the start is fine');
select lives_ok($$ select pg_temp.hold((select pool from t), '2098-03-07', '17:00', '17:30') $$, 'from the end is fine');
select lives_ok($$ select pg_temp.hold((select pool from t), '2098-03-14', '12:30', '13:00') $$, 'a one-day block leaves the next week alone');

-- ── Every Friday, simulators only, from 2098-03-14 until 2098-03-28 ─────────────
insert into booking_blocks (resource_type_id, day_of_week, from_date, until_date, start_time, end_time)
select sim_type, 5, '2098-03-14', '2098-03-28', '18:00', '24:00' from t;

select throws_like($$ select pg_temp.hold((select sim from t), '2098-03-21', '22:00', '23:00') $$, '%time_blocked%', 'a simulator on a Friday in range is refused');
select throws_like($$ select pg_temp.hold((select sim from t), '2098-03-28', '23:30', '24:00') $$, '%time_blocked%', 'up to midnight on the last Friday is refused');
select lives_ok($$ select pg_temp.hold((select pool from t), '2098-03-21', '19:00', '20:00') $$, 'billiards are not affected');
select lives_ok($$ select pg_temp.hold((select sim from t), '2098-03-20', '19:00', '20:00') $$, 'a Thursday is not affected');
select lives_ok($$ select pg_temp.hold((select sim from t), '2098-03-07', '19:00', '20:00') $$, 'before "from" is not affected');
select lives_ok($$ select pg_temp.hold((select sim from t), '2098-04-04', '19:00', '20:00') $$, 'after "until" is not affected');

select is((select count(*)::int from booking_blocks_on((select sim_type from t), '2098-03-21')), 1, 'booking_blocks_on: the weekly block on a Friday in range');
select is((select count(*)::int from booking_blocks_on((select pool_type from t), '2098-03-07')), 1, 'booking_blocks_on: billiards see only the everything block');
select is((select count(*)::int from booking_blocks_on((select sim_type from t), '2098-03-20')), 0, 'booking_blocks_on: nothing on a Thursday');

-- ── Bookings already made are kept, and counted for the back office ────────────
select pg_temp.hold((select sim from t), '2098-05-01', '14:00', '15:00');
insert into booking_blocks (on_date, start_time, end_time) values ('2098-05-01', '13:00', '16:00');
select is((select bookings from booking_block_clashes() c join booking_blocks b on b.id = c.block_id where b.on_date = '2098-05-01'), 1,
  'a block added over an existing booking counts it');
select is((select count(*)::int from bookings where customer_id = '00000000-0000-0000-0000-00000000c261'
           and lower(period) = ('2098-05-01'::date + time '14:00') at time zone 'Australia/Sydney' and status = 'held'), 1, 'and the booking is kept');

-- ── Rules on the table itself ─────────────────────────────────────────────
select throws_ok($$ insert into booking_blocks (on_date, day_of_week, start_time, end_time) values ('2098-03-07', 5, '12:00', '13:00') $$,
  '23514', null, 'one date or every week, not both');
select throws_ok($$ insert into booking_blocks (start_time, end_time) values ('12:00', '13:00') $$, '23514', null, 'one of them is needed');
select throws_ok($$ insert into booking_blocks (on_date, start_time, end_time) values ('2098-03-07', '13:00', '12:00') $$, '23514', null, 'the end is after the start');
select throws_ok($$ insert into booking_blocks (on_date, from_date, start_time, end_time) values ('2098-03-07', '2098-03-01', '12:00', '13:00') $$,
  '23514', null, 'from/until are for every week only');

-- ── As the API: it books and counts as service_role ─────────────────────────
set local role service_role;
select throws_like($$ select pg_temp.hold((select pool from t), '2098-03-07', '13:00', '13:30') $$, '%time_blocked%', 'service_role: the check runs and refuses');
select lives_ok($$ select * from booking_block_clashes() $$, 'service_role: can count bookings');
reset role;

-- ── Not for the public ────────────────────────────────────────────────────
set local role anon;
select throws_ok($$ select * from booking_blocks $$, '42501', null, 'anon cannot read closed times');
select throws_ok($$ select * from booking_block_clashes() $$, '42501', null, 'anon cannot count bookings');
reset role;

select * from finish();
rollback;
