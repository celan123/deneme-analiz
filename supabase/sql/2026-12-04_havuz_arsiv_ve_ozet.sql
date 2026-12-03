-- =============================================================================
-- ARMA LİG — Soru havuzu: arşiv + 1000 satır sınırından bağımsız özet ve seçim (2026-12-04)
--
-- Neden: Supabase API'si tek istekte en çok 1000 satır döndürür; havuz 1007 soruya
-- ulaştı ve ekranlar sessizce eksik okumaya başladı. Bu betikten sonra:
--   * Sayılar satır indirilerek değil, veritabanında sayılarak gelir (havuz_ozeti).
--   * Sınav sihirbazı havuzu indirmez; kazanım özetini alır, soruları veritabanı seçer.
--   * İnceleme paneli soruları ünite ünite, 100'lük partilerle alır.
--   * Soru SİLMEK yerine ARŞİVLENİR: silme, sınav sorularını (exam_questions) ve
--     öğrenci cevaplarını (student_answers) CASCADE ile birlikte siler, geçmiş
--     sınav sonuçları değişir. Arşivlenen soru yeni sınavlara / incelemeye / sayılara
--     girmez ama geçmiş sınavlarda kalır.
--
-- Tüm fonksiyonlar tek satır (jsonb) döndürür: 1000 satır sınırı bunlara işlemez.
-- Fonksiyonlar "security invoker"dır: mevcut RLS kuralları aynen geçerlidir.
--
-- SIRA: Önce bu SQL'i Supabase SQL Editor'da çalıştırın, SONRA ön yüzü push edin.
-- (Eski ön yüz bu SQL ile çalışmaya devam eder; yeni ön yüz bu fonksiyonları ister.)
-- =============================================================================

begin;

-- 1) ARŞİV SÜTUNU ------------------------------------------------------------
alter table public.question_pool
  add column if not exists archived_at timestamptz;

comment on column public.question_pool.archived_at is
  'Dolu ise soru arşivdedir: yeni sınavlara, incelemeye ve havuz sayılarına girmez; geçmiş sınavlarda kalır.';

-- Sık kullanılan filtreler için dizinler
create index if not exists question_pool_aktif_ders_unite_idx
  on public.question_pool (subject, grade, unit)
  where archived_at is null;

create index if not exists question_pool_aktif_sinif_ders_hafta_idx
  on public.question_pool (grade, subject, curriculum_week)
  where archived_at is null;

create index if not exists question_reviews_reviewer_idx
  on public.question_reviews (reviewer_id);


-- 2) HAVUZ ÖZETİ: sınıf × ders × ünite başına aktif / arşiv sayıları ----------
-- Dönüş: [{ "grade": 5, "subject": "Matematik", "unit": "1. Tema: ...",
--           "aktif": 120, "arsiv": 3 }, ...]
create or replace function public.havuz_ozeti()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.subject, t.grade, t.unit), '[]'::jsonb)
  from (
    select
      grade,
      subject,
      unit,
      count(*) filter (where archived_at is null)     as aktif,
      count(*) filter (where archived_at is not null) as arsiv
    from public.question_pool
    group by grade, subject, unit
  ) t;
$$;


-- 3) SINAV SİHİRBAZI: kazanım özeti -----------------------------------------
-- p_grades boş/null ise tüm sınıflar. Sınıfı boş (null) sorular her seçimde dahildir
-- (ön yüzdeki eski "q.grade == null || seçili sınıflarda" kuralıyla aynı).
-- Dönüş: [{ "subject", "outcome_code", "outcome_title", "min_week", "soru_sayisi" }, ...]
create or replace function public.sihirbaz_kazanim_ozeti(p_grades int[] default null)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.subject, t.outcome_code), '[]'::jsonb)
  from (
    select
      coalesce(nullif(trim(subject), ''), 'Genel')                       as subject,
      outcome_code,
      max(outcome_title)                                                  as outcome_title,
      min(case when curriculum_week >= 1 then curriculum_week else 1 end) as min_week,
      count(*)                                                            as soru_sayisi
    from public.question_pool
    where archived_at is null
      and (
        p_grades is null
        or cardinality(p_grades) = 0
        or grade is null
        or grade = any (p_grades)
      )
    group by 1, outcome_code
  ) t;
$$;


