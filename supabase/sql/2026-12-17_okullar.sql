-- Okullar: öğretmen okulunu bir kez girer, öğrenci okulunu davet kodunu
-- aldığı öğretmenden alır (2026-12-17)
--
-- 1) schools tablosu: MEB 6 haneli kurum kodu, okul adı, il, ilçe.
--    Giriş yapmış herkes okur (kişisel veri değil); yazma yalnızca
--    aşağıdaki fonksiyonlar ve admin üzerinden.
-- 2) profiles.school_id: kişinin okulu. profiles.school_name eski ekranlar
--    için okulun adıyla eş tutulur.
-- 3) set_my_school: öğretmen (ve admin) kendi okulunu kaydeder.
--    - Aynı kurum koduyla kayıtlı okul varsa ona bağlanır (adını değiştirmez).
--    - Öğretmenin bağlı olduğu okulun kurum kodu boşsa (elle açılmış okul),
--      o okul kayıt doldurulur; kod başka bir okulda varsa öğrencileri o
--      okula taşınır ve boş kalan kodsuz okul silinir.
--    - Öğretmenin sınıflarındaki okulsuz öğrenciler bu okula bağlanır.
-- 4) join_classroom_by_code: okulu boş öğrenci, katıldığı sınıfın
--    öğretmeninin okuluna bağlanır (öğrencinin okulu varsa değişmez).
--
-- Çalıştırma: Supabase SQL Editor'de bir kez. Geri alma en altta.
-- Uygulamadan ÖNCE canlıya kod push edilmemeli (istemci set_my_school'u çağırır;
-- fonksiyon yoksa öğretmen okul ekranında hata görür).

begin;

