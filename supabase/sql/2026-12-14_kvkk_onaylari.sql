-- =============================================================================
-- ARMA LİG — Kayıt sırasında verilen KVKK onaylarının kaydı (2026-12-14)
--
-- Kayıt formu, onaylanan metinleri ve sürümlerini kullanıcı bilgisiyle gönderir;
-- handle_new_user tetikleyicisi bunları zaman damgasıyla bu tabloya yazar.
-- Kaydı kullanıcı yalnızca okuyabilir: uygulamadan ekleme/değiştirme/silme yok.
-- Ön yüzden ÖNCE çalıştırılmalı. Tekrar çalıştırmak güvenlidir.
-- =============================================================================
begin;

create table if not exists public.kvkk_onaylari (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  belge text not null,
  surum text not null,
  veli_ad text,
  onay_zamani timestamptz not null default now(),
  unique (user_id, belge, surum)
);

alter table public.kvkk_onaylari enable row level security;
revoke all on public.kvkk_onaylari from anon, authenticated;
grant select on public.kvkk_onaylari to authenticated;

drop policy if exists kvkk_onaylari_select_own_or_admin on public.kvkk_onaylari;
create policy kvkk_onaylari_select_own_or_admin on public.kvkk_onaylari
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  insert into public.profiles (id, full_name, role, grade, school_name, pending_invite_code)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', 'Yeni Kullanıcı'),
    'student',
    nullif(new.raw_user_meta_data->>'grade', '')::int,
    nullif(new.raw_user_meta_data->>'school_name', ''),
    nullif(trim(new.raw_user_meta_data->>'invite_code'), '')
  )
  on conflict (id) do nothing;

  -- Panelden açılan hesaplarda kvkk bilgisi yoktur; o zaman kayıt düşülmez
  if jsonb_typeof(new.raw_user_meta_data->'kvkk'->'belgeler') = 'array' then
    insert into public.kvkk_onaylari (user_id, belge, surum, veli_ad)
    select new.id,
           b->>'belge',
           left(b->>'surum', 20),
           left(nullif(trim(new.raw_user_meta_data->'kvkk'->>'veli_ad'), ''), 120)
    from jsonb_array_elements(new.raw_user_meta_data->'kvkk'->'belgeler') b
    where b->>'surum' is not null
      and b->>'belge' in (
        'ogrenci_aydinlatma', 'veli_riza_veri', 'veli_riza_yurtdisi',
        'ogretmen_aydinlatma', 'ogretmen_riza_yurtdisi', 'ogretmen_gizlilik'
      )
    on conflict (user_id, belge, surum) do nothing;
  end if;

  return new;
end;
$$;

commit;

-- GERİ ALMA (tablo silinirse onay kayıtları da gider; önce yedekle)
-- create or replace function public.handle_new_user() returns trigger
-- language plpgsql security definer set search_path to 'public' as $$
-- begin
--   insert into public.profiles (id, full_name, role, grade, school_name, pending_invite_code)
--   values (new.id, coalesce(new.raw_user_meta_data->>'full_name', 'Yeni Kullanıcı'), 'student',
--     nullif(new.raw_user_meta_data->>'grade', '')::int,
--     nullif(new.raw_user_meta_data->>'school_name', ''),
--     nullif(trim(new.raw_user_meta_data->>'invite_code'), ''))
--   on conflict (id) do nothing;
--   return new;
-- end; $$;
-- drop table if exists public.kvkk_onaylari;
