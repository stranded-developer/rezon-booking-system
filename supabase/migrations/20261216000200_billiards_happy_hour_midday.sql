-- The billiards happy hour was saved as starting at 12:00 am instead of 12:00 pm (owner, 2026-12-15).
-- Only a window that runs from midnight to 3 pm on billiards is touched, so one the owner has
-- already corrected, or any other, is left alone. On the live database it is saved for every kind of
-- table (null), which includes billiards.
update public.rate_bands b set start_time = '12:00'
  from public.resource_types rt
 where rt.id = b.resource_type_id and rt.key = 'billiard' and b.active and b.start_time = '00:00' and b.end_time = '15:00';

update public.happy_hours h set start_time = '12:00'
 where h.active and h.start_time = '00:00' and h.end_time = '15:00'
   and (h.resource_type_ids is null or h.resource_type_ids = array(select id from public.resource_types where key = 'billiard'));
