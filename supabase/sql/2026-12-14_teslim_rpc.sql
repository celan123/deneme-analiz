-- =============================================================================
-- ARMA LİG — Atomik ve tekrar güvenli sınav teslimi (2026-12-14)
-- Supabase SQL Editor'da tek seferde çalıştırın. Tekrar çalıştırmak güvenlidir.
-- Var olan tablo, kural ve veriler değişmez; bir fonksiyon ve iki indeks eklenir.
--
-- Neden: Teslim üç ayrı insert idi (students, student_answers,
-- exam_participations). Ortada kesilirse yarım kayıt kalıyordu. Bu fonksiyon
-- üçünü tek işlemde yazar: ya hepsi kaydolur ya hiçbiri.
--
-- Sıra önemli değil: ön yüz fonksiyonu bulamazsa eski üç adımlı yola döner,
-- fonksiyon kurulunca kendiliğinden kullanmaya başlar.
-- =============================================================================

create or replace function public.submit_exam_attempt(
  p_exam_id            text,
  p_student_id         text,
  p_full_name          text,
  p_classroom          text,
  p_participation_type text,
  p_school_name        text,
  p_answers            jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  -- Örnek (demo-) ve elle açılmış kayıtların üzerine yazılamaz
  if p_student_id is null or p_student_id !~ '^stu-[0-9A-Za-z-]{8,64}$' then
    raise exception 'Geçersiz öğrenci kayıt kimliği.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_answers) is distinct from 'array' then
    raise exception 'Cevap listesi geçersiz.' using errcode = '22023';
  end if;

  -- Yanıtı kaybolan önceki deneme kaydolduysa yeniden yazma
  if exists (
    select 1 from exam_participations
    where exam_id = p_exam_id and student_id = p_student_id and user_id = v_uid
  ) then
    return jsonb_build_object('status', 'already_saved');
  end if;

  -- Başka bir hesabın kaydına cevap eklenemez
  if exists (
    select 1 from exam_participations
    where student_id = p_student_id and user_id is distinct from v_uid
  ) then
    raise exception 'Bu kayıt başka bir kullanıcıya ait.' using errcode = '42501';
  end if;

  insert into students (id, full_name, classroom)
  values (
    p_student_id,
    coalesce(nullif(trim(p_full_name), ''), 'Öğrenci'),
    coalesce(p_classroom, '')
  )
  on conflict (id) do nothing;

  -- Yalnızca bu sınavın soruları kabul edilir
  insert into student_answers
    (exam_id, student_id, question_id, selected_option, time_spent_seconds, change_count)
  select
    p_exam_id, p_student_id, a.question_id, a.selected_option,
    greatest(0, coalesce(a.time_spent_seconds, 0)),
    greatest(0, coalesce(a.change_count, 0))
  from jsonb_to_recordset(p_answers) as a(
    question_id text, selected_option text,
    time_spent_seconds integer, change_count integer
  )
  join exam_questions q
    on q.exam_id = p_exam_id and q.question_id = a.question_id
  on conflict (exam_id, student_id, question_id) do nothing;

  select count(*) into v_count
  from student_answers
  where exam_id = p_exam_id and student_id = p_student_id;

  if v_count = 0 then
    raise exception 'Bu sınava ait cevap bulunamadı.' using errcode = '22023';
  end if;

  insert into exam_participations
    (exam_id, student_id, user_id, participation_type, school_name)
  values (
    p_exam_id, p_student_id, v_uid,
    case when p_participation_type = 'GUEST' then 'GUEST' else 'OFFICIAL' end,
    nullif(trim(p_school_name), '')
  )
  on conflict (exam_id, student_id) do nothing;

  return jsonb_build_object('status', 'saved', 'answers', v_count);
end;
$$;

revoke all on function public.submit_exam_attempt(text, text, text, text, text, text, jsonb)
  from public, anon;
grant execute on function public.submit_exam_attempt(text, text, text, text, text, text, jsonb)
  to authenticated;

-- Öğrencinin lobisi (user_id) ve RLS kontrolleri (student_id) tüm tabloyu taramasın
create index if not exists idx_exam_participations_user
  on public.exam_participations (user_id);
create index if not exists idx_exam_participations_student
  on public.exam_participations (student_id);

-- PostgREST yeni fonksiyonu hemen görsün
notify pgrst, 'reload schema';

-- =============================================================================
-- KONTROL (yalnızca okur): true, false dönmeli
-- =============================================================================
-- select
--   has_function_privilege('authenticated', 'public.submit_exam_attempt(text,text,text,text,text,text,jsonb)', 'execute') as ogrenci,
--   has_function_privilege('anon', 'public.submit_exam_attempt(text,text,text,text,text,text,jsonb)', 'execute') as girissiz;

-- =============================================================================
-- GERİ ALMA (ön yüz kendiliğinden eski üç adımlı yola döner)
-- =============================================================================
-- drop function if exists public.submit_exam_attempt(text, text, text, text, text, text, jsonb);
-- drop index if exists public.idx_exam_participations_user;
-- drop index if exists public.idx_exam_participations_student;
