-- Öğretmen kendi sınavını VE kendi sınıflarına atanmış sınavları görür (2026-12-16)
--
-- 2026-12-16_ogretmen_yalnizca_kendi_sinavi.sql'i genişletir.
-- 1) exams okuma kuralı: öğretmen kendi sınavını (owner_id) ve kendi
--    sınıflarından birine atanmış sınavı okur. Değiştirme yetkisi
--    değişmedi: yalnızca sahibi ve admin (2026-12-14_sinav_sahipligi.sql).
-- 2) get_exam_results: sınıfına atanmış (ama sahibi olmadığı) sınavda
--    öğretmen yalnızca KENDİ sınıflarındaki öğrencilerin sonuçlarını tam
--    görür; başka sınıfların öğrencileri listeye hiç gelmez.
-- 3) get_exam_answer_key: sınıfına atanmış sınavda öğretmen anahtarı ve
--    çözümleri sahibi gibi görür (analiz için).
--
-- Çalıştırma: Supabase SQL Editor'de bir kez. Geri alma en altta.

begin;

-- Yardımcı: sınav, çağıranın sınıflarından birine atanmış mı?
-- exams tablosunu okumaz (kuralın kendi kendini çağırmaması için);
-- eski tek sınıf alanı (exams.classroom_id) ikinci parametreyle gelir.
create or replace function public.exam_in_my_classroom(p_exam_id text, p_classroom_id text default null)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select auth.uid() is not null and (
    exists (
      select 1 from exam_classrooms ec
      join classrooms c on c.id = ec.classroom_id
      where ec.exam_id = p_exam_id and c.teacher_id = auth.uid()
    )
    or exists (
      select 1 from classrooms c
      where c.id = p_classroom_id and c.teacher_id = auth.uid()
    )
  );
$function$;

-- Okuma kuralı girişsiz ziyaretçide de bu fonksiyonu çağırabilir; giriş
-- yoksa false döner, o yüzden anon'dan çalıştırma yetkisi alınmıyor.
grant execute on function public.exam_in_my_classroom(text, text) to anon, authenticated;

-- 1) Okuma kuralı -----------------------------------------------------------
drop policy if exists exams_select_all on public.exams;
drop policy if exists exams_select_visible on public.exams;

create policy exams_select_visible on public.exams
  for select
  to public
  using (
    owner_id = (select auth.uid())
    or not (select public.is_staff())
    or (select public.is_admin())
    or public.exam_in_my_classroom(id, classroom_id)
  );

-- 2) Sonuçlar ----------------------------------------------------------------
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
    join classrooms c on c.id = m.classroom_id
    where v_assigned and c.teacher_id = v_uid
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

-- 3) Cevap anahtarı ----------------------------------------------------------
create or replace function public.get_exam_answer_key(p_exam_id text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid       uuid := auth.uid();
  v_staff     boolean;
  v_solutions boolean;
  v_ends_at   timestamptz;
  v_class     text;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  select coalesce(show_solutions_after_finish, true), ends_at, classroom_id
    into v_solutions, v_ends_at, v_class
  from exams where id = p_exam_id;

  -- Admin, sınavın sahibi ya da sınav kendi sınıfına atanmış öğretmen
  v_staff := public.can_manage_exam(p_exam_id)
    or (public.is_staff() and public.exam_in_my_classroom(p_exam_id, v_class));

  if not v_staff then
    if not exists (
      select 1 from exam_participations
      where exam_id = p_exam_id and user_id = v_uid
    ) then
      return jsonb_build_object('revealed', false, 'wait_seconds', null, 'key', '[]'::jsonb);
    end if;

    if not public.exam_answers_open(p_exam_id) then
      return jsonb_build_object(
        'revealed', false,
        'wait_seconds', greatest(0, ceil(extract(epoch from v_ends_at - now())))::integer,
        'key', '[]'::jsonb
      );
    end if;
  end if;

  return jsonb_build_object(
    'revealed', true,
    'wait_seconds', 0,
    'key', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',                  q.id,
        'correct_option',      q.correct_option,
        'solution',            case when v_staff or v_solutions then q.solution end,
        'distractor_analysis', case when v_staff or v_solutions then q.distractor_analysis end
      ))
      from exam_questions eq
      join question_pool q on q.id = eq.question_id
      where eq.exam_id = p_exam_id
    ), '[]'::jsonb)
  );
end;
$function$;

commit;

-- GERİ ALMA -----------------------------------------------------------------
-- 2026-12-16_ogretmen_yalnizca_kendi_sinavi.sql'i yeniden çalıştırın
-- (kural ve iki fonksiyon önceki hâline döner), ardından:
-- drop function if exists public.exam_in_my_classroom(text, text);
