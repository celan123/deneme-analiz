-- Kurum yöneticisi (2026-12-17)
--
-- Kullanıcının kararı: kurum yöneticisi davet kodunu yalnızca site yöneticisi
-- (admin) üretir; kod tek bir kuruma bağlıdır. Yönetici kendi kurumunda:
--   - bütün sınıfları, öğretmenleri, öğrencileri ve bu sınıflara atanmış
--     sınavların sonuçlarını görür,
--   - sınıfları yönetir: katılma isteklerini onaylar, öğretmeni sınıftan
--     çıkarır, sınıf kodunu görür ve yeniler, öğrenci çıkarır,
--   - öğretmeni kurumdan çıkarır (o kurumun sınıflarından da ayrılır),
--   - kendi sınavını kurumdaki bütün sınıflara atayabilir (sınav sahibi
--     olarak zaten yapabiliyor; sınıflar artık listesinde).
-- Yönetici aynı zamanda öğretmendir (sınıf açar, sınav hazırlar). Kuruma
-- öğretmen eklemek için yönetici onayı gerekmez.
--
-- 1) school_admins: kurum–yönetici bağı. school_admin_invites: admin kodları.
-- 2) my_classroom_ids() = onaylı öğretmeni olunan sınıflar + yöneticisi
--    olunan kurumların sınıfları. Sınıf silme yalnızca sınıfın öğretmenine
--    (my_member_classroom_ids).
-- 3) claim_teacher_invite yönetici kodunu da tanır (kayıt ekranı aynı alan).
--
-- Çalıştırma: 2026-12-17_ortak_sinif.sql'den sonra bir kez. Geri alma en altta.

begin;

