-- Ortak sınıf: aynı kurumdaki öğretmenler bir sınıfı birlikte yönetir (2026-12-17)
--
-- Kullanıcının kararı: S.E. İHO'daki ikinci bir öğretmen 5/A'yı kendine
-- tanımlamak isterse öğrencilere yeni kod gönderilmez. Öğretmen kurumundaki
-- sınıfa "katılma isteği" gönderir; sınıfın onaylı öğretmenlerinden herhangi
-- biri onaylar. Onaylanan öğretmen sahip konumuna geçer (o da sonraki
-- istekleri onaylayabilir, kod yenileyebilir, öğrenci çıkarabilir).
--
-- 1) classroom_teachers: sınıf–öğretmen bağı, durum ONAYLI ya da BEKLIYOR.
--    Sınıfı açan öğretmen otomatik ONAYLI eklenir (tetikleyici + mevcutlar).
--    classrooms.teacher_id "açan öğretmen" olarak kalır.
-- 2) my_classroom_ids(): kişinin onaylı olduğu sınıflar. Sınıf, üye, profil,
--    bekleme odası kuralları ve exam_in_my_classroom / get_exam_results
--    "teacher_id = ben" yerine bunu kullanır.
-- 3) Sınıf yalnızca tek öğretmeni kalmışsa silinebilir; başka öğretmen
--    varsa öğretmen sınıftan ayrılır.
-- 4) RPC'ler: list_school_classrooms, request_classroom_join,
--    decide_classroom_request, leave_classroom, remove_classroom_teacher,
--    get_classroom_teachers. remove_my_school ortak sınıfları da sayar.
--
-- Çalıştırma: 2026-12-17_kurumlar.sql'den sonra bir kez. Geri alma en altta.

begin;

create table if not exists public.classroom_teachers (
  classroom_id text not null references public.classrooms(id) on delete cascade,
  teacher_id   uuid not null references public.profiles(id) on delete cascade,
  durum        text not null default 'BEKLIYOR' check (durum in ('ONAYLI', 'BEKLIYOR')),
  requested_at timestamptz not null default now(),
  approved_by  uuid references public.profiles(id) on delete set null,
  approved_at  timestamptz,
  primary key (classroom_id, teacher_id)
);
create index if not exists classroom_teachers_teacher_idx
  on public.classroom_teachers(teacher_id);

alter table public.classroom_teachers enable row level security;
revoke all on public.classroom_teachers from anon;
-- Okuma ve yazma yalnızca aşağıdaki fonksiyonlarla
revoke all on public.classroom_teachers from authenticated;

-- Kişinin onaylı öğretmeni olduğu sınıflar (kurallarda kullanılır)
create or replace function public.my_classroom_ids()
 returns setof text
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select classroom_id from classroom_teachers
  where teacher_id = auth.uid() and durum = 'ONAYLI';
$function$;

create or replace function public.classroom_teacher_count(p_classroom_id text)
 returns integer
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select count(*)::int from classroom_teachers
  where classroom_id = p_classroom_id and durum = 'ONAYLI';
$function$;

revoke all on function public.my_classroom_ids() from public;
revoke all on function public.classroom_teacher_count(text) from public;
grant execute on function public.my_classroom_ids() to authenticated, anon;
grant execute on function public.classroom_teacher_count(text) to authenticated, anon;

-- Sınıfı açan öğretmen sınıfın ilk onaylı öğretmenidir
create or replace function public.classroom_add_creator()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  insert into classroom_teachers (classroom_id, teacher_id, durum, approved_at)
  values (new.id, new.teacher_id, 'ONAYLI', now())
  on conflict (classroom_id, teacher_id) do update set durum = 'ONAYLI';
  return new;
end;
$function$;

drop trigger if exists classrooms_add_creator on public.classrooms;
create trigger classrooms_add_creator
  after insert on public.classrooms
  for each row execute function public.classroom_add_creator();

