-- The Events & Tournaments page (D127, D128), from the owner's designs.
--
--   tournaments         : now also race nights and challenges (`kind`), each with a page of its own.
--                         A date or a fee can be "to be announced": then people register their
--                         interest (`sign_up = 'interest'`) instead of taking a spot.
--   tournament_interest : who asked to hear more. Not a spot, not a customer.
--   tournament_results  : the winners: first name, place, optional prize and photo.

alter table public.tournaments
  alter column starts_at drop not null,
  alter column entry_fee_cents drop not null,
  add column kind text not null default 'tournament' check (kind in ('tournament', 'event')),
  add column slug text,
  add column label text check (length(label) <= 40),
  add column tagline text check (length(tagline) <= 120),
  add column image_path text,
  add column location text not null default 'Alexandria, Sydney' check (length(trim(location)) > 0),
  add column race_format text check (length(race_format) <= 80),
  add column about text check (length(about) <= 3000),
  add column format_detail text check (length(format_detail) <= 3000),
  add column rules text check (length(rules) <= 3000),
  add column featured boolean not null default false,
  add column sign_up text not null default 'open' check (sign_up in ('open', 'interest')),
  add constraint tournaments_open_needs_details check (sign_up = 'interest' or (starts_at is not null and entry_fee_cents is not null));

comment on table public.tournaments is 'Tournaments and events (D68, D127): people sign up, or register their interest while details are to be announced';
comment on column public.tournaments.starts_at is 'Null = to be announced';
comment on column public.tournaments.entry_fee_cents is 'Null = to be announced; 0 = free';
comment on column public.tournaments.label is 'The small line above the name, e.g. "Race night"';
comment on column public.tournaments.race_format is 'One of the four facts on the page, e.g. "Qualifying + final"';

-- The page's address is made from the name once, and never changes: a shared link keeps working.
create or replace function private.tournament_slug()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_base text := coalesce(nullif(trim(both '-' from left(regexp_replace(lower(new.name), '[^a-z0-9]+', '-', 'g'), 60)), ''), 'event');
begin
  if tg_op = 'UPDATE' then
    new.slug := old.slug;
  elsif v_base = 'winners' or exists (select 1 from public.tournaments where slug = v_base) then
    new.slug := v_base || '-' || left(new.id::text, 8);
  else
    new.slug := v_base;
  end if;
  return new;
end;
$$;

update public.tournaments
   set slug = coalesce(nullif(trim(both '-' from left(regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'), 60)), ''), 'event') || '-' || left(id::text, 8);
alter table public.tournaments alter column slug set not null, add constraint tournaments_slug_key unique (slug);
-- The trigger always sets it; the default only lets an insert leave it out.
alter table public.tournaments alter column slug set default '';
create trigger tournaments_slug before insert or update of slug on public.tournaments
  for each row execute function private.tournament_slug();

-- A spot can only be taken where spots are on offer, online or at the counter.
create or replace function private.check_tournament_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.tournaments where id = new.tournament_id and sign_up = 'interest') then
    perform private.fail('tournament_interest_only', 'Sign-ups aren''t open yet. Register your interest and we''ll let you know.');
  end if;
  return new;
end;
$$;
create trigger tournament_entries_open before insert on public.tournament_entries
  for each row execute function private.check_tournament_entry();

create table public.tournament_interest (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 100),
  email extensions.citext not null check (length(email::text) <= 254),
  created_at timestamptz not null default now(),
  unique (tournament_id, email)
);
comment on table public.tournament_interest is 'People who asked to hear about a tournament or event (D127). It reserves nothing.';

create table public.tournament_results (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  place int not null check (place between 1 and 100),
  first_name text not null check (first_name ~ '^\S{1,30}$'),
  prize text check (length(prize) <= 80),
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tournament_id, place)
);
comment on table public.tournament_results is 'The winners (D128). Public, so a first name only, never a surname.';

create trigger tournament_results_updated_at before update on public.tournament_results
  for each row execute function private.set_updated_at();
create trigger tournament_results_audit after insert or update or delete on public.tournament_results
  for each row execute function private.audit_config_change();

alter table public.tournament_interest enable row level security;
alter table public.tournament_results enable row level security;
revoke insert, update, delete, truncate on public.tournament_interest, public.tournament_results from anon, authenticated;
create policy "staff read tournament interest" on public.tournament_interest
  for select to authenticated using ((select private.is_staff()));
create policy "anyone reads results of published tournaments" on public.tournament_results
  for select to anon, authenticated
  using (exists (select 1 from public.tournaments t where t.id = tournament_id and t.published));

-- What the owner's designs show, all still "details coming soon".
insert into public.tournaments (kind, name, label, tagline, blurb, about, spots, published, featured, sign_up, sort, starts_at, entry_fee_cents)
select v.kind, v.name, v.label, v.tagline, v.blurb, v.about, 16, true, v.featured, 'interest', v.sort, null, null
from (values
  ('tournament', 'Racegrounds Cup', 'Racegrounds tournament', 'Take your place on the grid.', 'A competitive sim racing experience at Racegrounds.',
   'Race the community and put your skills to the test. Full event details will be announced before entries open.', true, 1),
  ('event', 'Community Race Night', 'Race night', 'Good racing. Great company.', null, null, false, 2),
  ('event', 'Hot Lap Challenge', 'Lap challenge', 'One track. Your fastest lap.', null, null, false, 3)
) as v (kind, name, label, tagline, blurb, about, featured, sort);
