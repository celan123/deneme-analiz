-- =============================================================================
-- ARMA LİG — Doğru cevapları sınav bitene kadar gizleme, 1. ADIM (2026-12-14)
--
-- Yalnızca yeni fonksiyon ekler; yayındaki siteyi etkilemez.
-- Sıra: bu dosya → siteyi yayınla → 2. adım (cevap_gizleme_2_kilit.sql)
-- =============================================================================
begin;

-- Cevaplar açıldı mı? Bitiş saati olan sınavda bitişte, olmayan sınavda hemen
-- (öğrenci yine de önce teslim etmek zorunda), kapatılan sınavda her zaman.
create or replace function public.exam_answers_open(p_exam_id text)
returns boolean
language sql stable
set search_path to 'public'
as $$
  select coalesce((
    select upper(coalesce(status, 'PUBLISHED')) = 'CLOSED'
        or ends_at is null
        or now() >= ends_at
    from exams where id = p_exam_id
  ), false);
$$;

-- Sınav soruları: doğru cevap, çözüm ve çeldirici notu OLMADAN
create or replace function public.get_exam_questions(p_exam_id text)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if auth.uid() is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id',              q.id,
        'question_number', eq.question_number,
        'subject',         q.subject,
        'outcome_code',    q.outcome_code,
        'outcome_title',   q.outcome_title,
        'question_type',   q.question_type,
        'question_text',   q.question_text,
        'options',         q.options,
        'grade',           q.grade,
        'unit',            q.unit,
        'difficulty',      q.difficulty,
        'svg_code',        q.svg_code
      ) order by eq.question_number
    )
    from exam_questions eq
    join question_pool q on q.id = eq.question_id
    where eq.exam_id = p_exam_id
  ), '[]'::jsonb);
end;
$$;

-- Cevap anahtarı: öğretmen/admin'e her zaman; öğrenciye sınavı teslim etmişse
-- ve sınav bittiyse. Henüz açılmadıysa kaç saniye kaldığını döndürür.
create or replace function public.get_exam_answer_key(p_exam_id text)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid       uuid := auth.uid();
  v_staff     boolean;
  v_solutions boolean;
  v_ends_at   timestamptz;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  v_staff := public.is_staff();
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
        -- "Çözümleri göster" kapalıysa öğrenciye çözüm metni gönderilmez
        'solution',            case when v_staff or v_solutions then q.solution end,
        'distractor_analysis', case when v_staff or v_solutions then q.distractor_analysis end
      ))
      from exam_questions eq
      join question_pool q on q.id = eq.question_id
      where eq.exam_id = p_exam_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.exam_answers_open(text)   from public, anon;
revoke all on function public.get_exam_questions(text)  from public, anon;
revoke all on function public.get_exam_answer_key(text) from public, anon;
grant execute on function public.exam_answers_open(text)   to authenticated;
grant execute on function public.get_exam_questions(text)  to authenticated;
grant execute on function public.get_exam_answer_key(text) to authenticated;

commit;

-- GERİ ALMA (önce siteyi eski sürüme döndür)
-- drop function if exists public.get_exam_answer_key(text);
-- drop function if exists public.get_exam_questions(text);
-- drop function if exists public.exam_answers_open(text);
