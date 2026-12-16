-- Öğretmen yalnızca kendi hazırladığı sınavı görür (2026-12-16)
--
-- 1) exams okuma kuralı: öğretmen (teacher) yalnızca owner_id'si kendisi olan
--    sınavları okur. Admin hepsini, öğrenci ve girişsiz ziyaretçi eskisi gibi
--    okur (öğrencinin hangi sınavı gördüğünü uygulama kendisi süzüyor).
-- 2) get_exam_results / get_exam_answer_key: "öğretmen" ayrıcalığı (bütün
--    öğrenci adları, cevaplar, çözümler) yalnızca sınavın sahibine ve admin'e
--    verilir. Başka öğretmenin sınavında öğretmen, sıradan katılımcı gibi
--    işlem görür.
--
-- Çalıştırma: Supabase SQL Editor'de bir kez. Geri alma en altta.

begin;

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
  );

-- 2) Sonuçlar: öğretmen ayrıcalığı yalnızca sınav sahibine -----------------
create or replace function public.get_exam_results(p_exam_id text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_uid    uuid := auth.uid();
  v_staff  boolean;
  v_joined boolean;
  v_open   boolean;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  -- Yalnızca admin ya da sınavın sahibi olan öğretmen tam veriyi görür
  v_staff := public.can_manage_exam(p_exam_id);
  v_open  := public.exam_answers_open(p_exam_id);
  select exists (
    select 1 from exam_participations
    where exam_id = p_exam_id and user_id = v_uid
  ) into v_joined;

  -- Sınava katılmamış kişi başkalarının sonuçlarını göremez
  if not v_staff and not v_joined then
    return jsonb_build_object('students', '[]'::jsonb, 'answers', '[]'::jsonb);
  end if;

  with parts as (
    select distinct on (student_id)
      student_id, user_id, participation_type::text as participation_type, school_name
    from exam_participations
    where exam_id = p_exam_id
    order by student_id, created_at desc
  ),
  stu as (
    select
      s.id                                   as real_id,
      (v_staff or p.user_id = v_uid)         as visible,
      s.full_name, s.classroom,
      coalesce(p.participation_type, 'OFFICIAL') as participation_type,
      p.school_name
    from students s
    left join parts p on p.student_id = s.id
    where s.id in (select distinct student_id from student_answers where exam_id = p_exam_id)
      and (v_staff or v_open or p.user_id = v_uid)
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

-- 3) Cevap anahtarı: öğretmen ayrıcalığı yalnızca sınav sahibine -----------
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
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  -- Yalnızca admin ya da sınavın sahibi olan öğretmen anahtarı hemen görür
  v_staff := public.can_manage_exam(p_exam_id);
  select coalesce(show_solutions_after_finish, true), ends_at
    into v_solutions, v_ends_at
  from exams where id = p_exam_id;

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
-- drop policy if exists exams_select_visible on public.exams;
-- create policy exams_select_all on public.exams for select to public using (true);
-- get_exam_results ve get_exam_answer_key için önceki tanımlar:
--   supabase/sql/2026-12-14_cevap_gizleme_1_fonksiyonlar.sql (anahtar)
--   supabase/sql/2026-12-14_cevap_gizleme_2_kilit.sql (sonuçlar)
--   (tek fark: v_staff := public.is_staff();)