create table if not exists public.schools (
  id          uuid primary key default gen_random_uuid(),
  kurum_kodu  text unique check (kurum_kodu ~ '^[0-9]{6}$'),
  ad          text not null check (char_length(btrim(ad)) between 3 and 150),
  il          text not null check (char_length(btrim(il)) between 2 and 40),
  ilce        text not null check (char_length(btrim(ilce)) between 2 and 40),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

alter table public.schools enable row level security;
revoke all on public.schools from anon;
grant select, insert, update, delete on public.schools to authenticated;  -- yazma RLS ile yalnızca admin

drop policy if exists schools_select_auth on public.schools;
create policy schools_select_auth on public.schools
  for select to authenticated using (true);

drop policy if exists schools_admin_write on public.schools;
create policy schools_admin_write on public.schools
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

alter table public.profiles
  add column if not exists school_id uuid references public.schools(id) on delete set null;
create index if not exists profiles_school_id_idx on public.profiles(school_id);

-- Öğretmenin okulunu kaydeder; okulun json'unu döndürür.
create or replace function public.set_my_school(
  p_il text, p_ilce text, p_ad text, p_kurum_kodu text
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid     uuid := auth.uid();
  v_kod     text := regexp_replace(coalesce(p_kurum_kodu, ''), '\s', '', 'g');
  v_ad      text := btrim(regexp_replace(coalesce(p_ad, ''), '\s+', ' ', 'g'));
  v_il      text := btrim(coalesce(p_il, ''));
  v_ilce    text := btrim(coalesce(p_ilce, ''));
  v_eski    uuid;
  v_eskikod text;
  v_id      uuid;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;
  if not public.is_staff() then
    raise exception 'Okul bilgisini yalnızca öğretmen kaydedebilir.' using errcode = '42501';
  end if;
  if v_kod !~ '^[0-9]{6}$' then
    raise exception 'Kurum kodu 6 haneli bir sayı olmalı.' using errcode = '22023';
  end if;
  if char_length(v_ad) < 3 or v_il = '' or v_ilce = '' then
    raise exception 'İl, ilçe ve okul adı boş bırakılamaz.' using errcode = '22023';
  end if;

  select p.school_id, s.kurum_kodu into v_eski, v_eskikod
  from profiles p left join schools s on s.id = p.school_id
  where p.id = v_uid;

  select id into v_id from schools where kurum_kodu = v_kod;

  -- Yanlış yazılan kod başka ilçedeki bir okulu göstermesin (öğrenciler taşınır)
  if v_id is not null and exists (
    select 1 from schools where id = v_id and (il <> v_il or ilce <> v_ilce)
  ) then
    raise exception 'Bu kurum kodu başka bir ilçedeki okula kayıtlı. Kodu kontrol edin.'
      using errcode = '22023';
  end if;

  if v_id is null and v_eski is not null and v_eskikod is null then
    -- Elle açılmış kodsuz okulu tamamla
    update schools set kurum_kodu = v_kod, ad = v_ad, il = v_il, ilce = v_ilce
    where id = v_eski;
    v_id := v_eski;
  elsif v_id is null then
    insert into schools (kurum_kodu, ad, il, ilce, created_by)
    values (v_kod, v_ad, v_il, v_ilce, v_uid)
    returning id into v_id;
  elsif v_eski is not null and v_eskikod is null and v_eski <> v_id then
    -- Kod başka okulda kayıtlı: kodsuz okuldaki herkesi oraya taşı
    update profiles set school_id = v_id where school_id = v_eski;
    delete from schools s where s.id = v_eski
      and not exists (select 1 from profiles where school_id = v_eski);
  end if;

  update profiles p
  set school_id = v_id, school_name = s.ad
  from schools s
  where s.id = v_id and p.id = v_uid;

  -- Öğretmenin sınıflarındaki okulsuz öğrenciler bu okulun öğrencisi olur
  update profiles p
  set school_id = v_id, school_name = s.ad
  from schools s
  where s.id = v_id and p.role = 'student' and p.school_id is null
    and p.id in (
      select m.student_id from classroom_members m
      join classrooms c on c.id = m.classroom_id
      where c.teacher_id = v_uid
    );

  -- Taşınan öğrencilerin görünen okul adı da güncel olsun
  update profiles p set school_name = s.ad
  from schools s
  where s.id = v_id and p.school_id = v_id and p.school_name is distinct from s.ad;

  return (select jsonb_build_object('id', id, 'kurum_kodu', kurum_kodu,
            'ad', ad, 'il', il, 'ilce', ilce) from schools where id = v_id);
end;
$function$;

revoke all on function public.set_my_school(text, text, text, text) from public, anon;
grant execute on function public.set_my_school(text, text, text, text) to authenticated;

-- Sınıfa katılan okulsuz öğrenci, sınıfın öğretmeninin okuluna bağlanır.
create or replace function public.join_classroom_by_code(p_code text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid  uuid := auth.uid();
  v_room record;
  v_new  integer;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  select id, name, teacher_id into v_room
  from classrooms
  where invite_code = upper(trim(p_code));
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  insert into classroom_members (classroom_id, student_id)
  values (v_room.id, v_uid)
  on conflict (classroom_id, student_id) do nothing;
  get diagnostics v_new = row_count;

  update profiles p
  set school_id = t.school_id, school_name = s.ad
  from profiles t
  join schools s on s.id = t.school_id
  where t.id = v_room.teacher_id
    and p.id = v_uid
    and p.role = 'student'
    and p.school_id is null;

  return jsonb_build_object(
    'status', case when v_new = 1 then 'joined' else 'already_member' end,
    'name',   v_room.name
  );
end;
$function$;

commit;

-- Geri alma:
-- begin;
-- create or replace function public.join_classroom_by_code(p_code text) ... (2026-12-16 öncesi hali:
--   okul güncellemesi olmadan; tanım pg_get_functiondef ile 2026-12-17'de alındı)
-- drop function if exists public.set_my_school(text, text, text, text);
-- alter table public.profiles drop column if exists school_id;
-- drop table if exists public.schools;
-- commit;
