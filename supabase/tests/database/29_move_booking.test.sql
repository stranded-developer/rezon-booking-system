-- D137: staff move a confirmed booking to another time. Everything here is rolled back.
begin;
select plan(27);

update public.opening_hours set open_time = '10:00', close_time = '21:00', closed = false;
delete from public.booking_blocks;

insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-00000029a001', 'mv-owner@test.local', 'authenticated', 'authenticated');
insert into staff (id, auth_user_id, display_name, role, pin_hash) values
  ('00000000-0000-0000-0000-00000029b001', '00000000-0000-0000-0000-00000029a001', 'M Owner', 'superadmin', 'x');
insert into customers (id, name, email) values ('00000000-0000-0000-0000-00000029f001', 'Moving Mo', 'mo29@test.local');
insert into resource_types (id, key, name, base_rate_cents, min_minutes, sort) values
  ('00000000-0000-0000-0000-000000290001', 'pgtap_move', 'pgTAP Move', 6000, 15, 990);
insert into resources (id, resource_type_id, label, sort, active) values
  ('00000000-0000-0000-0000-00000029c001', '00000000-0000-0000-0000-000000290001', 'M 1', 1, true),
  ('00000000-0000-0000-0000-00000029c002', '00000000-0000-0000-0000-000000290001', 'M 2', 2, true),
  ('00000000-0000-0000-0000-00000029c003', '00000000-0000-0000-0000-000000290001', 'M 3', 3, true),
  ('00000000-0000-0000-0000-00000029c004', '00000000-0000-0000-0000-000000290001', 'M off', 4, false);

create function pg_temp.at(t text) returns timestamptz language sql as $$ select ('2030-01-15 ' || t)::timestamp at time zone 'Australia/Sydney' $$;
-- One-hour booking n on resource r.
create function pg_temp.book(n int, r int, t text, p_status text default 'confirmed', lead int default null, party int default 1) returns void language sql as $$
  insert into public.bookings (id, resource_id, customer_id, period, status, hold_expires_at, total_cents, gst_cents, pricing_snapshot, group_lead_id, party_size)
  values (('00000000-0000-0000-0000-0000290000' || lpad(n::text, 2, '0'))::uuid, ('00000000-0000-0000-0000-00000029c00' || r)::uuid, '00000000-0000-0000-0000-00000029f001',
          tstzrange(pg_temp.at(t), pg_temp.at(t) + interval '1 hour', '[)'), p_status,
          case when p_status = 'held' then pg_temp.at('09:30') end, case when lead is null then 6000 else 0 end, case when lead is null then private.gst_of(6000) else 0 end, '{}',
          case when lead is not null then ('00000000-0000-0000-0000-0000290000' || lpad(lead::text, 2, '0'))::uuid end, party)
