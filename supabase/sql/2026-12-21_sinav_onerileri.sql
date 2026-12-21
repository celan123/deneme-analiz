-- 2026-12-21: Öğretmene hazır sınav önerisi.
--
-- Yönetici bir öğretmen için sınav hazırlar: teşekkür/özet mesajı, asıl
-- sorular ve yedekler. Öğretmen giriş yapınca öneriyi görür; soruları
-- yedeklerle değiştirebilir, tarih ve sınıfları seçer, onaylarsa sınav
-- KENDİ adına yayınlanır.
--
--   1) sinav_onerileri: Öneriyi yalnızca ilgili öğretmen ve yönetici okur;
--      yalnızca yönetici yazar. onizleme = true olan öneri yayınlanamaz
--      (yönetici ekranı görmek için kendine tanımlar).
--   2) sinav_onerisi_yayinla: Sınav, soru listesi ve sınıf ataması tek
--      işlemde oluşur; bir adım başarısızsa hiçbiri kalmaz. İki kez
--      onaylanırsa ikinci sınav açılmaz, ilk sınavın bilgisi döner.
--
-- Var olan tablo ve fonksiyonları değiştirmez. Tekrar çalıştırmak güvenlidir.

begin;

create table if not exists public.sinav_onerileri (
  id            uuid        primary key default gen_random_uuid(),
  ogretmen_id   uuid        not null references public.profiles (id) on delete cascade,
  baslik        text        not null check (char_length(baslik) between 3 and 120),
  ders          text        not null,
  sinif         integer     not null check (sinif between 5 and 8),
  sure_dakika   integer     not null check (sure_dakika between 10 and 240),
  konular       text        not null default '',
  mesaj         jsonb       not null default '{}'::jsonb,
  soru_idleri   text[]      not null check (cardinality(soru_idleri) > 0),
  yedek_idleri  text[]      not null default '{}',
  sinif_idleri  text[]      not null default '{}',
  onizleme      boolean     not null default false,
  durum         text        not null default 'BEKLIYOR'
                            check (durum in ('BEKLIYOR', 'YAYINLANDI', 'KAPANDI')),
  exam_id       text        references public.exams (id) on delete set null,
  created_at    timestamptz not null default now(),
  yayinlandi_at timestamptz
);

create index if not exists sinav_onerileri_ogretmen_idx
  on public.sinav_onerileri (ogretmen_id, durum);

alter table public.sinav_onerileri enable row level security;
revoke all on public.sinav_onerileri from public, anon;
grant select, insert, update, delete on public.sinav_onerileri to authenticated;

drop policy if exists sinav_onerileri_oku on public.sinav_onerileri;
create policy sinav_onerileri_oku on public.sinav_onerileri
  for select to authenticated
  using (
    (select public.is_staff())
    and (ogretmen_id = (select auth.uid()) or (select public.is_admin()))
  );

