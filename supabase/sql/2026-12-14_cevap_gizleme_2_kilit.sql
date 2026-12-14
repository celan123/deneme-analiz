-- =============================================================================
-- ARMA LİG — Doğru cevapları sınav bitene kadar gizleme, 2. ADIM (2026-12-14)
--
-- ÖNCE 1. adım çalıştırılmış ve yeni site yayında olmalı; yoksa öğrenciler
-- soruları göremez. Sınav sürerken çalıştırma: eski sürümü açık kalan
-- sekmelerin yenilenmesi gerekir.
-- =============================================================================
begin;

-- Havuzun tamamını yalnızca öğretmen ve admin okur
drop policy if exists pool_select_all on public.question_pool;
drop policy if exists pool_select_staff on public.question_pool;
drop policy if exists pool_select_anon_cevapsiz on public.question_pool;
create policy pool_select_staff on public.question_pool
  for select to authenticated using ((select public.is_staff()));

-- Girişsiz erişim: yalnızca cevapsız sütunlar. Soru üretim becerilerindeki
-- havuz-kontrol.mjs kopya kontrolü için bunları okur.
create policy pool_select_anon_cevapsiz on public.question_pool
  for select to anon using (true);
revoke select on public.question_pool from anon;
grant select (id, subject, grade, question_text, options, archived_at)
  on public.question_pool to anon;

-- Sınav bitmeden öğrenci yalnızca kendi sonucunu görür; başkalarının
-- işaretlerinden doğru cevap tahmin edilemez.
create or replace function public.get_exam_results(p_exam_id text)
returns jsonb
language plpgsql stable security definer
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

  v_staff := public.is_staff();
  v_open  := public.exam_answers_open(p_exam_id);
  select exists (
    select 1 from exam_participations
    where exam_id = p_exam_id and user_id = v_uid
  ) into v_joined;

  -- Sınava katılmamış öğrenci başkalarının sonuçlarını göremez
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

commit;

-- GERİ ALMA (site yeni sürümde kalsa da çalışır; cevaplar yeniden okunabilir olur)
-- drop policy if exists pool_select_staff on public.question_pool;
-- drop policy if exists pool_select_anon_cevapsiz on public.question_pool;
-- grant select on public.question_pool to anon;
-- create policy pool_select_all on public.question_pool for select using (true);
-- get_exam_results'ın önceki hâli: supabase/sql/2026-11-28_rls_sertlestirme_4_rpc.sql
