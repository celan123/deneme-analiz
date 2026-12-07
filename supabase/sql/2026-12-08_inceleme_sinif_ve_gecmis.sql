-- =============================================================================
-- ARMA LİG — İnceleme paneli: sınıf bazlı süzme + incelenen sorulara geri dönüş (2026-12-08)
--
-- 1) incelenecek_sorular artık sınıfı da bilir:
--      * 'uniteler' listesinde her ünitenin sınıfı (grade) gelir; panel temaları
--        sınıf sınıf gruplar. (Aynı tema adı birden çok sınıfta geçiyor:
--        "1. Tema: Sayılar ve Nicelikler" 5, 6 ve 7. sınıfta var; eskiden tek
--        satırda birleşiyordu.)
--      * Yeni p_grade parametresi: null = tüm sınıflar, 0 = sınıfı girilmemiş sorular.
-- 2) Yeni incelediklerim fonksiyonu: öğretmenin bu derste oyladığı son soruları
--    (kararı ve notuyla) döndürür; panel bunlara geri dönüp kararı değiştirtir.
--
-- Fonksiyonlar "security invoker"dır: mevcut RLS kuralları aynen geçerlidir
-- (öğretmen yalnızca kendi incelemelerini okur).
--
-- SIRA: Önce bu SQL'i Supabase SQL Editor'da çalıştırın, SONRA ön yüzü push edin.
-- (Eski ön yüz yeni fonksiyonla çalışmaya devam eder: p_grade varsayılanı null.)
-- =============================================================================

begin;

-- 1) İNCELENECEK SORULAR (sınıf parametreli) ---------------------------------
drop function if exists public.incelenecek_sorular(text, text, int);

create or replace function public.incelenecek_sorular(
  p_subject text,
  p_grade   int  default null,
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
      (select coalesce(jsonb_agg(jsonb_build_object('grade', u.grade, 'unit', u.unit, 'kalan', u.kalan)
                                 order by u.grade nulls last, u.unit), '[]'::jsonb)
         from (select grade, coalesce(trim(unit), '') as unit, count(*) as kalan
                 from bekleyen group by 1, 2) u),
    'sorular',
      (select coalesce(jsonb_agg(to_jsonb(b) order by b.oy, b.created_at), '[]'::jsonb)
         from (select bekleyen.*,
                      coalesce(approve_count, 0) + coalesce(reject_count, 0) as oy
                 from bekleyen
                where (p_grade is null
                       or (p_grade = 0 and grade is null)
                       or grade = p_grade)
                  and (p_unit is null or coalesce(trim(unit), '') = p_unit)
                order by oy, created_at
                limit greatest(coalesce(p_limit, 100), 1)) b)
  );
$$;


-- 2) İNCELEDİKLERİM (geri dönüp kararı değiştirmek için) ----------------------
-- Dönüş: [{ "soru": {...question_pool satırı...}, "karar": "APPROVE",
--           "not": "...", "sure": 42, "zaman": "..." }, ...]  (en yeni önce)
create or replace function public.incelediklerim(
  p_subject text,
  p_grade   int  default null,
  p_unit    text default null,
  p_limit   int  default 50
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(jsonb_agg(x.satir order by x.zaman desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
             'soru',  to_jsonb(q),
             'karar', r.decision,
             'not',   r.note,
             'sure',  r.duration_seconds,
             'zaman', coalesce(r.updated_at, r.created_at)
           ) as satir,
           coalesce(r.updated_at, r.created_at) as zaman
    from public.question_reviews r
    join public.question_pool q on q.id = r.question_id
    where r.reviewer_id = auth.uid()
      and q.archived_at is null
      and q.subject = p_subject
      and (p_grade is null
           or (p_grade = 0 and q.grade is null)
           or q.grade = p_grade)
      and (p_unit is null or coalesce(trim(q.unit), '') = p_unit)
    order by coalesce(r.updated_at, r.created_at) desc
    limit greatest(coalesce(p_limit, 50), 1)
  ) x;
$$;


-- 3) YETKİLER ------------------------------------------------------------------
revoke all on function public.incelenecek_sorular(text, int, text, int) from public, anon;
revoke all on function public.incelediklerim(text, int, text, int)      from public, anon;

grant execute on function public.incelenecek_sorular(text, int, text, int) to authenticated;
grant execute on function public.incelediklerim(text, int, text, int)      to authenticated;

commit;

-- Kontrol (isteğe bağlı):
--   select pg_get_function_identity_arguments(oid) from pg_proc
--    where proname in ('incelenecek_sorular', 'incelediklerim');
