-- Kurumlar: öğretmen birden çok kurumda, kurum sınıfa ait (2026-12-17)
--
-- 2026-12-17_okullar.sql'deki "kişinin tek okulu" yapısının yerine geçer:
-- 1) schools.tur: 'OKUL' (MEB kurum kodu zorunlu) ya da 'KURS' (kurs,
--    çalışma salonu, etüt merkezi; kurum kodu isteğe bağlı).
-- 2) teacher_schools: öğretmen–kurum bağı (çoka çok).
-- 3) classrooms.school_id: her sınıf bir kurumun. Öğretmen yalnızca kendi
--    kurumlarından birini seçebilir (tetikleyici denetler).
-- 4) Öğrencinin kurumu ayrıca tutulmaz: katıldığı sınıfların kurumlarıdır.
--    get_my_classrooms her sınıfın kurum adını da döndürür.
-- 5) profiles.school_id ve set_my_school kaldırılır; mevcut öğretmen okulları
--    teacher_schools'a, sınıfları da öğretmenin okuluna taşınır.
--    join_classroom_by_code eski (okul güncellemesiz) haline döner.
-- 6) Öğrencilerin profillerindeki okul adı (profiles.school_name) boşaltılır;
--    öğrenci okul yazmıyor, kurum sınıftan geliyor. demo-kasim- hariç.
--
-- Çalıştırma: Supabase SQL Editor'de bir kez, 2026-12-17_okullar.sql'den sonra.
-- Ardından 2026-12-17_kurumlar_veri.sql. Geri alma en altta.

begin;

alter table public.schools
  add column if not exists tur text not null default 'OKUL'
  check (tur in ('OKUL', 'KURS'));

