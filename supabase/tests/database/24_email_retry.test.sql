-- Step 74: a waiting email keeps its message so it can be retried; a sent one keeps nothing.
begin;
select plan(5);

select has_column('email_log', 'next_attempt_at', 'a failed email records when to try again');
select col_default_is('email_log', 'attempts', '1', 'the first send is try 1');

select lives_ok(
  $$ insert into email_log (to_address, template, entity, entity_id, status, subject, body) values ('a@test.local', 'booking_confirmed', 'bookings', 'retry-db-1', 'failed', 'S', 'B') $$,
  'a failed email keeps its message to be sent again');
select throws_ok(
  $$ insert into email_log (to_address, template, entity, entity_id, status, subject, body) values ('a@test.local', 'booking_confirmed', 'bookings', 'retry-db-2', 'sent', 'S', 'B') $$,
  '23514', null, 'a sent email can''t keep its message (it may hold a private link)');
select throws_ok(
  $$ update email_log set status = 'sent' where entity_id = 'retry-db-1' $$,
  '23514', null, 'marking it sent means clearing the message too');

select * from finish();
rollback;
