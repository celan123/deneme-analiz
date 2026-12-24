-- 2026-12-24: Öğretmene hazır ödev önerisi.
--
-- sinav_onerileri satırında son_teslim doluysa öneri ödevdir: öğretmen
-- onaylayınca hemen açılır, son teslime kadar açık kalır. Ödev, süresi bir
-- yıl yazılan sınavdır (src/utils/odev.ts, ODEV_SURESI_DK).
--
--   1) sinav_onerileri.son_teslim: önerilen son teslim; null ise sınav.
--   2) odev_onerisi_yayinla: sinav_onerisi_yayinla'nın ödev karşılığı.
--   3) sinav_onerisi_yayinla ödev önerisini geri çevirir (sayfası eski
--      kalmış tarayıcı, ödevi saatli sınav olarak yayınlayamasın).
--
-- Ön koşul: 2026-12-21_sinav_onerileri.sql. Tekrar çalıştırmak güvenlidir.

begin;

alter table public.sinav_onerileri
  add column if not exists son_teslim timestamptz;

create or replace function public.odev_onerisi_yayinla(
  p_id         uuid,
  p_sorular    text[],
  p_siniflar   text[],
  p_son_teslim timestamptz,
  p_baslik     text,
  p_kod        text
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
  -- İçinde bulunulan dakikanın başından açık sayılır
  v_acilis  timestamptz := date_trunc('minute', v_now);
  o         sinav_onerileri%rowtype;
  v_exam_id text;
  v_baslik  text := btrim(coalesce(p_baslik, ''));
begin
  if v_uid is null or not public.is_staff() then
    raise exception 'Bu işlem için öğretmen girişi gerekir.' using errcode = '42501';
  end if;

  -- Aynı anda iki onay gelirse ikincisi burada bekler
  select * into o from sinav_onerileri where id = p_id for update;
  if not found or o.ogretmen_id <> v_uid or o.son_teslim is null then
    raise exception 'Ödev önerisi bulunamadı.' using errcode = 'P0002';
  end if;
  if o.onizleme then
    raise exception 'Bu bir önizleme; ödev yayınlanmaz.' using errcode = '22023';
  end if;
  if o.durum = 'YAYINLANDI' and o.exam_id is not null then
    return (select jsonb_build_object('exam_id', e.id, 'exam_code', e.exam_code,
                                      'ends_at', e.ends_at, 'zaten', true)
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

  if p_son_teslim is null
     or p_son_teslim < v_now + interval '1 hour'
     or p_son_teslim > v_now + interval '60 days' then
    raise exception 'Son teslim en az 1 saat, en çok 60 gün sonra olmalı.' using errcode = '22023';
  end if;
  if char_length(v_baslik) not between 3 and 150 then
    raise exception 'Ödev adı 3 ile 150 karakter arasında olmalı.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_kod, '')) not between 4 and 24 then
    raise exception 'Ödev kodu geçersiz.' using errcode = '22023';
  end if;

  v_exam_id := 'exam-' || floor(extract(epoch from v_now) * 1000)::bigint;

  -- Kod başka sınavda varsa 23505 döner; ön yüz yeni kodla yeniden dener
  insert into exams (id, title, exam_date, wrong_penalty_ratio, exam_scope, classroom_id,
                     allow_guests, status, show_solutions_after_finish, duration_minutes,
                     owner_id, grade, exam_code, starts_at, ends_at)
  values (v_exam_id, v_baslik,
          to_char(p_son_teslim at time zone 'Europe/Istanbul', 'YYYY-MM-DD'),
          0.333, 'CLASSROOM', p_siniflar[1],
          false, 'PUBLISHED', true, 525600,
          v_uid, o.sinif, p_kod, v_acilis, p_son_teslim);

  insert into exam_questions (exam_id, question_id, question_number)
  select v_exam_id, s, sira::integer
  from unnest(p_sorular) with ordinality as t (s, sira);

  insert into exam_classrooms (exam_id, classroom_id)
  select distinct v_exam_id, c from unnest(p_siniflar) c;

  update sinav_onerileri
     set durum = 'YAYINLANDI', exam_id = v_exam_id, yayinlandi_at = v_now
   where id = p_id;

  return jsonb_build_object('exam_id', v_exam_id, 'exam_code', p_kod,
                            'ends_at', p_son_teslim, 'zaten', false);
end;
$$;

revoke all on function public.odev_onerisi_yayinla(uuid, text[], text[], timestamptz, text, text)
  from public, anon;
grant execute on function public.odev_onerisi_yayinla(uuid, text[], text[], timestamptz, text, text)
  to authenticated;

-- 3) Eski fonksiyona tek satırlık koruma
do $do$
declare
  v_eski text := pg_get_functiondef('public.sinav_onerisi_yayinla(uuid,text[],text[],timestamptz,integer,text,text)'::regprocedure);
  v_yeni text;
begin
  if position('o.son_teslim' in v_eski) > 0 then
    return;
  end if;
  v_yeni := replace(v_eski, '  if o.onizleme then',
    E'  if o.son_teslim is not null then\n    raise exception ''Bu öneri bir ödev. Sayfayı yenileyip yeniden açın.'' using errcode = ''22023'';\n  end if;\n  if o.onizleme then');
  if v_yeni = v_eski then
    raise exception 'sinav_onerisi_yayinla beklenen biçimde değil; hiçbir şey değişmedi.';
  end if;
  execute v_yeni;
end;
$do$;

commit;

-- GERİ ALMA
-- drop function if exists public.odev_onerisi_yayinla(uuid, text[], text[], timestamptz, text, text);
-- 2026-12-21_sinav_onerileri.sql dosyasındaki sinav_onerisi_yayinla yeniden çalıştırılır.
-- alter table public.sinav_onerileri drop column if exists son_teslim;