insert into public.classroom_teachers (classroom_id, teacher_id, durum, requested_at, approved_at)
select id, teacher_id, 'ONAYLI', created_at, created_at from public.classrooms
on conflict do nothing;

-- ---------------------------------------------------------------- kurallar
drop policy if exists classrooms_select_owner on public.classrooms;
create policy classrooms_select_owner on public.classrooms
  for select to authenticated
  using ((select public.is_admin())
         or ((select public.is_staff()) and id in (select public.my_classroom_ids())));

drop policy if exists classrooms_update_owner on public.classrooms;
create policy classrooms_update_owner on public.classrooms
  for update to authenticated
  using ((public.is_staff() and id in (select public.my_classroom_ids())) or public.is_admin())
  with check ((public.is_staff() and id in (select public.my_classroom_ids())) or public.is_admin());

-- Başka onaylı öğretmeni olan sınıf silinmez (öğretmen ayrılır)
drop policy if exists classrooms_delete_owner on public.classrooms;
create policy classrooms_delete_owner on public.classrooms
  for delete to authenticated
  using (public.is_admin()
         or (public.is_staff() and id in (select public.my_classroom_ids())
             and public.classroom_teacher_count(id) <= 1));

drop policy if exists members_select_own_or_teacher on public.classroom_members;
create policy members_select_own_or_teacher on public.classroom_members
  for select to authenticated
  using (student_id = (select auth.uid())
         or (select public.is_admin())
         or classroom_id in (select public.my_classroom_ids()));

drop policy if exists members_delete_self_or_teacher on public.classroom_members;
create policy members_delete_self_or_teacher on public.classroom_members
  for delete to authenticated
  using (student_id = auth.uid()
         or public.is_admin()
         or classroom_id in (select public.my_classroom_ids()));

drop policy if exists profiles_select_own_or_teacher on public.profiles;
create policy profiles_select_own_or_teacher on public.profiles
  for select to authenticated
  using (id = (select auth.uid())
         or (select public.is_admin())
         or id in (select m.student_id from public.classroom_members m
                   where m.classroom_id in (select public.my_classroom_ids())));

drop policy if exists waiting_select_own_or_teacher on public.exam_waiting_room;
create policy waiting_select_own_or_teacher on public.exam_waiting_room
  for select to authenticated
  using (user_id = (select auth.uid())
         or (select public.is_admin())
         or ((select public.is_staff()) and (
               exam_id in (select e.id from public.exams e where e.owner_id = (select auth.uid()))
               or user_id in (select m.student_id from public.classroom_members m
                              where m.classroom_id in (select public.my_classroom_ids())))));

-- Sınav, öğretmenin (ortak) sınıflarından birine atanmış mı
create or replace function public.exam_in_my_classroom(p_exam_id text, p_classroom_id text default null)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select auth.uid() is not null and (
    exists (
      select 1 from exam_classrooms ec
      where ec.exam_id = p_exam_id
        and ec.classroom_id in (select public.my_classroom_ids())
    )
    or p_classroom_id in (select public.my_classroom_ids())
  );
$function$;

