-- A gift card can carry a code staff choose, e.g. XMAS2026 (D134).
--
-- Codes the system makes stay 6 characters from an alphabet without look-alikes. A gift card may
-- instead have its own: 4 to 20 capital letters, digits and dashes, starting and ending with a letter
-- or digit. Codes stay unique whatever their case (the column is citext).

do $$
declare v_name text;
begin
  select conname into v_name from pg_constraint
   where conrelid = 'public.referral_codes'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%23456789ABCDEFGHJKMNPQRSTUVWXYZ%';
  execute format('alter table public.referral_codes drop constraint %I', v_name);
end $$;

alter table public.referral_codes add constraint referral_codes_code_format check (
  code::text ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$'
  or (kind = 'gift_card' and code::text ~ '^[A-Z0-9][A-Z0-9-]{2,18}[A-Z0-9]$')
);