-- 4) SINAV SİHİRBAZI: rastgele soru seçimi ----------------------------------
-- Bir ders için, hafta aralığına ve çıkarılan kazanımlara göre en çok p_count
-- adet rastgele soru kimliği döndürür (jsonb dizi: ["id1", "id2", ...]).
create or replace function public.sihirbaz_soru_sec(
  p_subject     text,
  p_count       int,
  p_grades      int[]   default null,
  p_start_week  int     default 1,
  p_end_week    int     default 36,
  p_all_topics  boolean default false,
  p_excluded    text[]  default '{}'
)
returns jsonb
language sql
volatile
security invoker
set search_path = public
as $$
  select coalesce(jsonb_agg(s.id), '[]'::jsonb)
  from (
    select id
    from public.question_pool
    where archived_at is null
      and coalesce(nullif(trim(subject), ''), 'Genel') = p_subject
      and (
        p_grades is null
        or cardinality(p_grades) = 0
        or grade is null
        or grade = any (p_grades)
      )
      and not (outcome_code = any (coalesce(p_excluded, '{}')))
      and (
        p_all_topics
        or (case when curriculum_week >= 1 then curriculum_week else 1 end)
             between p_start_week and p_end_week
      )
    order by random()
    limit greatest(coalesce(p_count, 0), 0)
  ) s;
$$;


-- 5) İNCELEME PANELİ: oturumdaki öğretmenin henüz oylamadığı sorular ----------
-- Dönüş: {
--   "incelenen_sayisi": 42,                 -- öğretmenin toplam incelemesi
--   "kalan_toplam": 310,                    -- bu derste oylamadığı aktif soru
--   "uniteler": [{ "unit": "...", "kalan": 120 }, ...],
--   "sorular": [ {question_pool satırı}, ... ]  -- en az oy almıştan başlayarak p_limit kadar
-- }
-- p_unit null ise tüm ünitelerden; '' ise ünitesi boş olanlardan.
create or replace function public.incelenecek_sorular(
  p_subject text,
  p_unit    text default null,
  p_limit   int  default 100
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with bekleyen as (
    select q.*
    from public.question_pool q
    where q.archived_at is null
      and q.subject = p_subject
      and not exists (
        select 1 from public.question_reviews r
        where r.question_id = q.id
          and r.reviewer_id = auth.uid()
      )
  )
  select jsonb_build_object(
    'incelenen_sayisi',
      (select count(*) from public.question_reviews r where r.reviewer_id = auth.uid()),
    'kalan_toplam',
      (select count(*) from bekleyen),
    'uniteler',
      (select coalesce(jsonb_agg(jsonb_build_object('unit', u.unit, 'kalan', u.kalan) order by u.unit), '[]'::jsonb)
         from (select coalesce(trim(unit), '') as unit, count(*) as kalan
                 from bekleyen group by 1) u),
    'sorular',
      (select coalesce(jsonb_agg(to_jsonb(b) order by b.oy, b.created_at), '[]'::jsonb)
         from (select bekleyen.*,
                      coalesce(approve_count, 0) + coalesce(reject_count, 0) as oy
                 from bekleyen
                where p_unit is null or coalesce(trim(unit), '') = p_unit
                order by oy, created_at
                limit greatest(coalesce(p_limit, 100), 1)) b)
  );
$$;


-- 6) YETKİLER ------------------------------------------------------------------
revoke all on function public.havuz_ozeti()                                         from public, anon;
revoke all on function public.sihirbaz_kazanim_ozeti(int[])                          from public, anon;
revoke all on function public.sihirbaz_soru_sec(text, int, int[], int, int, boolean, text[]) from public, anon;
revoke all on function public.incelenecek_sorular(text, text, int)                   from public, anon;

grant execute on function public.havuz_ozeti()                                         to authenticated;
grant execute on function public.sihirbaz_kazanim_ozeti(int[])                          to authenticated;
grant execute on function public.sihirbaz_soru_sec(text, int, int[], int, int, boolean, text[]) to authenticated;
grant execute on function public.incelenecek_sorular(text, text, int)                   to authenticated;

commit;

-- Kontrol (isteğe bağlı):
--   select jsonb_array_length(public.havuz_ozeti());
--   select sum((x->>'aktif')::int) from jsonb_array_elements(public.havuz_ozeti()) x;   -- 1007 olmalı