$$;
create function pg_temp.b(n int) returns public.bookings language sql as $$ select * from public.bookings where id = ('00000000-0000-0000-0000-0000290000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.mv(n int, t text) returns public.bookings language sql as $$
  select public.booking_move(('00000000-0000-0000-0000-0000290000' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-0000-0000-00000029b001', pg_temp.at(t), pg_temp.at('09:00'))
$$;
create function pg_temp.opt(n int, t text) returns boolean language sql as $$
  select free from public.booking_move_options(('00000000-0000-0000-0000-0000290000' || lpad(n::text, 2, '0'))::uuid, '2030-01-15', pg_temp.at('09:00')) where start_time = t
$$;

-- ── 5 pm becomes 8 pm ──────────────────────────────────────────────────────
select pg_temp.book(1, 1, '17:00');
create temp table was as select * from pg_temp.b(1);
select is(pg_temp.opt(1, '20:00'), true, '20:00 is offered: it ends at closing');
select is(pg_temp.opt(1, '20:30'), null, '20:30 is not: it would run past closing');
select is(pg_temp.opt(1, '17:00'), null, 'nor the time it already has');
select lives_ok($$ select pg_temp.mv(1, '20:00') $$, 'the booking moves');
select is(lower((pg_temp.b(1)).period), pg_temp.at('20:00'), 'to the new start');
select is(upper((pg_temp.b(1)).period), pg_temp.at('21:00'), 'at the same length');
select ok((select w.ref = n.ref and w.total_cents = n.total_cents and w.resource_id = n.resource_id and n.status = 'confirmed' from was w, pg_temp.b(1) n), 'same code, price, simulator and status');
select is((pg_temp.b(1)).move_count, 1, 'and counts the move');
select is((select count(*)::int from audit_log where action = 'booking.move' and entity_id = (pg_temp.b(1)).id::text and actor_staff_id = '00000000-0000-0000-0000-00000029b001'), 1, 'the audit log names who moved it');
select lives_ok($$ select pg_temp.book(2, 1, '17:00') $$, 'the old time can be booked again');

-- ── Taken times ────────────────────────────────────────────────────────────
select lives_ok($$ select pg_temp.mv(2, '20:00') $$, 'if its own simulator is taken, it takes another');
select is((pg_temp.b(2)).resource_id::text, '00000000-0000-0000-0000-00000029c002', 'the next free one');
select pg_temp.book(3, 3, '20:00', 'held');
select pg_temp.book(4, 1, '12:00');
select is(pg_temp.opt(4, '20:00'), false, 'with every simulator taken (one by a customer paying now) the time is not free');
select throws_like($$ select pg_temp.mv(4, '20:00') $$, '%slot_taken%', 'and moving there is refused');
select throws_like($$ select pg_temp.mv(4, '19:30') $$, '%slot_taken%', 'so is a time that runs into them');
select is(lower((pg_temp.b(4)).period), pg_temp.at('12:00'), 'a refused move leaves the booking where it was');
select lives_ok($$ select pg_temp.mv(4, '12:30') $$, 'a booking can move onto part of its own old time');

-- ── Groups ─────────────────────────────────────────────────────────────────
select pg_temp.book(5, 1, '15:00', party => 2);
select pg_temp.book(6, 2, '15:00', lead => 5);
select pg_temp.book(7, 1, '16:00');
select lives_ok($$ select pg_temp.mv(5, '15:30') $$, 'a group moves as one, where one of its simulators is taken');
select results_eq($$ select resource_id::text, lower(period) from bookings where id in ((pg_temp.b(5)).id, (pg_temp.b(6)).id) order by id $$,
  $$ values ('00000000-0000-0000-0000-00000029c003', pg_temp.at('15:30')), ('00000000-0000-0000-0000-00000029c002', pg_temp.at('15:30')) $$, 'each on a simulator of their own');
select throws_like($$ select pg_temp.mv(6, '18:00') $$, '%part_of_group%', 'one person of a group is not moved alone');

-- ── What is refused ────────────────────────────────────────────────────────
select throws_like($$ select pg_temp.mv(7, '08:30') $$, '%invalid_time%', 'a time that has passed');
select throws_like($$ select pg_temp.mv(7, '09:30') $$, '%outside_opening_hours%', 'before opening');
select throws_like($$ select pg_temp.mv(7, '18:10') $$, '%invalid_time%', 'off the half hour');
update bookings set status = 'cancelled', cancelled_at = now() where id = (pg_temp.b(7)).id;
select throws_like($$ select pg_temp.mv(7, '18:00') $$, '%not_movable%', 'a cancelled booking');

-- ── Closed to online booking: shown, still allowed for staff ───────────────
insert into booking_blocks (on_date, start_time, end_time) values ('2030-01-15', '18:00', '19:00');
select is((select closed_online from booking_move_options((pg_temp.b(1)).id, '2030-01-15', pg_temp.at('09:00')) where start_time = '18:00'), true, 'a closed time says so');

-- ── Who may call it: the API's login, nobody else ──────────────────────────
set local role service_role;
select lives_ok($$ select public.booking_move('00000000-0000-0000-0000-000029000001', '00000000-0000-0000-0000-00000029b001', '2030-01-15 18:00+11', '2030-01-15 09:00+11') $$, 'the API can move a booking, into a closed time too');
reset role;
select ok(not has_function_privilege('anon', 'public.booking_move(uuid, uuid, timestamptz, timestamptz)', 'execute')
      and not has_function_privilege('authenticated', 'public.booking_move(uuid, uuid, timestamptz, timestamptz)', 'execute'), 'the public cannot');

select * from finish();
rollback;
