-- 2026-12-18: Sınav oturumu (2. adım: kilitleme).
--
-- Ön koşul: 2026-12-18_sinav_oturumu_1.sql çalıştırıldı, oturumlu ön yüz
-- yayında ve bir deneme öğrenci hesabıyla prova yapıldı. Bu dosya eski ön
-- yüzü (sorular bekleme odasında önceden yüklenen) bilerek bozar.
--
--   1) get_exam_questions: Öğrenciye sorular yalnızca sınavı sunucuda
--      başlattıysa, teslim ettiyse ya da sınav bittiyse/kapandıysa verilir;
--      aksi halde boş liste döner (hata değil: uygulama sınavı açarken bu
--      listeyi zaten kullanmaz). Öğretmen ve yönetici her zaman görür.
--      Sorular hazır kâğıttan (exam_papers) gelir.
--   2) submit_exam_attempt: Sunucuda başlatılmış oturumu olmayan öğrenci
--      teslimi resmi sayılmaz (gölge kaydedilir). Öğretmenin kendi denemesi
--      eski kurallarla işler.
--   3) exam_waiting_room kaldırılır; yerini exam_sessions aldı.

-- 1. adım çalışmadıysa hiçbir şey değiştirmeden dur
do $$
begin
  if to_regclass('public.exam_sessions') is null
     or to_regprocedure('public.sinav_kagidi(text)') is null then
    raise exception 'Önce 2026-12-18_sinav_oturumu_1.sql çalıştırılmalı. Bu dosya hiçbir şeyi değiştirmedi.';
  end if;
end;
$$;

-- 1) Sorular sınavdan önce verilmez ---------------------------------------
create or replace function public.get_exam_questions(p_exam_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  e     exams%rowtype;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  select * into e from exams where id = p_exam_id;
  if not found then
    return '[]'::jsonb;
  end if;

  if not public.is_staff()
     and not exists (
       select 1 from exam_sessions
       where exam_id = p_exam_id and user_id = v_uid and started_at is not null
     )
     and not exists (
       select 1 from exam_participations
       where exam_id = p_exam_id and user_id = v_uid
     )
     and not (
       upper(coalesce(e.status, 'PUBLISHED')) = 'CLOSED'
       or (e.ends_at is not null and now() >= e.ends_at)
     ) then
    return '[]'::jsonb;
  end if;

  return public.sinav_kagidi(p_exam_id);
end;
$$;

-- 2) Oturumsuz öğrenci teslimi resmi sayılmaz ------------------------------
create or replace function public.submit_exam_attempt(
  p_exam_id text,
  p_student_id text,
  p_full_name text,
  p_classroom text,
  p_participation_type text,
  p_school_name text,
  p_answers jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_uid    uuid := auth.uid();
  v_count  integer;
  v_type   text;
  v_starts timestamptz;
  v_ends   timestamptz;
  s        exam_sessions%rowtype;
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

  -- Aynı hesabın bu sınava eş zamanlı teslimleri sırayla işlenir
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || '|' || p_exam_id, 0));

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

  -- Bir hesap bir sınava yalnızca bir kez resmi katılır; sonrakiler gölge
  v_type := case when p_participation_type = 'GUEST' then 'GUEST' else 'OFFICIAL' end;
  if v_type = 'OFFICIAL' and exists (
    select 1 from exam_participations
    where exam_id = p_exam_id and user_id = v_uid and participation_type = 'OFFICIAL'
  ) then
    v_type := 'GUEST';
  end if;

  -- Sınav saatleri dışında gelen teslim resmi sayılmaz
  select starts_at, ends_at into v_starts, v_ends
  from exams where id = p_exam_id;
  if v_type = 'OFFICIAL' and (
       (v_starts is not null and now() < v_starts)
    or (v_ends is not null and now() > v_ends + interval '10 minutes')
  ) then
    v_type := 'GUEST';
  end if;

  -- Sunucuda başlatılmış oturum: gölge başlayan gölge kalır, bitiş
  -- saatinden 10 dk sonra gelen teslim resmi sayılmaz.
  select * into s from exam_sessions where exam_id = p_exam_id and user_id = v_uid;
  if s.started_at is not null and (
       s.participation_type = 'GUEST'
    or now() > s.deadline_at + interval '10 minutes'
  ) then
    v_type := 'GUEST';
  end if;

  -- Öğrenci, sınavı sunucuda başlatmadan resmi teslim edemez
  if v_type = 'OFFICIAL' and s.started_at is null and not public.is_staff() then
    v_type := 'GUEST';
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
  values (p_exam_id, p_student_id, v_uid, v_type, nullif(trim(p_school_name), ''))
  on conflict (exam_id, student_id) do nothing;

  update exam_sessions
     set submitted_at = coalesce(submitted_at, now())
   where exam_id = p_exam_id and user_id = v_uid;

  return jsonb_build_object('status', 'saved', 'answers', v_count, 'participation_type', v_type);
end;
$function$;

-- 3) Eski bekleme odası tablosu --------------------------------------------
drop table if exists public.exam_waiting_room;

notify pgrst, 'reload schema';

-- Geri almak için: get_exam_questions'ı 2026-12-14_cevap_gizleme_1_fonksiyonlar.sql
-- dosyasındaki haline (stable, kâğıtsız), submit_exam_attempt'i
-- 2026-12-18_sinav_oturumu_1.sql'deki haline döndürün. Silinen bekleme
-- odası kayıtları geri gelmez (yalnızca giriş saatleriydi).
