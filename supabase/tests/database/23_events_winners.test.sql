-- D127, D128: events and tournaments with details to come, registering interest, and winners.
begin;
select plan(17);

select results_eq(
  $$ select name, kind, sign_up, starts_at is null, entry_fee_cents is null from tournaments where slug in ('racegrounds-cup', 'community-race-night', 'hot-lap-challenge') order by sort $$,
  $$ values ('Racegrounds Cup', 'tournament', 'interest', true, true), ('Community Race Night', 'event', 'interest', true, true), ('Hot Lap Challenge', 'event', 'interest', true, true) $$,
  'the three in the owner''s designs, details to be announced'
);

insert into tournaments (id, name, starts_at, spots, entry_fee_cents, published) values
  ('00000000-0000-0000-0000-0000000023a1', 'Slug  Test: Cup!', now() + interval '9 days', 4, 0, true),
  ('00000000-0000-0000-0000-0000000023a2', 'Slug Test Cup', now() + interval '9 days', 4, 0, false),
  ('00000000-0000-0000-0000-0000000023a3', 'Winners', now() + interval '9 days', 4, 0, true);
select is((select slug from tournaments where id = '00000000-0000-0000-0000-0000000023a1'), 'slug-test-cup', 'the address comes from the name');
select is((select slug from tournaments where id = '00000000-0000-0000-0000-0000000023a2'), 'slug-test-cup-00000000', 'a second one with that name gets its own address');
select isnt((select slug from tournaments where id = '00000000-0000-0000-0000-0000000023a3'), 'winners', 'the winners page keeps its address');
update tournaments set name = 'Renamed', slug = 'other' where id = '00000000-0000-0000-0000-0000000023a1';
select is((select slug from tournaments where id = '00000000-0000-0000-0000-0000000023a1'), 'slug-test-cup', 'a shared link survives a rename');

select throws_ok($$ insert into tournaments (name, spots) values ('No date', 4) $$, '23514', null, 'open sign-ups need a date and a fee');
select lives_ok($$ insert into tournaments (name, spots, sign_up) values ('No date', 4, 'interest') $$, 'registering interest does not');

-- A spot can't be taken before sign-ups open.
select throws_like(
  $$ select tournament_hold(jsonb_build_object('tournamentId', (select id from tournaments where slug = 'racegrounds-cup'), 'customer', jsonb_build_object('name', 'A', 'email', 'a@test.local'),
       'totalCents', 0, 'gstCents', 0, 'pricing', '{}'::jsonb, 'cancelTokenHash', repeat('a', 64))) $$,
  '%tournament_interest_only%', 'no spots while details are to come');
select lives_ok(
  $$ select tournament_hold(jsonb_build_object('tournamentId', '00000000-0000-0000-0000-0000000023a1', 'customer', jsonb_build_object('name', 'A', 'email', 'a@test.local'),
       'totalCents', 0, 'gstCents', 0, 'pricing', '{}'::jsonb, 'cancelTokenHash', repeat('a', 64))) $$,
  'an open one still takes sign-ups');

insert into tournament_interest (tournament_id, name, email) values ('00000000-0000-0000-0000-0000000023a1', 'Zoe', 'zoe@test.local');
select throws_ok($$ insert into tournament_interest (tournament_id, name, email) values ('00000000-0000-0000-0000-0000000023a1', 'Zoe', 'ZOE@test.local') $$, '23505', null, 'one person is listed once');

insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-00000000a023', 'owner23@test.local', 'authenticated', 'authenticated');
insert into staff (id, auth_user_id, display_name, role, pin_hash) values ('00000000-0000-0000-0000-00000000b023', '00000000-0000-0000-0000-00000000a023', 'Owner', 'superadmin', 'x');
select set_config('request.headers', json_build_object('x-rg-actor', '00000000-0000-0000-0000-00000000b023')::text, true);
insert into tournament_results (tournament_id, place, first_name) values
  ('00000000-0000-0000-0000-0000000023a1', 1, 'Sam'), ('00000000-0000-0000-0000-0000000023a2', 1, 'Hidden');
select throws_ok($$ insert into tournament_results (tournament_id, place, first_name) values ('00000000-0000-0000-0000-0000000023a1', 2, 'Sam Smith') $$, '23514', null, 'no surnames');
select throws_ok($$ insert into tournament_results (tournament_id, place, first_name) values ('00000000-0000-0000-0000-0000000023a1', 1, 'Ali') $$, '23505', null, 'one winner per place');
select is((select count(*) from audit_log where entity = 'tournament_results' and action = 'tournament_results.insert' and actor_staff_id = '00000000-0000-0000-0000-00000000b023'), 2::bigint, 'winners are audited');

set local role anon;
select is((select count(*) from tournament_interest), 0::bigint, 'the public can''t read who is interested');
select results_eq($$ select first_name from tournament_results where tournament_id in ('00000000-0000-0000-0000-0000000023a1', '00000000-0000-0000-0000-0000000023a2') $$, $$ values ('Sam') $$, 'only winners of published tournaments are public');
select throws_ok($$ insert into tournament_interest (tournament_id, name, email) values ('00000000-0000-0000-0000-0000000023a1', 'X', 'x@test.local') $$, '42501', null, 'only the API writes interest');
select throws_ok($$ insert into tournament_results (tournament_id, place, first_name) values ('00000000-0000-0000-0000-0000000023a1', 3, 'X') $$, '42501', null, 'only the API writes winners');
reset role;
select * from finish();
rollback;
