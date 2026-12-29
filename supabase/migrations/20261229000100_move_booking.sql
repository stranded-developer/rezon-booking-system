-- D137: the back office can move a confirmed booking to another time ("it was 5 pm, make it 8 pm").
--
-- The booking itself moves: same code, same customer link, same payment, same length. Its old time
-- is free again in the same step. Nothing is charged or refunded. A group (D106) moves together.

alter table public.bookings add column move_count int not null default 0 check (move_count >= 0);
comment on column public.bookings.move_count is
  'D137: times staff moved it. Numbers the "moved" emails and calendar updates, so none is mistaken for a repeat.';

-- The resources a booking (and its group, lead first) would sit on if it started at p_start: each
-- keeps its own when that is free, otherwise takes the next free one of the same kind.
-- Null when there isn't one for everybody.
create or replace function private.booking_move_resources(p_booking uuid, p_start timestamptz, p_now timestamptz)
returns uuid[]
language plpgsql
stable
set search_path = ''
as $$
declare
  st public.venue_settings := private.settings();
  b public.bookings;
  v_type uuid;
  v_period tstzrange;
  v_own uuid[];
  v_free uuid[];
  v_spare uuid[];
  v_result uuid[] := '{}';
  v_one uuid;
begin
  select * into b from public.bookings where id = p_booking;
  select resource_type_id into v_type from public.resources where id = b.resource_id;
  v_period := tstzrange(p_start, p_start + (upper(b.period) - lower(b.period)), '[)');
  select array_agg(k.resource_id order by k.group_lead_id nulls first, k.id) into v_own
    from public.bookings k where k.id = b.id or (k.group_lead_id = b.id and k.status = 'confirmed');

  select coalesce(array_agg(r.id order by r.sort, r.label, r.id), '{}') into v_free
    from public.resources r
   where r.resource_type_id = v_type and r.active
     and not exists (
       select 1 from public.bookings k
        where k.resource_id = r.id and k.period && v_period
          and k.id <> b.id and k.group_lead_id is distinct from b.id
          and (k.status in ('confirmed', 'arrived') or (k.status = 'held' and k.hold_expires_at > p_now)))
     -- A walk-in on it now: until its package ends, or for as long as online bookings keep clear of now.
     and not exists (
       select 1 from public.sessions s
        where s.resource_id = r.id and s.status = 'open' and s.kind = 'walk_in'
          and p_start < greatest(coalesce(s.package_ends_at, p_now), p_now + make_interval(mins => st.online_cutoff_minutes)));

  -- Spare ones exclude the group's own, so two of a group never swap (the overlap rule would refuse it).
  select coalesce(array_agg(x order by n), '{}') into v_spare
    from unnest(v_free) with ordinality f(x, n) where x <> all (v_own);
  foreach v_one in array v_own loop
    if v_one = any (v_free) then
      v_result := v_result || v_one;
    elsif cardinality(v_spare) > 0 then
      v_result := v_result || v_spare[1];
      v_spare := v_spare[2:];
    else
      return null;
    end if;
  end loop;
  return v_result;
end;
$$;

-- The start times on one venue date a booking could move to, for the back office to choose from.
create or replace function public.booking_move_options(p_booking uuid, p_date date, p_now timestamptz default now())
returns table (start_time text, free boolean, closed_online boolean)
language sql
stable
set search_path = ''
as $$
  select to_char(t.local_start, 'HH24:MI'),
         private.booking_move_resources(b.id, t.starts, p_now) is not null,
         private.booking_blocked(b.resource_id, t.starts, t.starts + (upper(b.period) - lower(b.period)))
    from public.bookings b
    cross join private.settings() st
    join public.opening_hours h on h.day_of_week = extract(isodow from p_date)::int and not h.closed
    cross join lateral generate_series(p_date::timestamp, p_date + interval '23 hours 59 minutes', make_interval(mins => st.session_minutes)) g(local_start)
    cross join lateral (select g.local_start, g.local_start at time zone st.timezone as starts) t
   where b.id = p_booking
     and t.local_start >= p_date + h.open_time
     and (t.starts + (upper(b.period) - lower(b.period))) at time zone st.timezone <= p_date + h.close_time
     and t.starts > p_now
     and t.starts <> lower(b.period)
   order by t.local_start;
