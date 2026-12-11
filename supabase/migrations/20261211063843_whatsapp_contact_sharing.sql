-- Números opcionales de WhatsApp para avisos entre las dos cuentas.
-- El teléfono de cada persona solo se devuelve a la otra cuenta si whatsapp_phone_shared=true.
begin;

alter table public.user_profiles
  add column if not exists whatsapp_phone_e164 text,
  add column if not exists whatsapp_phone_shared boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_profiles_whatsapp_phone_e164_ck'
      and conrelid = 'public.user_profiles'::regclass
  ) then
    alter table public.user_profiles
      add constraint user_profiles_whatsapp_phone_e164_ck
      check (whatsapp_phone_e164 is null or whatsapp_phone_e164 ~ '^\+[1-9][0-9]{7,14}$');
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_profiles_whatsapp_share_requires_phone_ck'
      and conrelid = 'public.user_profiles'::regclass
  ) then
    alter table public.user_profiles
      add constraint user_profiles_whatsapp_share_requires_phone_ck
      check (whatsapp_phone_shared = false or whatsapp_phone_e164 is not null);
  end if;
end
$$;

comment on column public.user_profiles.whatsapp_phone_e164 is
  'Número de WhatsApp propio en formato E.164; no se usa para autenticación.';
comment on column public.user_profiles.whatsapp_phone_shared is
  'Consentimiento explícito para revelar el número a la otra cuenta de Nuestro Rincón.';

commit;
