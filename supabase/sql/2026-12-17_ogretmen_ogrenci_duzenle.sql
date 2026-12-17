-- Öğretmen sınıfındaki öğrencinin bilgilerini düzeltir (2026-12-17)
--
-- Kullanıcının kararı: öğrenciler adlarını, soyadlarını yanlış yazabiliyor.
-- Öğrenci hangi sınıftaysa o sınıfın ONAYLI öğretmeni (ve site yöneticisi):
--   - sınıf listesinde öğrencinin adını ve e-postasını görür,
--   - adını soyadını, e-postasını düzeltir, yeni şifre verir.
-- Kurum yöneticisi sınıfın öğretmeni değilse bu yetkiyi almaz.
-- Yalnızca öğrenci (role = 'student') hesapları düzenlenir.
-- Ad değişince öğrencinin geçmiş sınav kayıtlarındaki (students) adı da
-- düzelir; sonuç listeleri yeni adı gösterir.
--
-- Çalıştırma: bir kez. Geri alma en altta.

begin;

-- ------------------------------------------------ sınıf öğrenci listesi
create or replace function public.sinif_ogrenci_bilgileri(p_classroom_id text)
returns table (
  student_id uuid,
  full_name  text,
  email      text,
  joined_at  timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;
  if not (
    public.is_admin()
    or p_classroom_id in (select public.my_member_classroom_ids())
  ) then
    raise exception 'Bu sınıfın öğrenci listesini görme yetkin yok.'
      using errcode = '42501';
  end if;

  return query
    select m.student_id, p.full_name, u.email::text, m.joined_at
    from classroom_members m
    join profiles p on p.id = m.student_id
    join auth.users u on u.id = m.student_id
    where m.classroom_id = p_classroom_id
    order by lower(p.full_name), m.student_id;
end;
$function$;

revoke all on function public.sinif_ogrenci_bilgileri(text) from public, anon;
grant execute on function public.sinif_ogrenci_bilgileri(text) to authenticated;

-- ------------------------------------------------ öğrenci düzeltme
create or replace function public.ogretmen_ogrenci_guncelle(
  p_student_id uuid,
  p_full_name  text,
  p_email      text,
  p_password   text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid    uuid := auth.uid();
  v_ad     text := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_eposta text := lower(btrim(coalesce(p_email, '')));
  v_sifre  text := nullif(p_password, '');
  v_rol    text;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  if not (
    public.is_admin()
    or exists (
      select 1 from classroom_members m
      where m.student_id = p_student_id
        and m.classroom_id in (select public.my_member_classroom_ids())
    )
  ) then
    raise exception 'Bu öğrenci senin sınıflarından birinde değil.'
      using errcode = '42501';
  end if;

  select role into v_rol from profiles where id = p_student_id for update;
  if v_rol is distinct from 'student' then
    raise exception 'Yalnızca öğrenci hesapları düzenlenebilir.'
      using errcode = '42501';
  end if;

  if char_length(v_ad) < 3 or char_length(v_ad) > 80 then
    raise exception 'Ad soyad 3–80 karakter olmalı.' using errcode = '22023';
  end if;
  if char_length(v_eposta) > 254
     or v_eposta !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Geçerli bir e-posta adresi yaz.' using errcode = '22023';
  end if;
  if v_sifre is not null
     and (char_length(v_sifre) < 6 or octet_length(v_sifre) > 72) then
    raise exception 'Şifre en az 6, en çok 72 karakter olmalı.'
      using errcode = '22023';
  end if;
  if exists (
    select 1 from auth.users
    where lower(email) = v_eposta and id <> p_student_id
  ) then
    raise exception 'Bu e-posta başka bir hesapta kullanılıyor.'
      using errcode = '23505';
  end if;

  update profiles set full_name = v_ad where id = p_student_id;

  -- Geçmiş sınav kayıtlarındaki ad
  update students s set full_name = v_ad
  where s.id in (
    select ep.student_id from exam_participations ep
    where ep.user_id = p_student_id
  )
    and s.full_name is distinct from v_ad;

  update auth.users set
    email = v_eposta,
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
      || jsonb_build_object('full_name', v_ad, 'email', v_eposta),
    encrypted_password = case
      when v_sifre is null then encrypted_password
      else extensions.crypt(v_sifre, extensions.gen_salt('bf'))
    end,
    updated_at = now()
  where id = p_student_id;

  update auth.identities set
    identity_data = identity_data
      || jsonb_build_object('email', v_eposta, 'full_name', v_ad),
    updated_at = now()
  where user_id = p_student_id and provider = 'email';

  return jsonb_build_object(
    'student_id', p_student_id,
    'full_name', v_ad,
    'email', v_eposta,
    'sifre_degisti', v_sifre is not null
  );
end;
$function$;

revoke all on function public.ogretmen_ogrenci_guncelle(uuid, text, text, text) from public, anon;
grant execute on function public.ogretmen_ogrenci_guncelle(uuid, text, text, text) to authenticated;

commit;

-- Geri alma:
-- drop function if exists public.ogretmen_ogrenci_guncelle(uuid, text, text, text);
-- drop function if exists public.sinif_ogrenci_bilgileri(text);
