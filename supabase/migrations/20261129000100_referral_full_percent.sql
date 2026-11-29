-- D120: a percentage referral code may now be 100% off (the booking or sale becomes free).
-- Fixed-amount codes are unchanged. Happy hour and member discounts still stop below 100% (D10).
alter table public.referral_codes drop constraint referral_codes_value_valid;
alter table public.referral_codes add constraint referral_codes_value_valid check (
  (discount_type = 'percent' and discount_value > 0 and discount_value <= 10000)
  or (discount_type = 'fixed' and discount_value > 0)
);
comment on column public.referral_codes.discount_value is 'Basis points if percent (1–10000, 10000 = free), cents if fixed';
