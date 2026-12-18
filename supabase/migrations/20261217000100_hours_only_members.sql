-- Hours-only accounts (D131): someone is added in the back office with free hours and no membership.
--
-- It is a tier of its own, so the member card, the balance, the till and the website's free play all
-- work as they are. The tier gives nothing (no discount, no monthly time, no price) and is never sold:
-- the constraint below keeps it that way. Buying Silver, Gold or Diamond later keeps the hours.

alter table public.membership_tiers add column hours_only boolean not null default false;
comment on column public.membership_tiers.hours_only is 'The "no membership" tier (D131): free hours only, never shown or sold';
alter table public.membership_tiers add constraint membership_tiers_hours_only_gives_nothing check (
  not hours_only or (discount_bp = 0 and monthly_price_cents = 0 and monthly_free_minutes = 0
                     and monthly_free_tournaments = 0 and stripe_price_id is null and active)
);
create unique index membership_tiers_one_hours_only on public.membership_tiers (hours_only) where hours_only;

insert into public.membership_tiers (name, discount_bp, monthly_price_cents, monthly_free_minutes, max_balance_minutes, sort, hours_only)
values ('Hours only', 0, 0, 0, 0, 100, true);

-- ── Adding someone: with the hours in the same step, onto the record they already have ──
create or replace function public.admin_create_member(p_staff uuid, p_member jsonb, p_reason text)
returns public.members
language plpgsql
set search_path = ''
as $$
declare
  v_email text := nullif(trim(p_member ->> 'email'), '');
  v_phone text := nullif(trim(p_member ->> 'phone'), '');
  v_minutes int := coalesce((p_member ->> 'minutes')::int, 0);
  v_customer uuid;
  v public.members;
begin
  if coalesce(length(trim(p_member ->> 'name')), 0) = 0 then
    perform private.fail('invalid', 'Name is required');
  end if;
  if v_email is null and v_phone is null then
    perform private.fail('invalid', 'An email or phone number is required');
  end if;
  if not exists (select 1 from public.membership_tiers where id = (p_member ->> 'tierId')::uuid and active) then
    perform private.fail('invalid', 'Choose an active tier');
  end if;
  if v_minutes < 0 then
    perform private.fail('invalid', 'The time to give can''t be negative');
  end if;

  -- Someone who has booked or signed up before keeps their one customer record, so the hours show up
  -- in the account they log in to. By email; by phone only when there is no email to go by.
  select c.id into v_customer
    from public.customers c
    left join public.members m on m.customer_id = c.id
   where case when v_email is not null then lower(c.email::text) = lower(v_email) else c.phone = v_phone end
   order by (m.id is null), (c.auth_user_id is null), c.created_at
   limit 1;
  select * into v from public.members where customer_id = v_customer;
  if v.status in ('active', 'cancelling', 'past_due') then
    perform private.fail('already_member', format('They already have an account: %s. Open it under Members to add time or change the tier.', v.member_no));
  end if;
  if v_customer is null then
    insert into public.customers (name, email, phone) values (trim(p_member ->> 'name'), v_email, v_phone) returning id into v_customer;
  else
    update public.customers set phone = v_phone where id = v_customer and phone is null and v_phone is not null;
  end if;

  if v.id is not null then
    -- A membership that ended, or was never paid for, starts again on the same record with a new card.
    update public.members
       set tier_id = (p_member ->> 'tierId')::uuid, pending_tier_id = null, status = 'active', ended_at = null, term_ends_at = null,
           stripe_subscription_id = null, qr_token_hash = p_member ->> 'qrTokenHash', current_period_end = (p_member ->> 'validUntil')::timestamptz
     where id = v.id
    returning * into v;
  else
    insert into public.members (customer_id, tier_id, status, qr_token_hash, current_period_end)
    values (v_customer, (p_member ->> 'tierId')::uuid, 'active', p_member ->> 'qrTokenHash', (p_member ->> 'validUntil')::timestamptz)
    returning * into v;
  end if;

  if v_minutes > 0 then
    insert into public.member_balance_ledger (member_id, delta_minutes, kind, actor_staff_id, reason)
    values (v.id, v_minutes, 'adjust', p_staff, coalesce(nullif(trim(p_reason), ''), 'Given with the account'));
  end if;

  insert into public.audit_log (actor_staff_id, action, entity, entity_id, after, reason)
  values (
    p_staff, 'member.create_complimentary', 'members', v.id::text,
    jsonb_build_object('member_no', v.member_no, 'tier_id', v.tier_id, 'customer_id', v_customer,
                       'name', trim(p_member ->> 'name'), 'current_period_end', v.current_period_end, 'minutes_given', v_minutes),
    nullif(trim(p_reason), '')
  );
  return v;