create table if not exists public.school_admins (
  school_id  uuid not null references public.schools(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  invited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (school_id, user_id)
);
create index if not exists school_admins_user_idx on public.school_admins(user_id);
alter table public.school_admins enable row level security;
revoke all on public.school_admins from anon;
revoke all on public.school_admins from authenticated;
grant select on public.school_admins to authenticated;
drop policy if exists school_admins_select on public.school_admins;
create policy school_admins_select on public.school_admins
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create table if not exists public.school_admin_invites (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  school_id  uuid not null references public.schools(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  expires_at timestamptz not null,
  used_by    uuid references public.profiles(id) on delete set null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
alter table public.school_admin_invites enable row level security;
revoke all on public.school_admin_invites from anon;
revoke all on public.school_admin_invites from authenticated;

-- ------------------------------------------------------- görünürlük
create or replace function public.my_admin_school_ids()
 returns setof uuid
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select school_id from school_admins where user_id = auth.uid();
$function$;

-- Öğretmeni olunan sınıflar (silme ve ayrılma bunlara bakar)
create or replace function public.my_member_classroom_ids()
 returns setof text
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select classroom_id from classroom_teachers
  where teacher_id = auth.uid() and durum = 'ONAYLI';
$function$;

-- Görülen ve yönetilen sınıflar: öğretmeni olunanlar + yöneticisi olunan
-- kurumların sınıfları
create or replace function public.my_classroom_ids()
 returns setof text
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select classroom_id from classroom_teachers
  where teacher_id = auth.uid() and durum = 'ONAYLI'
  union
  select c.id from classrooms c
  where c.school_id in (select school_id from school_admins where user_id = auth.uid());
$function$;

revoke all on function public.my_admin_school_ids() from public;
revoke all on function public.my_member_classroom_ids() from public;
grant execute on function public.my_admin_school_ids() to authenticated, anon;
grant execute on function public.my_member_classroom_ids() to authenticated, anon;

-- Sınıfı yalnızca öğretmeni siler (yönetici silemez), tek öğretmeni kaldıysa
drop policy if exists classrooms_delete_owner on public.classrooms;
create policy classrooms_delete_owner on public.classrooms
  for delete to authenticated
  using (public.is_admin()
         or (public.is_staff() and id in (select public.my_member_classroom_ids())
             and public.classroom_teacher_count(id) <= 1));

-- Katılma isteğine karar: sınıfın öğretmeni ya da kurum yöneticisi
create or replace function public.decide_classroom_request(
  p_classroom_id text, p_teacher_id uuid, p_onay boolean
)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not (
    public.is_admin() or p_classroom_id in (select public.my_classroom_ids())
  ) then
    raise exception 'Bu sınıfın öğretmeni değilsiniz.' using errcode = '42501';
  end if;
  if not exists (select 1 from classroom_teachers where classroom_id = p_classroom_id
                 and teacher_id = p_teacher_id and durum = 'BEKLIYOR') then
    raise exception 'Bekleyen istek bulunamadı.' using errcode = '22023';
  end if;

  if p_onay then
    update classroom_teachers
       set durum = 'ONAYLI', approved_by = v_uid, approved_at = now()
     where classroom_id = p_classroom_id and teacher_id = p_teacher_id;
  else
    delete from classroom_teachers
     where classroom_id = p_classroom_id and teacher_id = p_teacher_id;
  end if;
end;
$function$;

create or replace function public.remove_classroom_teacher(p_classroom_id text, p_teacher_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not (
    public.is_admin() or p_classroom_id in (select public.my_classroom_ids())
  ) then
    raise exception 'Bu sınıfın öğretmeni değilsiniz.' using errcode = '42501';
  end if;
  if p_teacher_id = v_uid then
    raise exception 'Kendinizi çıkarmak için "Sınıftan ayrıl"ı kullanın.' using errcode = '22023';
  end if;
  delete from classroom_teachers where classroom_id = p_classroom_id and teacher_id = p_teacher_id;
end;
$function$;

-- Kurumdaki, henüz görülmeyen sınıflar (yönetici kendi kurumununkileri zaten görür)
create or replace function public.list_school_classrooms()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id',           c.id,
           'name',         c.name,
           'grade',        c.grade,
           'school_name',  s.ad,
           'teachers',     (select string_agg(coalesce(p.full_name, 'Öğretmen'), ', ' order by ct2.approved_at)
                            from classroom_teachers ct2 join profiles p on p.id = ct2.teacher_id
                            where ct2.classroom_id = c.id and ct2.durum = 'ONAYLI'),
           'member_count', (select count(*) from classroom_members m where m.classroom_id = c.id),
           'my_status',    mine.durum
         ) order by s.ad, c.name), '[]'::jsonb)
  from classrooms c
  join schools s on s.id = c.school_id
  join teacher_schools ts on ts.school_id = c.school_id and ts.teacher_id = auth.uid()
  left join classroom_teachers mine
    on mine.classroom_id = c.id and mine.teacher_id = auth.uid()
  where public.is_staff()
    and c.id not in (select public.my_classroom_ids());
$function$;

-- Kurum çıkarılırken: yöneticisi olunan kurum çıkarılamaz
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
  if exists (select 1 from school_admins where school_id = p_school_id and user_id = v_uid) then
    raise exception 'Bu kurumun yöneticisisiniz; yöneticilikten yalnızca site yöneticisi çıkarabilir.'
      using errcode = '22023';
  end if;
  if exists (
    select 1 from classroom_teachers ct join classrooms c on c.id = ct.classroom_id
    where ct.teacher_id = v_uid and ct.durum = 'ONAYLI' and c.school_id = p_school_id
  ) then
    raise exception 'Bu kuruma bağlı sınıfınız var; önce sınıfı silin ya da sınıftan ayrılın.'
      using errcode = '22023';
  end if;
  delete from classroom_teachers ct using classrooms c
   where c.id = ct.classroom_id and ct.teacher_id = v_uid and c.school_id = p_school_id;
  delete from teacher_schools where teacher_id = v_uid and school_id = p_school_id;
end;
$function$;

-- ------------------------------------------------------- öğretmen yönetimi
create or replace function public.get_school_teachers(p_school_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not (public.is_admin() or p_school_id in (select public.my_admin_school_ids())) then
    raise exception 'Bu kurumun yöneticisi değilsiniz.' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'teacher_id',  ts.teacher_id,
             'full_name',   coalesce(p.full_name, 'Öğretmen'),
             'is_school_admin', exists (select 1 from school_admins sa
                                        where sa.school_id = p_school_id and sa.user_id = ts.teacher_id),
             'class_count', (select count(*) from classroom_teachers ct
                             join classrooms c on c.id = ct.classroom_id
                             where ct.teacher_id = ts.teacher_id and ct.durum = 'ONAYLI'
                               and c.school_id = p_school_id)
           ) order by p.full_name), '[]'::jsonb)
    from teacher_schools ts
    left join profiles p on p.id = ts.teacher_id
    where ts.school_id = p_school_id
  );
