-- The codes printed before gift cards existed become blank gift cards (D135).
--
-- Between 1 and 3 December 2026 the venue made one-use codes for $58, $93 and $116 off: the prices
-- of a 1 hour, 1.5 hour and 2 hour gift card. They were printed but none was given out (owner,
-- 2026-12-19). The unused ones become blank gift cards of that length, keeping their code and their
-- expiry date, so the printed cards can be packed and posted like any other. Codes that were used,
-- switched off or are in a booking are left alone. On a fresh database this changes nothing.
--
-- Posting now keeps a card's own expiry date (three years only when it has none), and refuses a card
-- whose date has passed.

create or replace function public.gift_order_post(p_order uuid, p_staff uuid, p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  o public.gift_card_orders;
  v_now timestamptz := coalesce((p ->> 'now')::timestamptz, now());
  v_codes text[] := array(select upper(trim(x)) from jsonb_array_elements_text(p -> 'codes') x);
  v_tracking text := upper(trim(p ->> 'trackingNumber'));
  v_bad text;
begin
  select * into o from public.gift_card_orders where id = p_order for update;
  if o.id is null then
    perform private.fail('not_found', 'Order not found');
  end if;
  if o.status <> 'paid' then
    perform private.fail('order_not_ready', 'Only a paid order that hasn''t been posted can be posted');
  end if;
  if v_tracking is null or v_tracking !~ '^[A-Z0-9]{8,40}$' then
    perform private.fail('invalid', 'Scan or type the tracking number on the label');
  end if;
  if (select count(distinct x) from unnest(v_codes) x) <> cardinality(v_codes) then
    perform private.fail('invalid', 'The same card was scanned twice');
  end if;

  perform 1 from public.referral_codes where code::text = any (v_codes) order by id for update;
  select x into v_bad from unnest(v_codes) x
   where not exists (
     select 1 from public.referral_codes c
     where c.code::text = x and c.kind = 'gift_card' and c.active and c.activated_at is null
   ) limit 1;
  if v_bad is not null then
    perform private.fail('gift_card_unusable', format('%s isn''t a blank gift card. It may already be sold or switched off.', v_bad));
  end if;
  -- D135: a card printed with an expiry date keeps it, so one past that date can't be sold.
  select x into v_bad from unnest(v_codes) x
   where exists (select 1 from public.referral_codes c where c.code::text = x and c.valid_until is not null and c.valid_until <= v_now)
   limit 1;
  if v_bad is not null then
    perform private.fail('gift_card_expired', format('%s has expired. Use another card.', v_bad));
  end if;

  if exists (
    select 1
      from (select minutes, sum(quantity) n from public.gift_card_order_items where order_id = o.id group by minutes) want
      full join (select gift_minutes as minutes, count(*) n from public.referral_codes where code::text = any (v_codes) group by gift_minutes) have
        using (minutes)
     where want.n is distinct from have.n
  ) then
    perform private.fail('cards_mismatch', 'The cards scanned don''t match what was ordered');
  end if;

  update public.referral_codes
     set gift_order_id = o.id, activated_at = v_now, valid_until = coalesce(valid_until, v_now + interval '3 years')
   where code::text = any (v_codes);
  update public.gift_card_orders
     set status = 'posted', tracking_number = v_tracking, posted_at = v_now, posted_by = p_staff
   where id = o.id;
  insert into public.audit_log (actor_staff_id, action, entity, entity_id, after)
  values (p_staff, 'gift_order.posted', 'gift_card_orders', o.id::text,
          jsonb_build_object('ref', o.ref, 'tracking_number', v_tracking, 'codes', to_jsonb(v_codes)));
  return jsonb_build_object('ref', o.ref, 'trackingNumber', v_tracking, 'cards', cardinality(v_codes));
end;
$$;

with convert as (
  select c.id, p.id as product_id, p.minutes
    from public.referral_codes c
    join public.gift_card_products p
      on p.active and p.minutes = case c.discount_value when 5800 then 60 when 9300 then 90 when 11600 then 120 end
   where c.kind = 'referral' and c.discount_type = 'fixed' and c.discount_value in (5800, 9300, 11600)
     and c.max_uses = 1 and c.uses_count = 0 and c.active
     and c.created_at >= '2026-12-01 00:00 Australia/Sydney' and c.created_at < '2026-12-04 00:00 Australia/Sydney'
     and not exists (select 1 from public.bookings b where b.referral_code_id = c.id)
     and not exists (select 1 from public.sessions s where s.referral_code_id = c.id)
     and not exists (select 1 from public.referral_redemptions r where r.code_id = c.id)
), done as (
  update public.referral_codes c
     set kind = 'gift_card', gift_product_id = v.product_id, gift_minutes = v.minutes,
         discount_type = 'percent', discount_value = 10000
    from convert v
   where c.id = v.id
  returning c.code::text, c.gift_minutes
)
insert into public.audit_log (action, entity, after, reason)
select 'referral_codes.to_gift_cards', 'referral_codes',
       jsonb_build_object('cards', count(*), 'by_minutes', (select jsonb_object_agg(m, n) from (select gift_minutes m, count(*) n from done group by 1) x),
                          'codes', jsonb_agg(code order by code)),
       'Printed codes made into blank gift cards (D135)'
  from done
having count(*) > 0;