drop policy if exists sinav_onerileri_yonetici on public.sinav_onerileri;
create policy sinav_onerileri_yonetici on public.sinav_onerileri
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create or replace function public.sinav_onerisi_yayinla(
  p_id        uuid,
  p_sorular   text[],
  p_siniflar  text[],
  p_baslangic timestamptz,
  p_sure      integer,
  p_baslik    text,
  p_kod       text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_now     timestamptz := clock_timestamp();
  o         sinav_onerileri%rowtype;
  v_exam_id text;
  v_baslik  text := btrim(coalesce(p_baslik, ''));
begin
  if v_uid is null or not public.is_staff() then
    raise exception 'Bu işlem için öğretmen girişi gerekir.' using errcode = '42501';
  end if;

  -- Aynı anda iki onay gelirse ikincisi burada bekler
  select * into o from sinav_onerileri where id = p_id for update;
  if not found or o.ogretmen_id <> v_uid then
    raise exception 'Sınav önerisi bulunamadı.' using errcode = 'P0002';
  end if;
  if o.onizleme then
    raise exception 'Bu bir önizleme; sınav yayınlanmaz.' using errcode = '22023';
  end if;
  if o.durum = 'YAYINLANDI' and o.exam_id is not null then
    return (select jsonb_build_object('exam_id', e.id, 'exam_code', e.exam_code,
                                      'starts_at', e.starts_at, 'zaten', true)
            from exams e where e.id = o.exam_id);
  end if;
  if o.durum <> 'BEKLIYOR' then
    raise exception 'Bu öneri artık geçerli değil.' using errcode = '22023';
  end if;

  if p_sorular is null
     or cardinality(p_sorular) <> cardinality(o.soru_idleri)
     or (select count(distinct s) from unnest(p_sorular) s) <> cardinality(p_sorular)
     or not p_sorular <@ (o.soru_idleri || o.yedek_idleri) then
    raise exception 'Soru listesi öneriyle uyuşmuyor.' using errcode = '22023';
  end if;
  if (select count(*) from question_pool q
      where q.id = any (p_sorular) and q.archived_at is null) <> cardinality(p_sorular) then
    raise exception 'Sorulardan biri artık kullanılamıyor.' using errcode = '22023';
  end if;

  if p_siniflar is null or cardinality(p_siniflar) = 0 then
    raise exception 'En az bir sınıf seçmelisiniz.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_siniflar) c
             where c is null or c not in (select public.my_classroom_ids())) then
    raise exception 'Seçilen sınıflardan biri size ait değil.' using errcode = '42501';
  end if;

  if p_baslangic is null or p_baslangic <= v_now or p_baslangic > v_now + interval '60 days' then
    raise exception 'Başlangıç saati ileri bir zaman olmalı.' using errcode = '22023';
  end if;
  if p_sure is null or p_sure not between 10 and 240 then
    raise exception 'Süre 10 ile 240 dakika arasında olmalı.' using errcode = '22023';
  end if;
  if char_length(v_baslik) not between 3 and 150 then
    raise exception 'Sınav adı 3 ile 150 karakter arasında olmalı.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_kod, '')) not between 4 and 24 then
    raise exception 'Sınav kodu geçersiz.' using errcode = '22023';
  end if;

  v_exam_id := 'exam-' || floor(extract(epoch from v_now) * 1000)::bigint;

  -- Kod başka sınavda varsa 23505 döner; ön yüz yeni kodla yeniden dener
  insert into exams (id, title, exam_date, wrong_penalty_ratio, exam_scope, classroom_id,
                     allow_guests, status, show_solutions_after_finish, duration_minutes,
                     owner_id, grade, exam_code, starts_at, ends_at)
  values (v_exam_id, v_baslik,
          to_char(p_baslangic at time zone 'Europe/Istanbul', 'YYYY-MM-DD'),
          0.333, 'CLASSROOM', p_siniflar[1],
          false, 'PUBLISHED', true, p_sure,
          v_uid, o.sinif, p_kod, p_baslangic, p_baslangic + make_interval(mins => p_sure));

  insert into exam_questions (exam_id, question_id, question_number)
  select v_exam_id, s, sira::integer
  from unnest(p_sorular) with ordinality as t (s, sira);

  insert into exam_classrooms (exam_id, classroom_id)
  select distinct v_exam_id, c from unnest(p_siniflar) c;

  update sinav_onerileri
     set durum = 'YAYINLANDI', exam_id = v_exam_id, yayinlandi_at = v_now
   where id = p_id;

  return jsonb_build_object('exam_id', v_exam_id, 'exam_code', p_kod,
                            'starts_at', p_baslangic, 'zaten', false);
end;
$$;

revoke all on function public.sinav_onerisi_yayinla(uuid, text[], text[], timestamptz, integer, text, text)
  from public, anon;
grant execute on function public.sinav_onerisi_yayinla(uuid, text[], text[], timestamptz, integer, text, text)
  to authenticated;

commit;

-- Kontrol: ikisi de "true" olmalı
select to_regclass('public.sinav_onerileri') is not null as tablo_hazir,
       to_regprocedure('public.sinav_onerisi_yayinla(uuid,text[],text[],timestamptz,integer,text,text)') is not null as fonksiyon_hazir;

-- GERİ ALMA
-- drop function if exists public.sinav_onerisi_yayinla(uuid, text[], text[], timestamptz, integer, text, text);
-- drop table if exists public.sinav_onerileri;