end;
$function$;

-- Yönetici öğretmeni kurumdan çıkarır; öğretmen o kurumun sınıflarından da ayrılır
create or replace function public.remove_school_teacher(p_school_id uuid, p_teacher_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not (public.is_admin() or p_school_id in (select public.my_admin_school_ids())) then
    raise exception 'Bu kurumun yöneticisi değilsiniz.' using errcode = '42501';
  end if;
  if p_teacher_id = v_uid then
    raise exception 'Kendinizi kurumdan çıkaramazsınız.' using errcode = '22023';
  end if;
  if exists (select 1 from school_admins where school_id = p_school_id and user_id = p_teacher_id)
     and not public.is_admin() then
    raise exception 'Kurumun başka bir yöneticisini yalnızca site yöneticisi çıkarabilir.'
      using errcode = '42501';
  end if;
  delete from classroom_teachers ct using classrooms c
   where c.id = ct.classroom_id and ct.teacher_id = p_teacher_id and c.school_id = p_school_id;
  delete from school_admins where school_id = p_school_id and user_id = p_teacher_id;
  delete from teacher_schools where school_id = p_school_id and teacher_id = p_teacher_id;
end;
$function$;

-- ------------------------------------------------------- davet kodları
create or replace function public.create_school_admin_invite(p_school_id uuid, p_hours integer default 72)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid     uuid := auth.uid();
  v_chars   text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code    text;
  v_hours   int := greatest(1, least(coalesce(p_hours, 72), 168));
  v_expires timestamptz := now() + make_interval(hours => v_hours);
  v_id      uuid;
  i         int;
begin
  if v_uid is null or not public.is_admin() then
    return jsonb_build_object('ok', false, 'error', 'Kurum yöneticisi kodunu yalnızca site yöneticisi üretebilir.');
  end if;
  if not exists (select 1 from schools where id = p_school_id) then
    return jsonb_build_object('ok', false, 'error', 'Kurum bulunamadı.');
  end if;
  loop
    v_code := 'KY-';
    for i in 1..5 loop
      v_code := v_code || substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1);
    end loop;
    begin
      insert into school_admin_invites (code, school_id, created_by, expires_at)
      values (v_code, p_school_id, v_uid, v_expires)
      returning id into v_id;
      exit;
    exception when unique_violation then
      -- çakışırsa yeni kod
    end;
  end loop;
  return jsonb_build_object('ok', true, 'id', v_id, 'code', v_code, 'expires_at', v_expires,
    'school_name', (select ad from schools where id = p_school_id));
end;
$function$;

create or replace function public.list_school_admin_invites()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
             'id', i.id, 'code', i.code, 'expires_at', i.expires_at,
             'used_at', i.used_at, 'created_at', i.created_at,
             'school_name', s.ad, 'school_place', s.ilce || ' / ' || s.il,
             'used_by_name', p.full_name) x
    from school_admin_invites i
    join schools s on s.id = i.school_id
    left join profiles p on p.id = i.used_by
    where public.is_admin()
    order by i.created_at desc
    limit 20
  ) t;
$function$;

