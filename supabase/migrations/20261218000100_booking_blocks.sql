-- Times closed to online booking (D132).
--
-- The back office can take a stretch of time off the booking website: on one date ("12:00–17:00
-- this Friday") or on the same day every week ("every Friday 12:00–17:00", from a date and until a
-- date if wanted), for everything or for one kind of thing (simulators, billiards).
--
-- Only online bookings are stopped. Staff still take walk-ins at the counter, and bookings already
-- made in that time stay as they are: the back office shows how many there are.

create table public.booking_blocks (
  id uuid primary key default gen_random_uuid(),
  resource_type_id uuid references public.resource_types (id) on delete cascade,  -- null = everything
  on_date date,                                                                    -- one day …
  day_of_week smallint check (day_of_week between 1 and 7),                       -- … or every week (ISO, 1 = Monday)
  from_date date,                                                                  -- every week: from (null = now on)
  until_date date,                                                                 -- every week: until (null = no end)
  start_time time not null,
  end_time time not null,                                                          -- may be 24:00
  note text check (note is null or length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint booking_blocks_one_kind check ((on_date is null) <> (day_of_week is null)),
  constraint booking_blocks_range_only_weekly check (on_date is null or (from_date is null and until_date is null)),
  constraint booking_blocks_dates_in_order check (from_date is null or until_date is null or until_date >= from_date),
  constraint booking_blocks_times_in_order check (end_time > start_time)
);
comment on table public.booking_blocks is 'Times the booking website does not sell (D132); the counter is not affected';
create trigger booking_blocks_updated_at before update on public.booking_blocks
  for each row execute function private.set_updated_at();
create trigger booking_blocks_audit after insert or update or delete on public.booking_blocks
  for each row execute function private.audit_config_change();
alter table public.booking_blocks enable row level security;
revoke all on public.booking_blocks from anon, authenticated;

-- The blocks that apply to one kind of thing on one local date.
create or replace function public.booking_blocks_on(p_resource_type uuid, p_date date)
returns setof public.booking_blocks
language sql
stable
set search_path = ''
as $$
  select b.*
    from public.booking_blocks b
   where (b.resource_type_id is null or b.resource_type_id = p_resource_type)
     and (b.on_date = p_date
          or (b.day_of_week = extract(isodow from p_date)::int
              and (b.from_date is null or p_date >= b.from_date)
              and (b.until_date is null or p_date <= b.until_date)))
   order by b.start_time;
$$;

-- Whether one block covers a booking of one kind of thing. The venue closes by midnight, so a
-- booking sits on one local date (its end may be 24:00).
create or replace function private.block_covers(b public.booking_blocks, p_resource_type uuid, p_start timestamptz, p_end timestamptz)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_tz text := (select timezone from public.venue_settings where id = 1);
  v_local_start timestamp := p_start at time zone v_tz;
  v_day date := v_local_start::date;
begin
  return (b.resource_type_id is null or b.resource_type_id = p_resource_type)
     and (b.on_date = v_day
          or (b.day_of_week = extract(isodow from v_day)::int
              and (b.from_date is null or v_day >= b.from_date)
              and (b.until_date is null or v_day <= b.until_date)))
     and b.start_time::interval < (p_end at time zone v_tz) - v_day::timestamp
     and v_local_start - v_day::timestamp < b.end_time::interval;
end;
$$;

create or replace function private.booking_blocked(p_resource uuid, p_start timestamptz, p_end timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.booking_blocks b, public.resources r
     where r.id = p_resource and private.block_covers(b, r.resource_type_id, p_start, p_end)
  );
$$;

-- Every online booking is made by booking_hold, which inserts it as 'held' (the lead, and one per
-- extra person). Checking here covers all of them, whatever the API asked.
create or replace function private.refuse_blocked_booking()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.booking_blocked(new.resource_id, lower(new.period), upper(new.period)) then
    perform private.fail('time_blocked', 'That time can''t be booked online. Please choose another time.');
  end if;
  return new;
end;
$$;
create trigger bookings_refuse_blocked before insert on public.bookings
  for each row when (new.status = 'held') execute function private.refuse_blocked_booking();

-- For the back office: bookings still to come that a block covers (they are kept, D132).
create or replace function public.booking_block_clashes()
returns table (block_id uuid, bookings int)
language sql
stable
set search_path = ''
as $$
  select b.id,
         (select count(*)::int
            from public.bookings k
            join public.resources r on r.id = k.resource_id
           where k.status in ('held', 'confirmed', 'arrived')
             and (k.status <> 'held' or k.hold_expires_at > now())
             and upper(k.period) > now()
             and private.block_covers(b, r.resource_type_id, lower(k.period), upper(k.period)))
    from public.booking_blocks b;
$$;

revoke all on function public.booking_blocks_on(uuid, date) from public, anon, authenticated;
revoke all on function public.booking_block_clashes() from public, anon, authenticated;
revoke all on function private.booking_blocked(uuid, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function private.block_covers(public.booking_blocks, uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.booking_blocks_on(uuid, date) to service_role;
grant execute on function public.booking_block_clashes() to service_role;
-- The API inserts bookings as service_role, so the check it triggers must be callable by it.
grant execute on function private.booking_blocked(uuid, timestamptz, timestamptz) to service_role;
grant execute on function private.block_covers(public.booking_blocks, uuid, timestamptz, timestamptz) to service_role;