-- Sonuçlar: atanan öğretmen kendi (ortak) sınıflarının öğrencilerini görür
create or replace function public.get_exam_results(p_exam_id text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_uid      uuid := auth.uid();
  v_manage   boolean;
  v_assigned boolean;
  v_joined   boolean;
  v_open     boolean;
  v_result   jsonb;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  -- Admin ya da sınavın sahibi: bütün katılımcılar
  v_manage := public.can_manage_exam(p_exam_id);
  -- Sınav kendi sınıfına atanmış öğretmen: yalnızca kendi öğrencileri
  v_assigned := not v_manage and public.is_staff() and public.exam_in_my_classroom(
    p_exam_id, (select classroom_id from exams where id = p_exam_id)
  );
  v_open := public.exam_answers_open(p_exam_id);
  select exists (
    select 1 from exam_participations
    where exam_id = p_exam_id and user_id = v_uid
  ) into v_joined;

  -- Sınava katılmamış kişi başkalarının sonuçlarını göremez
  if not v_manage and not v_assigned and not v_joined then
    return jsonb_build_object('students', '[]'::jsonb, 'answers', '[]'::jsonb);
  end if;

  with parts as (
    select distinct on (student_id)
      student_id, user_id, participation_type::text as participation_type, school_name
    from exam_participations
    where exam_id = p_exam_id
    order by student_id, created_at desc
  ),
  my_students as (
    select m.student_id as user_id
    from classroom_members m
    where v_assigned and m.classroom_id in (select public.my_classroom_ids())
  ),
  stu as (
    select
      s.id                                   as real_id,
      (v_manage or p.user_id = v_uid
        or p.user_id in (select user_id from my_students)) as visible,
      s.full_name, s.classroom,
      coalesce(p.participation_type, 'OFFICIAL') as participation_type,
      p.school_name
    from students s
    left join parts p on p.student_id = s.id
    where s.id in (select distinct student_id from student_answers where exam_id = p_exam_id)
      and (
        v_manage
        or p.user_id = v_uid
        or p.user_id in (select user_id from my_students)
        or (v_open and not v_assigned)
      )
  ),
  stu_out as (
    select
      real_id,
      visible,
      case when visible then real_id else 'p-' || left(md5(real_id), 12) end as out_id,
      jsonb_build_object(
        'id',                 case when visible then real_id else 'p-' || left(md5(real_id), 12) end,
        'full_name',          case when visible then full_name else public.mask_student_name(full_name) end,
        'classroom',          classroom,
        'participation_type', participation_type,
        'school_name',        case when visible then school_name else null end
      ) as obj
    from stu
  )
  select jsonb_build_object(
    'students', coalesce((select jsonb_agg(obj) from stu_out), '[]'::jsonb),
    'answers',  coalesce((
      select jsonb_agg(
        case when so.visible then
          to_jsonb(a)
        else
          jsonb_build_object(
            'exam_id',         a.exam_id,
            'student_id',      so.out_id,
            'question_id',     a.question_id,
            'selected_option', a.selected_option
          )
        end
      )
      from student_answers a
      join stu_out so on so.real_id = a.student_id
      where a.exam_id = p_exam_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$function$;

-- ---------------------------------------------------------------- RPC'ler

-- Öğretmenin kurumlarındaki, henüz onaylı öğretmeni olmadığı sınıflar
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
    and coalesce(mine.durum, '') <> 'ONAYLI';
$function$;

-- Kurumundaki bir sınıfa katılma isteği
create or replace function public.request_classroom_join(p_classroom_id text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid  uuid := auth.uid();
  v_room record;
begin
  if v_uid is null or not public.is_staff() then
    raise exception 'Sınıfa yalnızca öğretmen katılabilir.' using errcode = '42501';
  end if;
  select c.id, c.name, c.school_id into v_room from classrooms c where c.id = p_classroom_id;
  if not found then
    raise exception 'Sınıf bulunamadı.' using errcode = '22023';
  end if;
  if v_room.school_id is null or not exists (
    select 1 from teacher_schools where teacher_id = v_uid and school_id = v_room.school_id
  ) then
    raise exception 'Bu sınıf sizin kurumlarınızdan birine ait değil.' using errcode = '42501';
  end if;

  insert into classroom_teachers (classroom_id, teacher_id, durum)
  values (p_classroom_id, v_uid, 'BEKLIYOR')
  on conflict (classroom_id, teacher_id) do nothing;

  return jsonb_build_object('name', v_room.name,
    'durum', (select durum from classroom_teachers
              where classroom_id = p_classroom_id and teacher_id = v_uid));
end;
$function$;

-- Onaylı öğretmen bekleyen isteği onaylar ya da reddeder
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
    public.is_admin()
    or exists (select 1 from classroom_teachers where classroom_id = p_classroom_id
               and teacher_id = v_uid and durum = 'ONAYLI')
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

-- Öğretmen sınıftan ayrılır ya da isteğini geri alır (son öğretmen ayrılamaz)
create or replace function public.leave_classroom(p_classroom_id text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid   uuid := auth.uid();
  v_durum text;
begin
  select durum into v_durum from classroom_teachers
  where classroom_id = p_classroom_id and teacher_id = v_uid;
  if v_durum is null then
    return;
  end if;
  if v_durum = 'ONAYLI' and public.classroom_teacher_count(p_classroom_id) <= 1 then
    raise exception 'Sınıfın tek öğretmenisiniz; ayrılmak yerine sınıfı silebilirsiniz.'
      using errcode = '22023';
  end if;
  delete from classroom_teachers where classroom_id = p_classroom_id and teacher_id = v_uid;
end;
$function$;

-- Onaylı öğretmen başka bir öğretmeni sınıftan çıkarır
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
    public.is_admin()
    or exists (select 1 from classroom_teachers where classroom_id = p_classroom_id
               and teacher_id = v_uid and durum = 'ONAYLI')
  ) then
    raise exception 'Bu sınıfın öğretmeni değilsiniz.' using errcode = '42501';
  end if;
  if p_teacher_id = v_uid then
    raise exception 'Kendinizi çıkarmak için "Sınıftan ayrıl"ı kullanın.' using errcode = '22023';
  end if;
  delete from classroom_teachers where classroom_id = p_classroom_id and teacher_id = p_teacher_id;
end;
$function$;

-- Öğretmenin sınıflarındaki öğretmenler ve bekleyen istekler
create or replace function public.get_classroom_teachers()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'classroom_id', ct.classroom_id,
           'teacher_id',   ct.teacher_id,
           'full_name',    coalesce(p.full_name, 'Öğretmen'),
           'durum',        ct.durum
         ) order by ct.durum, ct.approved_at nulls last, ct.requested_at), '[]'::jsonb)
  from classroom_teachers ct
  left join profiles p on p.id = ct.teacher_id
  where public.is_admin() or ct.classroom_id in (select public.my_classroom_ids());
$function$;

-- Kurum çıkarılırken o kurumdaki ortak sınıflar da sayılır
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

revoke all on function public.list_school_classrooms() from public, anon;
revoke all on function public.request_classroom_join(text) from public, anon;
revoke all on function public.decide_classroom_request(text, uuid, boolean) from public, anon;
revoke all on function public.leave_classroom(text) from public, anon;
revoke all on function public.remove_classroom_teacher(text, uuid) from public, anon;
revoke all on function public.get_classroom_teachers() from public, anon;
grant execute on function public.list_school_classrooms() to authenticated;
grant execute on function public.request_classroom_join(text) to authenticated;
grant execute on function public.decide_classroom_request(text, uuid, boolean) to authenticated;
grant execute on function public.leave_classroom(text) to authenticated;
grant execute on function public.remove_classroom_teacher(text, uuid) to authenticated;
grant execute on function public.get_classroom_teachers() to authenticated;

commit;

-- Geri alma: kuralları "c.teacher_id = auth.uid()" haline döndür (önceki
-- tanımlar 2026-11-28_rls_sertlestirme_*.sql ve 2026-12-14_*.sql'de),
-- exam_in_my_classroom ve get_exam_results'ı eski haline getir, sonra:
-- drop function public.list_school_classrooms(), public.request_classroom_join(text),
--   public.decide_classroom_request(text, uuid, boolean), public.leave_classroom(text),
--   public.remove_classroom_teacher(text, uuid), public.get_classroom_teachers();
-- drop trigger classrooms_add_creator on public.classrooms;
-- drop function public.classroom_add_creator();
-- drop table public.classroom_teachers;  (ortak öğretmen bağları gider)
-- drop function public.my_classroom_ids(), public.classroom_teacher_count(text);
