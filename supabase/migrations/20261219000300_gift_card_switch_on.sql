-- Switching a gift card on by hand (D136).
--
-- Staff (cashiers too) can switch a blank card on without an order: sold at the counter, a prize,
-- a goodwill gesture. A reason is required and the switch is logged with who did it. No payment is
-- taken here. Pack & post still switches blank cards on; a card that is already on can be packed
-- too, and stays as it is.

alter table public.referral_codes add column activated_by uuid references public.staff (id) on delete restrict;
comment on column public.referral_codes.activated_by is 'Who switched the card on by hand (D136); null when posting switched it on';

alter table public.referral_codes drop constraint referral_codes_gift_card;
alter table public.referral_codes add constraint referral_codes_gift_card check (
  case when kind = 'gift_card'
    then gift_product_id is not null and gift_minutes is not null and gift_minutes > 0
         and discount_type = 'percent' and discount_value = 10000 and max_uses = 1
         and (gift_order_id is null or activated_at is not null)
    else gift_product_id is null and gift_minutes is null and gift_order_id is null and activated_at is null and activated_by is null
  end
);

create or replace function public.gift_card_switch_on(p_code text, p_staff uuid, p_reason text, p_now timestamptz default now())
returns public.referral_codes
language plpgsql
set search_path = ''
as $$
declare
  v_code text := upper(trim(regexp_replace(coalesce(p_code, ''), '^rg:r:', '', 'i')));
  c public.referral_codes;
begin
  if coalesce(length(trim(p_reason)), 0) < 3 then
    perform private.fail('invalid', 'Say why the card is being switched on');
  end if;
  select * into c from public.referral_codes where code = v_code::extensions.citext for update;
  if c.id is null then
    perform private.fail('not_found', format('There is no code %s', v_code));
  end if;
  if c.kind <> 'gift_card' then
    perform private.fail('not_gift_card', format('%s is a referral code, not a gift card. It already works as it is.', c.code));
  end if;
  if not c.active then
    perform private.fail('gift_card_off', format('%s is turned off', c.code));
  end if;
  if c.uses_count > 0 then
    perform private.fail('gift_card_used', format('%s has already been used', c.code));
  end if;
  if c.activated_at is not null then
    perform private.fail('already_on', format('%s is already switched on', c.code));
  end if;
  if c.valid_until is not null and c.valid_until <= p_now then
    perform private.fail('gift_card_expired', format('%s has expired', c.code));
  end if;

  update public.referral_codes
     set activated_at = p_now, activated_by = p_staff, valid_until = coalesce(valid_until, p_now + interval '3 years')
   where id = c.id
  returning * into c;
  insert into public.audit_log (actor_staff_id, action, entity, entity_id, after, reason)
  values (p_staff, 'gift_card.switched_on', 'referral_codes', c.id::text,
          jsonb_build_object('code', c.code, 'minutes', c.gift_minutes, 'valid_until', c.valid_until), trim(p_reason));
  return c;
end;
$$;
revoke all on function public.gift_card_switch_on(text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.gift_card_switch_on(text, uuid, text, timestamptz) to service_role;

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
     where c.code::text = x and c.kind = 'gift_card' and c.active and c.gift_order_id is null and c.uses_count = 0
   ) limit 1;
  if v_bad is not null then
    perform private.fail('gift_card_unusable', format('%s can''t be packed. It may already be in another order, used, or turned off.', v_bad));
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
     set gift_order_id = o.id, activated_at = coalesce(activated_at, v_now), valid_until = coalesce(valid_until, v_now + interval '3 years')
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
