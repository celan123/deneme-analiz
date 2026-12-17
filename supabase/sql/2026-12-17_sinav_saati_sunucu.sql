-- 2026-12-17: Sınav saati sunucuya bağlanır.
--
-- Olay: 17 Aralık'taki sınavlarda iki öğrenci sınava 20:00'den önce girdi
-- (biri 19:00'da). Cihaz saatleri doğruydu; telefonun geri tuşu öğrenciyi
-- saat kilidi olmayan bir sınav ekranına düşürdü. Uygulama düzeltildi; bu
-- dosya sunucu tarafını tamamlar:
--
--   1) sunucu_saati(): Uygulama sınavın açılış/bitiş anını cihaz saatine
--      değil buna göre hesaplar. (15 Aralık'taki düzeltme saati yanıtların
--      Date başlığından okuyordu; tarayıcı bu başlığı başka adresten gelen
--      yanıtta göstermediği için hiç çalışmadı.)
--
--   2) submit_exam_attempt: Sınav saatleri dışında gelen teslim RESMİ
--      sayılmaz, GUEST (gölge) olarak kaydedilir:
--        * başlangıçtan önce gelen her teslim,
--        * bitişten 10 dakikadan sonra gelen teslim.
--      10 dakika, bitişte otomatik teslim edip bağlantısı kopan öğrencinin
--      yeniden denemesi içindir. Cevap anahtarı bitişte açıldığı için bu
--      süre uzun tutulmaz. Reddedilmez: istemci hatada sürekli yeniden dener
--      ve öğrencinin cevapları kaybolmaz. Saati olmayan (her zaman açık)
--      sınavlar etkilenmez.
--
-- Mevcut kayıtlara dokunmaz. submit_exam_attempt'in imzası aynı olduğu için
-- yetkileri (authenticated) korunur.

-- 1) Sunucu saati (Unix ms)
create or replace function public.sunucu_saati()
returns double precision
language sql
volatile
set search_path = ''
as $$
  select extract(epoch from clock_timestamp()) * 1000;
$$;

revoke all on function public.sunucu_saati() from public;
grant execute on function public.sunucu_saati() to anon, authenticated;

-- 2) Teslim: sınav saatleri dışında resmi katılım yok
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
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid    uuid := auth.uid();
  v_count  integer;
  v_type   text;
  v_starts timestamptz;
  v_ends   timestamptz;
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

  return jsonb_build_object('status', 'saved', 'answers', v_count, 'participation_type', v_type);
end;
$function$;

-- Geri almak için: sunucu_saati'ni kaldırıp submit_exam_attempt'i
-- 2026-12-15_tek_resmi_katilim.sql dosyasındaki haline döndürün.
--   drop function if exists public.sunucu_saati();
