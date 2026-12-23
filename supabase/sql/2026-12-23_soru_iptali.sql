-- 2026-12-23: Bitmiş sınavda hatalı çıkan sorunun iptali.
--
-- Neden: 22 Aralık'taki Sosyal 5 taramasında 8. soru kusurlu çıktı; iptal
-- edilemediği için sonuçlar bu soruyla birlikte duruyor.
--
-- Kural (kullanıcının kararı): iptal edilen soru değerlendirme dışıdır;
-- kimsede doğru, yanlış ya da boş sayılmaz. Hesabı ön yüz yapar
-- (src/utils/iptalSoru.ts); veritabanı yalnızca hangi sorunun neden iptal
-- edildiğini tutar. Öğrenci cevapları ve havuzdaki soru değişmez; iptal geri
-- alınınca sonuçlar eski hâline döner.
--
--   1) exam_questions: iptal_edildi_at (işaret) ve iptal_nedeni.
--   2) sinav_sorusu_iptal: İptal eder ya da iptali geri alır. Yalnızca
--      sınavın sahibi ve yönetici, yalnızca sınav bittikten sonra. Tabloyu
--      çağıranın yetkisiyle yazar; exam_questions_write_owner kuralı
--      (2026-12-14_sinav_sahipligi.sql) burada da geçerlidir.
--   3) get_exam_answer_key: Her sorunun iptal nedenini de döndürür. Önceki
--      tanımı 2026-12-16_ogretmen_sinifina_atanan_sinav.sql dosyasındadır;
--      o dosya yeniden çalıştırılırsa ardından bu dosya da çalıştırılmalı.
--
-- Eski ön yüz bu dosyadan sonra da aynen çalışır (yeni alanı görmez).
-- Sıra: süren sınav yokken bu dosya → ön yüz push.
-- Tekrar çalıştırmak güvenlidir. Geri alma en altta.

begin;

-- Tablo o an kullanılıyorsa sınavları bekletmek yerine vazgeç
set local lock_timeout = '5s';

-- 1) İptal işareti ----------------------------------------------------------
alter table public.exam_questions
  add column if not exists iptal_edildi_at timestamptz,
  add column if not exists iptal_nedeni    text;

comment on column public.exam_questions.iptal_edildi_at is
  'Dolu ise soru bu sınavda iptal edilmiştir: kimsede doğru, yanlış ya da boş sayılmaz.';
comment on column public.exam_questions.iptal_nedeni is
  'Öğretmenin yazdığı iptal nedeni; öğrenci karnesinde ve akıllı tahtada görünür.';

-- Neden yazılmadan iptal, iptal olmadan neden olmaz
alter table public.exam_questions
  drop constraint if exists exam_questions_iptal_check;
alter table public.exam_questions
  add constraint exam_questions_iptal_check check (
    (iptal_edildi_at is null and iptal_nedeni is null)
    or (
      iptal_edildi_at is not null
      and iptal_nedeni is not null
      and char_length(btrim(iptal_nedeni)) between 3 and 200
    )
  );

-- 2) İptal / geri alma ------------------------------------------------------
--   p_neden doluysa soruyu iptal eder (iptalliyse nedeni değiştirir),
--   null ise iptali geri alır. Kaydedilen nedeni döndürür.
create or replace function public.sinav_sorusu_iptal(
  p_exam_id     text,
  p_question_id text,
  p_neden       text
)
returns text
language plpgsql
volatile
security invoker
set search_path = public, pg_temp
as $$
declare
  v_neden text := btrim(regexp_replace(p_neden, '\s+', ' ', 'g'));
begin
  if auth.uid() is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;
  if not public.can_manage_exam(p_exam_id) then
    raise exception 'Soruyu yalnızca sınavı hazırlayan öğretmen ya da yönetici iptal edebilir.'
      using errcode = '42501';
  end if;
  if not public.exam_answers_open(p_exam_id) then
    raise exception 'Sınav bitmeden soru iptal edilemez.' using errcode = '22023';
  end if;

  if v_neden is not null then
    if char_length(v_neden) not between 3 and 200 then
      raise exception 'İptal nedeni 3 ile 200 karakter arasında olmalı.' using errcode = '22023';
    end if;
    if not exists (
      select 1 from exam_questions
      where exam_id = p_exam_id
        and question_id <> p_question_id
        and iptal_edildi_at is null
    ) then
      raise exception 'Sınavda en az bir geçerli soru kalmalı.' using errcode = '22023';
    end if;
  end if;

  update exam_questions
     set iptal_edildi_at = case when v_neden is not null
                                then coalesce(iptal_edildi_at, now()) end,
         iptal_nedeni    = v_neden
   where exam_id = p_exam_id and question_id = p_question_id;
  if not found then
    raise exception 'Soru bu sınavda bulunamadı.' using errcode = 'P0002';
  end if;

  return v_neden;
end;
$$;

revoke all on function public.sinav_sorusu_iptal(text, text, text) from public, anon;
grant execute on function public.sinav_sorusu_iptal(text, text, text) to authenticated;

-- 3) Cevap anahtarı iptal nedenini de taşır ---------------------------------
--   Tek fark 'iptal_nedeni' satırıdır. Çözümler öğrenciye kapalı olsa da
--   iptal görünür, çünkü öğrencinin netini değiştirir.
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
        'distractor_analysis', case when v_staff or v_solutions then q.distractor_analysis end,
        'iptal_nedeni',        eq.iptal_nedeni
      ))
      from exam_questions eq
      join question_pool q on q.id = eq.question_id
      where eq.exam_id = p_exam_id
    ), '[]'::jsonb)
  );
end;
$function$;

notify pgrst, 'reload schema';

commit;

-- Kontrol: üçü de "true" olmalı
select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'exam_questions'
      and column_name = 'iptal_nedeni'
  ) as sutun_hazir,
  to_regprocedure('public.sinav_sorusu_iptal(text,text,text)') is not null
    as fonksiyon_hazir,
  pg_get_functiondef('public.get_exam_answer_key(text)'::regprocedure)
    like '%iptal_nedeni%' as anahtar_hazir;

-- GERİ ALMA (önce ön yüzü eski sürüme döndürün; iptal kayıtları silinir)
-- 1. 2026-12-16_ogretmen_sinifina_atanan_sinav.sql dosyasındaki yalnızca
--    get_exam_answer_key tanımını çalıştırın (dosyadaki öteki fonksiyonların
--    daha yeni tanımları var).
-- 2. drop function if exists public.sinav_sorusu_iptal(text, text, text);
-- 3. alter table public.exam_questions
--      drop constraint if exists exam_questions_iptal_check,
--      drop column if exists iptal_nedeni,
--      drop column if exists iptal_edildi_at;
