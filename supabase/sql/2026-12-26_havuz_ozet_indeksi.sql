-- 2026-12-26: Havuz özetleri bütün soru havuzunu okumasın.
--
-- Sorun: havuz_ozeti() ve sihirbaz_kazanim_ozeti() birkaç kısa sütunu saymak
-- için question_pool'un tamamını (21 MB, görseller ve çözümlerle birlikte)
-- okuyordu. Sunucunun belleği (0,5 GB) dolu olduğunda işletim sistemi bu
-- sayfaları diske atıyor; her çağrı onları geri getirirken 2 sn, sınavdan
-- önceki dakikalarda 8 sn'yi aşıyor ve bellekten başka işlerin sayfalarını
-- çıkarıyordu. Ölçüm (26.12.2026, canlı): aynı sorgu, sayfalar diskteyken
-- 1.914 ms, bellekteyken 11 ms.
--
-- Bu dosya yalnızca iki indeks ekler. İşlevler, sonuçları ve yetkiler
-- değişmez; sayım artık indeksten yapılır.
--
-- ÇALIŞTIRMA: 1. ve 2. adım AYRI AYRI çalıştırılır (vacuum, başka komutla
-- birlikte gönderilince hata verir). Ön yüzde değişiklik gerekmez.

-- 1. ADIM ------------------------------------------------------------------
create index if not exists question_pool_ozet_idx
  on public.question_pool (grade, subject, unit, archived_at);

create index if not exists question_pool_kazanim_ozet_idx
  on public.question_pool (grade, subject, outcome_code, curriculum_week, outcome_title)
  where archived_at is null;

-- 2. ADIM (tek başına) -----------------------------------------------------
-- Postgres'in tabloya hiç bakmadan yalnızca indeksten sayabilmesi için gerekir.
--   vacuum (analyze) public.question_pool;

-- Kontrol: iki planda da "Index Only Scan" görünmeli, "Seq Scan" görünmemeli.
--   explain select grade, subject, unit, count(*) filter (where archived_at is null)
--     from public.question_pool group by grade, subject, unit;

-- Geri almak için:
--   drop index if exists public.question_pool_ozet_idx, public.question_pool_kazanim_ozet_idx;