-- Kodu kullanan kişi o kurumun yöneticisi (ve öğretmeni) olur
create or replace function public.claim_school_admin_invite(p_code text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid    uuid := auth.uid();
  v_code   text := upper(btrim(coalesce(p_code, '')));
  v_invite record;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Oturum bulunamadı.');
  end if;
  select * into v_invite from school_admin_invites
  where upper(btrim(code)) = v_code
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Geçersiz kurum yöneticisi kodu.');
  end if;
  if v_invite.used_at is not null then
    return jsonb_build_object('ok', false, 'error', 'Bu kod daha önce kullanılmış.');
  end if;
  if v_invite.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'Bu kodun süresi dolmuş.');
  end if;

  update school_admin_invites set used_by = v_uid, used_at = now() where id = v_invite.id;
  -- Öğrenci hesabıyla gelen öğretmen olur; öğretmen ve admin rolü değişmez
  update profiles set role = 'teacher', invited_by = v_invite.created_by
  where id = v_uid and role = 'student';
  insert into teacher_schools (teacher_id, school_id) values (v_uid, v_invite.school_id)
  on conflict do nothing;
  insert into school_admins (school_id, user_id, invited_by)
  values (v_invite.school_id, v_uid, v_invite.created_by)
  on conflict do nothing;

  return jsonb_build_object('ok', true, 'school_name',
    (select ad from schools where id = v_invite.school_id));
end;
$function$;

-- Kayıt ekranındaki "davet kodu" alanı yönetici kodunu da kabul eder
create or replace function public.claim_teacher_invite(p_code text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_invite record;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Oturum bulunamadı.');
  end if;

  select coalesce(
    nullif(upper(trim(p_code)), ''),
    (select upper(trim(pending_invite_code)) from public.profiles where id = v_uid)
  ) into v_code;

  -- Bekleyen kodu her durumda temizle
  update public.profiles set pending_invite_code = null where id = v_uid;

  if v_code is null or v_code = '' then
    return jsonb_build_object('ok', false, 'error', 'Davet kodu girilmemiş.');
  end if;

  select * into v_invite from public.teacher_invites
  where upper(trim(code)) = v_code
  for update;

  if not found then
    if exists (select 1 from public.school_admin_invites where upper(btrim(code)) = v_code) then
      return public.claim_school_admin_invite(v_code);
    end if;
    return jsonb_build_object('ok', false, 'error', 'Geçersiz davet kodu.');
  end if;

  if v_invite.used_at is not null then
    return jsonb_build_object('ok', false, 'error', 'Bu kod daha önce kullanılmış.');
  end if;

  if v_invite.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'Bu kodun süresi dolmuş.');
  end if;

  update public.teacher_invites set used_by = v_uid, used_at = now() where id = v_invite.id;

  update public.profiles set role = 'teacher', invited_by = v_invite.created_by where id = v_uid;

  return jsonb_build_object('ok', true);
end;
$function$;

revoke all on function public.get_school_teachers(uuid) from public, anon;
revoke all on function public.remove_school_teacher(uuid, uuid) from public, anon;
revoke all on function public.create_school_admin_invite(uuid, integer) from public, anon;
revoke all on function public.list_school_admin_invites() from public, anon;
revoke all on function public.claim_school_admin_invite(text) from public, anon;
grant execute on function public.get_school_teachers(uuid) to authenticated;
grant execute on function public.remove_school_teacher(uuid, uuid) to authenticated;
grant execute on function public.create_school_admin_invite(uuid, integer) to authenticated;
grant execute on function public.list_school_admin_invites() to authenticated;
grant execute on function public.claim_school_admin_invite(text) to authenticated;

commit;

-- Geri alma:
-- begin;
-- claim_teacher_invite, decide_classroom_request, remove_classroom_teacher,
-- list_school_classrooms, remove_my_school ve classrooms_delete_owner'ı
-- 2026-12-17_ortak_sinif.sql'deki hallerine; my_classroom_ids'i yalnızca
-- classroom_teachers okuyan haline döndür; sonra:
-- drop function public.get_school_teachers(uuid), public.remove_school_teacher(uuid, uuid),
--   public.create_school_admin_invite(uuid, integer), public.list_school_admin_invites(),
--   public.claim_school_admin_invite(text), public.my_admin_school_ids(),
--   public.my_member_classroom_ids();
-- drop table public.school_admin_invites, public.school_admins;
-- commit;
