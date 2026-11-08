-- Free races per month (D119): Silver 2, Gold 4, Diamond 8, a race being one 30-minute session.
-- The live tiers had been set to twice that (120 / 240 / 480 minutes). Locally the seed already
-- has these numbers and inserts the tiers after the migrations run, so this changes nothing there.
-- The roll-over cap is left as it is. Members keep the balance they already have; the new amount
-- is what their next monthly top-up adds.
update public.membership_tiers set monthly_free_minutes = 60 where name = 'Silver';
update public.membership_tiers set monthly_free_minutes = 120 where name = 'Gold';
update public.membership_tiers set monthly_free_minutes = 240 where name = 'Diamond';
