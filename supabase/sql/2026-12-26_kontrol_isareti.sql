-- 2026-12-26: Soruya "kontrol edildi" işareti.
--
-- Neden: Havuzda yalnızca öğretmen oyları (Olur / Olmaz) tutuluyordu. Bağımsız
-- bir okuyucunun çözüp denetlediği soru öbürlerinden ayırt edilemiyor, sonraki
-- okumada aynı sorular yeniden okunabiliyordu.
--
-- kontrol_sonucu:
--   'temiz'       okundu, sorun görülmedi ("kusursuz" demek değildir)
--   'duzeltildi'  kusur bulundu, düzeltildi, yeni hâli yeniden okundu
--   'itiraz'      okuyucu kusur gördü; henüz düzeltilmedi ya da karara bağlanmadı
-- kontrol_notu:   itirazın nedeni ya da kontrolün sınırı (ör. çözüm metni okunmadı)
--
-- İşaret, sorunun okunduğu günkü hâline aittir: metni, şıkları, cevabı, görseli,
-- çözümü ya da şık açıklamaları değişince veritabanı işareti kendisi kaldırır.
--
-- Öğrenciye giden işlevler (sinav_kagidi, get_exam_questions) alanları tek tek
-- seçer; bu sütunlar öğrenciye gitmez. Yazma yetkisi mevcut kuralla yalnızca
-- yöneticidedir (pool_update_admin).
--
-- SIRA: Önce bu dosya, sonra ön yüz. Eski ön yüz bu dosyayla çalışmaya devam eder.

begin;
set local lock_timeout = '3s';

-- 1) SÜTUNLAR ----------------------------------------------------------------
alter table public.question_pool
  add column if not exists kontrol_tarihi timestamptz,
  add column if not exists kontrol_sonucu text,
  add column if not exists kontrol_notu   text;

alter table public.question_pool
  drop constraint if exists question_pool_kontrol_check;
alter table public.question_pool
  add constraint question_pool_kontrol_check check (
    (kontrol_tarihi is null) = (kontrol_sonucu is null)
    and (kontrol_sonucu is null
         or kontrol_sonucu in ('temiz', 'duzeltildi', 'itiraz'))
    and (kontrol_notu is null or kontrol_tarihi is not null)
  );

comment on column public.question_pool.kontrol_tarihi is
  'Bağımsız okumanın tarihi. Boşsa soru kontrol edilmemiştir. Soru içeriği değişince tetikleyici boşaltır.';
comment on column public.question_pool.kontrol_sonucu is
  'temiz: sorun görülmedi; duzeltildi: kusur düzeltildi ve yeniden okundu; itiraz: kusur görüldü, henüz düzeltilmedi.';
comment on column public.question_pool.kontrol_notu is
  'İtirazın nedeni ya da kontrolün sınırı (ör. çözüm açıklaması okunmadı).';

-- 2) İÇERİK DEĞİŞİNCE İŞARET DÜŞER --------------------------------------------
create or replace function public.kontrol_isareti_dusur()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- Aynı güncelleme yeni bir işaret de getiriyorsa (düzelt + yeniden kontrol) ona dokunma
  if new.kontrol_tarihi is not distinct from old.kontrol_tarihi
     and (new.question_text, new.options, new.correct_option,
          new.svg_code, new.solution, new.distractor_analysis)
         is distinct from
         (old.question_text, old.options, old.correct_option,
          old.svg_code, old.solution, old.distractor_analysis)
  then
    new.kontrol_tarihi := null;
    new.kontrol_sonucu := null;
    new.kontrol_notu   := null;
  end if;
  return new;
end;
$$;

drop trigger if exists kontrol_isareti_dusur on public.question_pool;
create trigger kontrol_isareti_dusur
  before update of question_text, options, correct_option,
                   svg_code, solution, distractor_analysis
  on public.question_pool
  for each row
  when (old.kontrol_tarihi is not null)
  execute function public.kontrol_isareti_dusur();

-- 3) SAYILAR: sınıf × ders × ünite başına kontrol edilmiş aktif sorular --------
-- havuz_ozeti() bilerek değiştirilmedi: o işlev yalnızca indeksten sayıyor
-- (bkz. 2026-12-26_havuz_ozet_indeksi.sql). Bu sayım kendi küçük indeksini kullanır.
create index if not exists question_pool_kontrol_idx
  on public.question_pool (grade, subject, unit, kontrol_sonucu)
  where kontrol_tarihi is not null and archived_at is null;

-- Dönüş: [{ "grade": 5, "subject": "Matematik", "unit": "1. Tema: ...",
--           "temiz": 4, "duzeltildi": 2, "itiraz": 1 }, ...]
create or replace function public.havuz_kontrol_ozeti()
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
      count(*) filter (where kontrol_sonucu = 'temiz')      as temiz,
      count(*) filter (where kontrol_sonucu = 'duzeltildi') as duzeltildi,
      count(*) filter (where kontrol_sonucu = 'itiraz')     as itiraz
    from public.question_pool
    where kontrol_tarihi is not null
      and archived_at is null
    group by grade, subject, unit
  ) t;
$$;

revoke execute on function public.havuz_kontrol_ozeti() from public, anon;
grant  execute on function public.havuz_kontrol_ozeti() to authenticated;

commit;

-- Yeni bir okumadan sonra işaretlemek için (örnek):
--   update public.question_pool
--      set kontrol_tarihi = now(), kontrol_sonucu = 'temiz', kontrol_notu = null
--    where id in ('pool-...');
--
-- Geri almak için:
--   drop trigger if exists kontrol_isareti_dusur on public.question_pool;
--   drop function if exists public.kontrol_isareti_dusur(), public.havuz_kontrol_ozeti();
--   drop index if exists public.question_pool_kontrol_idx;
--   alter table public.question_pool
--     drop constraint if exists question_pool_kontrol_check,
--     drop column if exists kontrol_tarihi,
--     drop column if exists kontrol_sonucu,
--     drop column if exists kontrol_notu;