end;
$$;

-- ── Buying a membership later ───────────────────────────────────────────────
create or replace function public.membership_checkout_prepare(p_staff uuid, p_name text, p_email text, p_phone text, p_tier uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_customer public.customers;
  v_member public.members;
begin
  if coalesce(length(trim(p_name)), 0) = 0 then
    perform private.fail('invalid', 'Name is required');
  end if;
  if coalesce(length(trim(p_email)), 0) = 0 then
    perform private.fail('invalid', 'An email is required for a membership');
  end if;
  if not exists (select 1 from public.membership_tiers where id = p_tier and active and stripe_price_id is not null) then
    perform private.fail('tier_unavailable', 'That tier is not available for sale');
  end if;

  -- search_path is empty, so citext's case-insensitive '=' isn't visible here; compare lower-cased text explicitly.
  select * into v_customer from public.customers where lower(email::text) = lower(trim(p_email)) order by created_at limit 1 for update;
  if v_customer.id is null then
    insert into public.customers (name, email, phone)
    values (trim(p_name), trim(p_email), nullif(trim(p_phone), ''))
    returning * into v_customer;
  end if;

  select * into v_member from public.members where customer_id = v_customer.id for update;
  if v_member.id is not null and v_member.status in ('active', 'cancelling', 'past_due')
     and not (v_member.stripe_subscription_id is null and (select hours_only from public.membership_tiers where id = v_member.tier_id)) then
    perform private.fail('already_member', 'This customer already has a membership');
  end if;

  if v_member.id is null then
    insert into public.members (customer_id, tier_id, status) values (v_customer.id, p_tier, 'pending') returning * into v_member;
  elsif v_member.status in ('active', 'cancelling', 'past_due') then
    null; -- hours only: nothing changes until the first payment (membership_apply_invoice), in case they don't pay
  else
    update public.members set tier_id = p_tier, pending_tier_id = null where id = v_member.id returning * into v_member;
  end if;

  insert into public.audit_log (actor_staff_id, action, entity, entity_id, after)
  values (p_staff, 'member.checkout_started', 'members', v_member.id::text, jsonb_build_object('tier_id', p_tier, 'customer_id', v_customer.id));

  return jsonb_build_object(
    'memberId', v_member.id,
    'memberNo', v_member.member_no,
    'customerId', v_customer.id,
    'stripeCustomerId', v_customer.stripe_customer_id,
    'status', v_member.status
  );
end;
$$;

create or replace function public.membership_sync_subscription(p_member uuid, p jsonb)
returns text
language plpgsql
set search_path = ''
as $$
declare
  m public.members;
  v_status text;
  v_sub text := p ->> 'subscriptionId';
  v_stripe text := p ->> 'stripeStatus';
  v_term_end timestamptz := (p ->> 'termEndsAt')::timestamptz;
  v_cancelling boolean := coalesce((p ->> 'cancelAtPeriodEnd')::boolean, false)
    or ((p ->> 'cancelAt') is not null and (p ->> 'cancelAt')::timestamptz is distinct from v_term_end);
begin
  select * into m from public.members where id = p_member for update;
  if m.id is null then
    perform private.fail('not_found', 'Member not found');
  end if;
  if m.stripe_subscription_id is not null and m.stripe_subscription_id <> v_sub then
    if m.status <> 'ended' then
      return m.status; -- an older subscription; the current one wins
    end if;
  end if;

  -- An hours-only account buying a membership: an attempt that isn't paid must not touch the account.
  if m.stripe_subscription_id is null and m.status = 'active' and v_stripe not in ('active', 'trialing')
     and (select hours_only from public.membership_tiers where id = m.tier_id) then
    return m.status;
  end if;

  v_status := case
    when v_stripe in ('canceled', 'incomplete_expired') then 'ended'
    when v_stripe in ('past_due', 'unpaid', 'paused') then 'past_due'
    when v_stripe in ('active', 'trialing') then case when v_cancelling then 'cancelling' else 'active' end
    else m.status -- incomplete: wait for the first invoice
  end;

  -- Only the member's current subscription may end or reactivate it.
  if v_status = 'ended' and m.stripe_subscription_id is distinct from v_sub then
    return m.status;
  end if;

  update public.members set
    status = v_status,
    stripe_subscription_id = v_sub,
    current_period_end = coalesce((p ->> 'periodEnd')::timestamptz, current_period_end),
    term_ends_at = v_term_end,
    ended_at = case when v_status = 'ended' then coalesce(ended_at, now()) else null end
  where id = p_member;

  perform private.member_status_audit(p_member, m.status, v_status, 'stripe.subscription');
  return v_status;
end;
$$;

-- p.tierId: the tier the subscription was sold as, used when an hours-only account pays for the first time.
create or replace function public.membership_apply_invoice(p_member uuid, p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  m public.members;
  t public.membership_tiers;
  v_invoice text := p ->> 'invoiceId';
  v_amount int := coalesce((p ->> 'amountPaidCents')::int, 0);
  v_balance int;
  v_grant int := 0;
  v_status text;
  v_payment uuid;
begin
  if v_invoice is null then
    perform private.fail('invalid', 'Invoice id is required');
  end if;
  select * into m from public.members where id = p_member for update;
  if m.id is null then
    perform private.fail('not_found', 'Member not found');
  end if;
  if exists (select 1 from public.payments where method = 'stripe' and external_ref = v_invoice) then
    return jsonb_build_object('applied', false, 'reason', 'duplicate');
  end if;

  update public.members set
    tier_id = case
      when (select hours_only from public.membership_tiers where id = m.tier_id) then coalesce((p ->> 'tierId')::uuid, pending_tier_id, tier_id)
      else coalesce(pending_tier_id, tier_id)
    end,
    pending_tier_id = null,
    status = case when m.status = 'cancelling' then 'cancelling' else 'active' end,
    ended_at = null,
    stripe_subscription_id = coalesce(p ->> 'subscriptionId', stripe_subscription_id),
    current_period_end = coalesce((p ->> 'periodEnd')::timestamptz, current_period_end)
  where id = p_member
  returning status into v_status;

  select t2.* into t from public.membership_tiers t2 join public.members m2 on m2.tier_id = t2.id where m2.id = p_member;

  insert into public.payments (member_id, method, amount_cents, gst_cents, external_ref)
  values (p_member, 'stripe', v_amount, private.gst_of(v_amount), v_invoice)
  returning id into v_payment;

  select coalesce(sum(delta_minutes), 0) into v_balance from public.member_balance_ledger where member_id = p_member;
  v_grant := greatest(0, least(t.monthly_free_minutes, t.max_balance_minutes - v_balance));
  if v_grant > 0 then
    insert into public.member_balance_ledger (member_id, delta_minutes, kind, stripe_invoice_id, reason)
    values (p_member, v_grant, 'grant', v_invoice, 'Monthly free play');
  end if;

  insert into public.audit_log (action, entity, entity_id, before, after)
  values ('member.invoice_paid', 'members', p_member::text,
          jsonb_build_object('status', m.status, 'tier_id', m.tier_id, 'balance_minutes', v_balance),
          jsonb_build_object('status', v_status, 'tier_id', t.id, 'granted_minutes', v_grant, 'balance_minutes', v_balance + v_grant,
                             'invoice', v_invoice, 'amount_cents', v_amount, 'payment_id', v_payment));

  return jsonb_build_object('applied', true, 'grantedMinutes', v_grant, 'balanceMinutes', v_balance + v_grant, 'status', v_status, 'tierId', t.id);
end;
$$;

create or replace function public.pos_sell_membership(p_staff uuid, p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamptz := coalesce((p ->> 'now')::timestamptz, now());
  v_months int := (p ->> 'months')::int;
  v_method text := p ->> 'method';
  v_tier public.membership_tiers;
  v_shift uuid;
  v_customer public.customers;
  v_member public.members;
  v_payment public.payments;
  v_expected int;
  v_gst int;
  v_balance int;
  v_grant int;
  v_new_member boolean := false;
  v_from timestamptz;
begin
  if v_months is null or v_months not in (1, 3, 6, 9, 12) then
    perform private.fail('invalid', 'Choose 1, 3, 6, 9 or 12 months');
  end if;
  if v_method is null or v_method not in ('cash', 'card_terminal') then
    perform private.fail('invalid', 'Pay by cash or card at the counter');
  end if;

  select * into v_tier from public.membership_tiers where id = (p ->> 'tierId')::uuid and active and not hours_only;
  if v_tier.id is null then
    perform private.fail('invalid', 'Choose an active tier');
  end if;

  select id into v_shift from public.shifts where closed_at is null for share;
  if v_shift is null then
    perform private.fail('no_shift', 'Open the till before selling a membership');
  end if;

  v_expected := v_tier.monthly_price_cents * v_months;
  if coalesce((p ->> 'amountCents')::int, -1) <> v_expected then
    perform private.fail('amount_mismatch', format('This membership costs %s cents', v_expected));
  end if;
  v_gst := round(v_expected::numeric / 11);

  -- ── Customer: the one given, else matched on email or phone, else new ─────
  if nullif(p ->> 'customerId', '') is not null then
    select * into v_customer from public.customers where id = (p ->> 'customerId')::uuid;
    if v_customer.id is null then
      perform private.fail('not_found', 'That customer no longer exists');
    end if;
  else
    if coalesce(length(trim(p ->> 'name')), 0) = 0 then
      perform private.fail('invalid', 'Name is required');
    end if;
    if nullif(trim(p ->> 'email'), '') is null and nullif(trim(p ->> 'phone'), '') is null then
      perform private.fail('invalid', 'An email or phone number is required');
    end if;
    if nullif(trim(p ->> 'email'), '') is not null then
      select * into v_customer from public.customers where email = trim(p ->> 'email')::extensions.citext order by created_at limit 1;
    end if;
    if v_customer.id is null and nullif(trim(p ->> 'phone'), '') is not null then
      select * into v_customer from public.customers where phone = trim(p ->> 'phone') order by created_at limit 1;
    end if;
    if v_customer.id is null then
      insert into public.customers (name, email, phone)
      values (trim(p ->> 'name'), nullif(trim(p ->> 'email'), '')::extensions.citext, nullif(trim(p ->> 'phone'), ''))
      returning * into v_customer;
    end if;
  end if;

  -- ── Membership period ─────────────────────────────────────────────────────
  select * into v_member from public.members where customer_id = v_customer.id for update;
  if v_member.id is not null and v_member.stripe_subscription_id is not null then
    perform private.fail('stripe_billed', 'This membership is billed online; change it there instead');
  end if;

  if v_member.id is null then
    v_new_member := true;
    insert into public.members (customer_id, tier_id, status, qr_token_hash, current_period_end)
    values (v_customer.id, v_tier.id, 'active', nullif(p ->> 'qrTokenHash', ''), v_now + make_interval(months => v_months))
    returning * into v_member;
  else
    -- Renewing early adds to the time left; renewing after it lapsed starts from today.
    -- The end date of an hours-only account isn't time paid for, so it isn't added on.
    v_from := case when (select hours_only from public.membership_tiers where id = v_member.tier_id) then v_now
                   else greatest(v_now, coalesce(v_member.current_period_end, v_now)) end;
    update public.members
    set tier_id = v_tier.id,
        status = 'active',
        ended_at = null,
        pending_tier_id = null,
        current_period_end = v_from + make_interval(months => v_months),
        qr_token_hash = coalesce(qr_token_hash, nullif(p ->> 'qrTokenHash', ''))
    where id = v_member.id
    returning * into v_member;
  end if;

  -- ── Money ─────────────────────────────────────────────────────────────────
  insert into public.payments (member_id, method, amount_cents, gst_cents, external_ref, staff_id, shift_id)
  values (v_member.id, v_method, v_expected, v_gst, nullif(trim(p ->> 'externalRef'), ''), p_staff, v_shift)
  returning * into v_payment;

  if v_method = 'cash' then
    insert into public.cash_movements (shift_id, kind, amount_cents, payment_id, staff_id)
    values (v_shift, 'sale', v_expected, v_payment.id, p_staff);
  end if;

  -- ── Free play for the months paid for, up to the tier's cap ───────────────
  select coalesce(balance_minutes, 0) into v_balance from public.member_balances where member_id = v_member.id;
  v_grant := greatest(0, least(v_tier.monthly_free_minutes * v_months, v_tier.max_balance_minutes - coalesce(v_balance, 0)));
  if v_grant > 0 then
    insert into public.member_balance_ledger (member_id, delta_minutes, kind, payment_id, reason)
    values (v_member.id, v_grant, 'grant', v_payment.id, format('%s months paid at the counter', v_months));
  end if;

  insert into public.audit_log (actor_staff_id, action, entity, entity_id, after)
  values (
    p_staff, 'member.sell_counter', 'members', v_member.id::text,
    jsonb_build_object('member_no', v_member.member_no, 'tier_id', v_tier.id, 'months', v_months,
                       'amount_cents', v_expected, 'method', v_method, 'payment_id', v_payment.id,
                       'current_period_end', v_member.current_period_end, 'minutes_granted', v_grant,
                       'new_member', v_new_member)
  );

  return jsonb_build_object(
    'memberId', v_member.id, 'memberNo', v_member.member_no, 'customerId', v_customer.id,
    'newMember', v_new_member, 'currentPeriodEnd', v_member.current_period_end,
    'amountCents', v_expected, 'gstCents', v_gst, 'minutesGranted', v_grant, 'paymentId', v_payment.id
  );
end;
$$;