create table if not exists public.teacher_schools (
  teacher_id  uuid not null references public.profiles(id) on delete cascade,
  school_id   uuid not null references public.schools(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (teacher_id, school_id)
);
create index if not exists teacher_schools_school_idx on public.teacher_schools(school_id);

alter table public.teacher_schools enable row level security;
revoke all on public.teacher_schools from anon;
grant select on public.teacher_schools to authenticated;  -- yazma yalnızca fonksiyonlarla

drop policy if exists teacher_schools_select on public.teacher_schools;
create policy teacher_schools_select on public.teacher_schools
  for select to authenticated
  using (teacher_id = (select auth.uid()) or (select public.is_admin()));

alter table public.classrooms
  add column if not exists school_id uuid references public.schools(id) on delete set null;
create index if not exists classrooms_school_id_idx on public.classrooms(school_id);

-- Öğretmen sınıfına yalnızca kendi kurumlarından birini bağlayabilir.
-- SECURITY DEFINER değil: current_user, isteği yapan rolü gösterir;
-- fonksiyonların (postgres) yaptığı güncellemeler denetime takılmaz.
create or replace function public.classroom_school_guard()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.school_id is not null
     and (tg_op = 'INSERT' or new.school_id is distinct from old.school_id)
     and current_user in ('authenticated', 'anon')
     and not public.is_admin()
     and not exists (
       select 1 from teacher_schools ts
       where ts.teacher_id = new.teacher_id and ts.school_id = new.school_id
     ) then
    raise exception 'Bu kurum sizin kurumlarınız arasında değil.' using errcode = '42501';
  end if;
  return new;
end;
$function$;

drop trigger if exists classrooms_school_guard on public.classrooms;
create trigger classrooms_school_guard
  before insert or update of school_id on public.classrooms
  for each row execute function public.classroom_school_guard();

-- Mevcut veriyi taşı: öğretmenin okulu → kurumları; sınıfları → o okul
insert into public.teacher_schools (teacher_id, school_id)
select id, school_id from public.profiles
where school_id is not null and role in ('teacher', 'admin')
on conflict do nothing;

update public.classrooms c set school_id = p.school_id
from public.profiles p
where p.id = c.teacher_id and p.school_id is not null and c.school_id is null;

-- Öğretmenin kurumu: ekler (kod aynıysa var olana bağlar); okulun json'u
create or replace function public.add_my_school(
  p_tur text, p_il text, p_ilce text, p_ad text, p_kurum_kodu text
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid  uuid := auth.uid();
  v_tur  text := upper(btrim(coalesce(p_tur, '')));
  v_kod  text := nullif(regexp_replace(coalesce(p_kurum_kodu, ''), '\s', '', 'g'), '');
  v_ad   text := btrim(regexp_replace(coalesce(p_ad, ''), '\s+', ' ', 'g'));
  v_il   text := btrim(coalesce(p_il, ''));
  v_ilce text := btrim(coalesce(p_ilce, ''));
  v_id   uuid;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;
  if not public.is_staff() then
    raise exception 'Kurumu yalnızca öğretmen ekleyebilir.' using errcode = '42501';
  end if;
  if v_tur not in ('OKUL', 'KURS') then
    raise exception 'Kurum türü seçin.' using errcode = '22023';
  end if;
  if char_length(v_ad) < 3 or v_il = '' or v_ilce = '' then
    raise exception 'İl, ilçe ve kurum adı boş bırakılamaz.' using errcode = '22023';
  end if;
  if v_tur = 'OKUL' and v_kod is null then
    raise exception 'Okul için kurum kodu gerekli.' using errcode = '22023';
  end if;
  if v_kod is not null and v_kod !~ '^[0-9]{6}$' then
    raise exception 'Kurum kodu 6 haneli bir sayı olmalı.' using errcode = '22023';
  end if;

  if v_kod is not null then
    select id into v_id from schools where kurum_kodu = v_kod;
    if v_id is not null and exists (
      select 1 from schools where id = v_id and (il <> v_il or ilce <> v_ilce)
    ) then
      raise exception 'Bu kurum kodu başka bir ilçedeki kuruma kayıtlı. Kodu kontrol edin.'
        using errcode = '22023';
    end if;
  else
    -- Kodsuz kurs: aynı ilçede aynı adla açılmış kurum varsa onu kullan
    select id into v_id from schools
    where tur = 'KURS' and kurum_kodu is null and il = v_il and ilce = v_ilce
      and lower(ad) = lower(v_ad)
    limit 1;
  end if;

  if v_id is null then
    insert into schools (tur, kurum_kodu, ad, il, ilce, created_by)
    values (v_tur, v_kod, v_ad, v_il, v_ilce, v_uid)
    returning id into v_id;
  end if;

  insert into teacher_schools (teacher_id, school_id)
  values (v_uid, v_id)
  on conflict do nothing;

  return (select jsonb_build_object('id', id, 'tur', tur, 'kurum_kodu', kurum_kodu,
            'ad', ad, 'il', il, 'ilce', ilce) from schools where id = v_id);
end;
$function$;

-- Kodsuz açılmış bir kurumun kodunu öğretmen tamamlar (kod başka kurumda
-- kayıtlıysa hata verir; birleştirme yapılmaz).
create or replace function public.complete_my_school(
  p_school_id uuid, p_il text, p_ilce text, p_ad text, p_kurum_kodu text
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid  uuid := auth.uid();
  v_kod  text := regexp_replace(coalesce(p_kurum_kodu, ''), '\s', '', 'g');
  v_ad   text := btrim(regexp_replace(coalesce(p_ad, ''), '\s+', ' ', 'g'));
  v_il   text := btrim(coalesce(p_il, ''));
  v_ilce text := btrim(coalesce(p_ilce, ''));
  v_id   uuid;
begin
  if v_uid is null or not exists (
    select 1 from teacher_schools where teacher_id = v_uid and school_id = p_school_id
  ) then
    raise exception 'Bu kurum sizin kurumlarınız arasında değil.' using errcode = '42501';
  end if;
  if not exists (select 1 from schools where id = p_school_id and kurum_kodu is null) then
    raise exception 'Bu kurumun kodu zaten kayıtlı.' using errcode = '22023';
  end if;
  if v_kod !~ '^[0-9]{6}$' then
    raise exception 'Kurum kodu 6 haneli bir sayı olmalı.' using errcode = '22023';
  end if;
  if char_length(v_ad) < 3 or v_il = '' or v_ilce = '' then
    raise exception 'İl, ilçe ve kurum adı boş bırakılamaz.' using errcode = '22023';
  end if;

  -- Kod başka bir kurumda kayıtlıysa birleştirme yok: yanlış yazılmış kod
  -- iki ayrı okulu tek okul yapabilir. Gerekirse yönetici elle birleştirir.
  select id into v_id from schools where kurum_kodu = v_kod;
  if v_id is not null then
    raise exception 'Bu kurum kodu "%" adlı kuruma kayıtlı. Kodu kontrol edin.',
      (select ad from schools where id = v_id)
      using errcode = '22023';
  end if;

  update schools set kurum_kodu = v_kod, ad = v_ad, il = v_il, ilce = v_ilce
  where id = p_school_id;
  v_id := p_school_id;

  return (select jsonb_build_object('id', id, 'tur', tur, 'kurum_kodu', kurum_kodu,
            'ad', ad, 'il', il, 'ilce', ilce) from schools where id = v_id);
end;
$function$;

-- Öğretmen kurumu listesinden çıkarır (o kuruma bağlı sınıfı yoksa)
create or replace function public.remove_my_school(p_school_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;
  if exists (
    select 1 from classrooms where teacher_id = v_uid and school_id = p_school_id
  ) then
    raise exception 'Bu kuruma bağlı sınıfınız var; önce sınıfı silin.' using errcode = '22023';
  end if;
  delete from teacher_schools where teacher_id = v_uid and school_id = p_school_id;
end;
$function$;

revoke all on function public.add_my_school(text, text, text, text, text) from public, anon;
revoke all on function public.complete_my_school(uuid, text, text, text, text) from public, anon;
revoke all on function public.remove_my_school(uuid) from public, anon;
grant execute on function public.add_my_school(text, text, text, text, text) to authenticated;
grant execute on function public.complete_my_school(uuid, text, text, text, text) to authenticated;
grant execute on function public.remove_my_school(uuid) to authenticated;

-- Öğrencinin sınıfları, kurum adıyla
create or replace function public.get_my_classrooms()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'classroom_id', c.id,
           'name',         c.name,
           'grade',        c.grade,
           'teacher_name', coalesce(t.full_name, 'Öğretmen'),
           'joined_at',    m.joined_at,
           'school_name',  s.ad
         ) order by m.joined_at desc), '[]'::jsonb)
  from classroom_members m
  join classrooms c on c.id = m.classroom_id
  left join profiles t on t.id = c.teacher_id
  left join schools s on s.id = c.school_id
  where m.student_id = auth.uid();
$function$;

-- Sınıfa katılma: eski hali (kurum sınıftan geldiği için profil güncellenmez)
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

  select id, name into v_room
  from classrooms
  where invite_code = upper(trim(p_code));
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  insert into classroom_members (classroom_id, student_id)
  values (v_room.id, v_uid)
  on conflict (classroom_id, student_id) do nothing;
  get diagnostics v_new = row_count;

  return jsonb_build_object(
    'status', case when v_new = 1 then 'joined' else 'already_member' end,
    'name',   v_room.name
  );
end;
$function$;

drop function if exists public.set_my_school(text, text, text, text);
alter table public.profiles drop column if exists school_id;

-- Öğrenci okul yazmıyor; kurum sınıftan geliyor
update public.profiles set school_name = null
where role = 'student' and school_name is not null and id::text not like 'demo-kasim-%';

commit;

-- Geri alma (veri kaybı: kurum–öğretmen ve sınıf–kurum bağları gider):
-- begin;
-- drop trigger if exists classrooms_school_guard on public.classrooms;
-- drop function if exists public.classroom_school_guard();
-- drop function if exists public.add_my_school(text, text, text, text, text);
-- drop function if exists public.complete_my_school(uuid, text, text, text, text);
-- drop function if exists public.remove_my_school(uuid);
-- alter table public.classrooms drop column if exists school_id;
-- drop table if exists public.teacher_schools;
-- alter table public.schools drop column if exists tur;
-- get_my_classrooms: school_name alanı olmadan yeniden tanımla.
-- commit;