$$;

create or replace function public.booking_move(p_booking uuid, p_staff uuid, p_start timestamptz, p_now timestamptz default now())
returns public.bookings
language plpgsql
set search_path = ''
as $$
declare
  st public.venue_settings := private.settings();
  b public.bookings;
  v_lead_ref text;
  v_hours public.opening_hours;
  v_period tstzrange;
  v_local_start timestamp;
  v_local_end timestamp;
  v_ids uuid[];
  v_resources uuid[];
  v_moved public.bookings;
begin
  if p_staff is null then
    perform private.fail('forbidden', 'Only staff can move a booking');
  end if;
  perform public.expire_stale_holds(p_now);
  select * into b from public.bookings where id = p_booking for update;
  if b.id is null then
    perform private.fail('not_found', 'Booking not found');
  end if;
  if b.group_lead_id is not null then
    select ref into v_lead_ref from public.bookings where id = b.group_lead_id;
    perform private.fail('part_of_group', format('This simulator is part of group booking %s. Change that booking instead.', v_lead_ref));
  end if;
  if b.status <> 'confirmed' then
    perform private.fail('not_movable', 'Only confirmed bookings can be moved');
  end if;
  if p_start is null then
    perform private.fail('invalid', 'Choose the new time');
  end if;
  if p_start = lower(b.period) then
    perform private.fail('invalid', 'The booking is already at that time');
  end if;
  if p_start <= p_now then
    perform private.fail('invalid_time', 'That time has already passed');
  end if;

  v_period := tstzrange(p_start, p_start + (upper(b.period) - lower(b.period)), '[)');
  v_local_start := lower(v_period) at time zone st.timezone;
  v_local_end := upper(v_period) at time zone st.timezone;
  if extract(second from v_local_start) <> 0
     or (extract(hour from v_local_start)::int * 60 + extract(minute from v_local_start)::int) % st.session_minutes <> 0 then
    perform private.fail('invalid_time', format('Bookings start on a %s-minute mark, e.g. on the hour', st.session_minutes));
  end if;
  select * into v_hours from public.opening_hours where day_of_week = extract(isodow from v_local_start)::int;
  if v_hours.day_of_week is null or v_hours.closed
     or v_local_start::time < v_hours.open_time
     or v_local_end > v_local_start::date + v_hours.close_time then
    perform private.fail('outside_opening_hours', 'That time is outside opening hours');
  end if;

  -- The same order as booking_move_resources gives its answer in.
  perform 1 from public.bookings where group_lead_id = b.id for update;
  select array_agg(k.id order by k.group_lead_id nulls first, k.id) into v_ids
    from public.bookings k where k.id = b.id or (k.group_lead_id = b.id and k.status = 'confirmed');
  v_resources := private.booking_move_resources(b.id, p_start, p_now);
  if v_resources is null then
    perform private.fail('slot_taken', 'That time is taken. Please choose another.');
  end if;

  begin
    for i in 1 .. cardinality(v_ids) loop
      update public.bookings
         set period = v_period, resource_id = v_resources[i], move_count = move_count + 1
       where id = v_ids[i];
    end loop;
  exception when exclusion_violation then
    perform private.fail('slot_taken', 'Someone has just booked that time. Please choose another.');
  end;

  select * into v_moved from public.bookings where id = b.id;
  insert into public.audit_log (actor_staff_id, action, entity, entity_id, before, after)
  values (p_staff, 'booking.move', 'bookings', b.id::text,
          jsonb_build_object('period', b.period, 'resource_id', b.resource_id),
          jsonb_build_object('ref', b.ref, 'period', v_moved.period, 'resource_id', v_moved.resource_id, 'resource_ids', to_jsonb(v_resources)));
  return v_moved;
end;
$$;

revoke all on function private.booking_move_resources(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.booking_move_options(uuid, date, timestamptz) from public, anon, authenticated;
revoke all on function public.booking_move(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function private.booking_move_resources(uuid, timestamptz, timestamptz) to service_role;
grant execute on function public.booking_move_options(uuid, date, timestamptz) to service_role;
grant execute on function public.booking_move(uuid, uuid, timestamptz, timestamptz) to service_role;
