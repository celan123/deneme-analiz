-- 2026-12-18: Sınav oturumu sunucuya taşınır (1. adım).
--
-- Sorun: Sınavın ne zaman açılıp kapanacağına, öğrencinin ne zaman
-- başladığına ve sürenin ne zaman bittiğine öğrencinin telefonu karar
-- veriyordu. Bekleme odası kaydı da "şu an burada" değil "bir kez girdi"
-- demekti ve hiç silinmiyordu. 16–17 Aralık'taki erken başlamalar, boş
-- teslimler ve yanlış yoklama bu yüzden oldu.
--
-- Bu dosya:
--   1) exam_sessions: Her öğrencinin her sınavdaki oturumu. Başlama anı,
--      bitiş saati ve katılım türü (resmi/gölge) sunucuda yazılır.
--      last_seen_at, sınav ekranı açıkken gelen sinyalle güncellenir.
--   2) exam_papers: Soru kâğıdı sınav başına bir kez hazırlanıp saklanır;
--      90–150 soruluk sınavda her öğrenci için yeniden derlenmez. Sınavın
--      soruları ya da sorunun metni/görseli değişince kendiliğinden silinir
--      ve ilk istekte yeniden hazırlanır.
--   3) sinav_oturumu_ac: Öğrenci sınavı açınca ve bekleme odasında beklerken
--      çağrılır. Soru vermez; durum, sunucu saati ve sınav saatini döndürür.
--   4) sinav_oturumu_baslat: Sorular yalnızca burada, sınav saati geldiyse
--      verilir. Başlama anı ve bitiş saati (en geç sınavın bitişi) sunucuda
--      yazılır. Sayfa yenilenirse aynı bitiş saati ve aynı kâğıt döner.
--   5) sinav_nabiz: Sınav sırasında 30 sn'de bir "buradayım" sinyali.
--   6) sinav_yoklamasi: Öğretmenin yoklaması; durumları sunucu kendi
--      saatiyle hesaplar, öğretmen/yönetici hesaplarını listeye almaz.
--   7) sinavi_simdi_baslat: "Şimdi Başlat" sunucu saatiyle, yalnızca sınavın
--      sahibi ya da yönetici tarafından.
--   8) submit_exam_attempt: Oturumu olan teslimde karar oturuma göre verilir:
--      gölge başlayan gölge kalır; bitiş saatinden 10 dk sonra gelen teslim
--      gölge sayılır. Teslim anı oturuma yazılır.
--
-- Geriye uyumludur: canlıdaki eski ön yüz (oturum açmayan) aynen çalışır;
-- oturumu olmayan teslimde eski kural (sınav saatleri) geçerlidir.
-- Sıra: bu dosya → ön yüz push → prova → 2026-12-18_sinav_oturumu_2.sql

-- 1) Öğrenci sınav oturumu ------------------------------------------------
create table if not exists public.exam_sessions (
  exam_id            text        not null references public.exams (id) on delete cascade,
  user_id            uuid        not null references auth.users (id) on delete cascade,
  participation_type text        check (participation_type in ('OFFICIAL', 'GUEST')),
  joined_at          timestamptz not null default now(),
  last_seen_at       timestamptz not null default now(),
  started_at         timestamptz,
  deadline_at        timestamptz,
  answered_count     integer,
  submitted_at       timestamptz,
  primary key (exam_id, user_id)
);

comment on table public.exam_sessions is
  'Öğrencinin sınav oturumu. Yalnızca sinav_* fonksiyonları okur ve yazar.';

alter table public.exam_sessions enable row level security;
revoke all on public.exam_sessions from public, anon, authenticated;

-- 2) Hazır soru kâğıdı -----------------------------------------------------
create table if not exists public.exam_papers (
  exam_id        text        primary key references public.exams (id) on delete cascade,
  paper          jsonb       not null,
  question_count integer     not null,
  built_at       timestamptz not null default now()
);

comment on table public.exam_papers is
  'Sınavın cevapsız soru kâğıdı (önbellek). Yalnızca sinav_kagidi yazar.';

alter table public.exam_papers enable row level security;
revoke all on public.exam_papers from public, anon, authenticated;

-- Bir soru değişince içinde geçtiği sınavları bulmak için
create index if not exists exam_questions_question_id_idx
  on public.exam_questions (question_id);

-- Kâğıdı döndürür; yoksa bir kez hazırlar. Doğru cevap ve çözüm içermez.
create or replace function public.sinav_kagidi(p_exam_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_paper jsonb;
begin
  select paper into v_paper from exam_papers where exam_id = p_exam_id;
  if found then
    return v_paper;
  end if;

  -- Sınav başında yüzlerce öğrenci aynı anda isterse kâğıdı biri hazırlar,
  -- diğerleri onun bitirmesini bekleyip hazır olanı okur.
  perform pg_advisory_xact_lock(hashtextextended('sinav_kagidi|' || p_exam_id, 0));

  select paper into v_paper from exam_papers where exam_id = p_exam_id;
  if found then
    return v_paper;
  end if;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id',              q.id,
             'question_number', eq.question_number,
             'subject',         q.subject,
             'outcome_code',    q.outcome_code,
             'outcome_title',   q.outcome_title,
             'question_type',   q.question_type,
             'question_text',   q.question_text,
             'options',         q.options,
             'grade',           q.grade,
             'unit',            q.unit,
             'difficulty',      q.difficulty,
             'svg_code',        q.svg_code
           ) order by eq.question_number
         ), '[]'::jsonb)
    into v_paper
  from exam_questions eq
  join question_pool q on q.id = eq.question_id
  where eq.exam_id = p_exam_id;

  insert into exam_papers (exam_id, paper, question_count)
  values (p_exam_id, v_paper, jsonb_array_length(v_paper))
  on conflict (exam_id) do update
    set paper = excluded.paper,
        question_count = excluded.question_count,
        built_at = now();

  return v_paper;
end;
$$;

revoke all on function public.sinav_kagidi(text) from public, anon, authenticated;

-- Sınavın soru listesi değişince kâğıt silinir
create or replace function public.sinav_kagidi_sifirla_sinav()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    delete from exam_papers where exam_id = old.exam_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    delete from exam_papers where exam_id = new.exam_id;
  end if;
  return null;
end;
$$;

revoke all on function public.sinav_kagidi_sifirla_sinav() from public, anon, authenticated;

drop trigger if exists sinav_kagidi_sifirla on public.exam_questions;
create trigger sinav_kagidi_sifirla
  after insert or update or delete on public.exam_questions
  for each row execute function public.sinav_kagidi_sifirla_sinav();

-- Kâğıtta görünen bir alanı değişen sorunun geçtiği sınavların kâğıdı silinir
create or replace function public.sinav_kagidi_sifirla_soru()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from exam_papers
  where exam_id in (select exam_id from exam_questions where question_id = new.id);
  return null;
end;
$$;

revoke all on function public.sinav_kagidi_sifirla_soru() from public, anon, authenticated;

drop trigger if exists sinav_kagidi_sifirla on public.question_pool;
create trigger sinav_kagidi_sifirla
  after update of subject, outcome_code, outcome_title, question_type,
                  question_text, options, grade, unit, difficulty, svg_code
  on public.question_pool
  for each row execute function public.sinav_kagidi_sifirla_soru();

-- Öğrencinin bu sınava şu an resmi girme hakkı var mı (saat hariç)
create or replace function public.sinav_resmi_hakki(p_exam_id text, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
           select 1
           from exams e
           where e.id = p_exam_id
             and upper(coalesce(e.status, 'PUBLISHED')) = 'PUBLISHED'
             and (
               e.exam_scope = 'NATIONAL'
               or exists (
                 select 1
                 from classroom_members m
                 where m.student_id = p_uid
                   and (
                     m.classroom_id = e.classroom_id
                     or m.classroom_id in (
                       select ec.classroom_id from exam_classrooms ec where ec.exam_id = e.id
                     )
                   )
               )
             )
         )
     and not exists (
           select 1
           from exam_participations p
           where p.exam_id = p_exam_id
             and p.user_id = p_uid
             and p.participation_type = 'OFFICIAL'
         );
$$;

revoke all on function public.sinav_resmi_hakki(text, uuid) from public, anon, authenticated;

-- 3) Sınavı açma / bekleme odası yoklaması --------------------------------
--   durum: BEKLIYOR (saat gelmedi), ACIK (başlatılabilir), BASLADI (devam
--   eden oturum), TESLIM_EDILDI, KAPALI (sebep ile).
create or replace function public.sinav_oturumu_ac(p_exam_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_now     timestamptz := clock_timestamp();
  e         exams%rowtype;
  s         exam_sessions%rowtype;
  v_status  text;
  v_resmi   boolean;
  v_durum   text;
  v_sebep   text;
  v_katilim text;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;
  if public.is_staff() then
    raise exception 'Sınav oturumu yalnızca öğrenci hesabıyla açılır.' using errcode = '42501';
  end if;

  select * into e from exams where id = p_exam_id;
  if not found then
    raise exception 'Sınav bulunamadı.' using errcode = 'P0002';
  end if;

  v_status := upper(coalesce(e.status, 'PUBLISHED'));
  v_resmi := public.sinav_resmi_hakki(p_exam_id, v_uid)
             and (e.ends_at is null or v_now < e.ends_at);

  select * into s from exam_sessions where exam_id = p_exam_id and user_id = v_uid;

  if exists (select 1 from exam_participations where exam_id = p_exam_id and user_id = v_uid) then
    v_durum := 'TESLIM_EDILDI';
  elsif s.started_at is not null then
    v_durum := 'BASLADI';
    v_katilim := s.participation_type;
  elsif v_status = 'DRAFT' then
    v_durum := 'KAPALI';
    v_sebep := 'Sınav henüz yayınlanmadı.';
  elsif v_resmi then
    v_katilim := 'OFFICIAL';
  elsif coalesce(e.allow_guests, true) then
    v_katilim := 'GUEST';
  else
    v_durum := 'KAPALI';
    v_sebep := case
      when e.ends_at is not null and v_now >= e.ends_at then 'Sınav süresi doldu.'
      else 'Bu sınav yalnızca ilgili sınıfın öğrencilerine açık.'
    end;
  end if;

  if v_durum is null then
    v_durum := case
      when e.starts_at is not null and v_now < e.starts_at then 'BEKLIYOR'
      else 'ACIK'
    end;
  end if;

  if v_durum in ('BEKLIYOR', 'ACIK', 'BASLADI') then
    insert into exam_sessions as x (exam_id, user_id, joined_at, last_seen_at)
    values (p_exam_id, v_uid, v_now, v_now)
    on conflict (exam_id, user_id) do update set last_seen_at = excluded.last_seen_at;

    -- Kâğıt, sınav başlamadan önce sunucuda hazır olsun
    if v_durum <> 'BASLADI'
       and not exists (select 1 from exam_papers where exam_id = p_exam_id) then
      perform public.sinav_kagidi(p_exam_id);
    end if;
  end if;

  return jsonb_build_object(
    'durum',            v_durum,
    'sebep',            v_sebep,
    'katilim',          v_katilim,
    'sunucu_ms',        floor(extract(epoch from clock_timestamp()) * 1000),
    'starts_at',        e.starts_at,
    'ends_at',          e.ends_at,
    'duration_minutes', e.duration_minutes,
    'soru_sayisi',      (select count(*) from exam_questions where exam_id = p_exam_id),
    'started_at',       s.started_at,
    'deadline_at',      s.deadline_at
  );
end;
$$;

revoke all on function public.sinav_oturumu_ac(text) from public, anon;
grant execute on function public.sinav_oturumu_ac(text) to authenticated;

-- 4) Sınavı başlatma: sorular yalnızca burada verilir ----------------------
create or replace function public.sinav_oturumu_baslat(p_exam_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid      uuid := auth.uid();
  v_now      timestamptz;
  e          exams%rowtype;
  s          exam_sessions%rowtype;
  v_status   text;
  v_katilim  text;
  v_sure     interval;
  v_deadline timestamptz;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;
  if public.is_staff() then
    raise exception 'Sınav oturumu yalnızca öğrenci hesabıyla açılır.' using errcode = '42501';
  end if;

  -- Aynı öğrencinin başlatma ve teslim istekleri sırayla işlenir
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || '|' || p_exam_id, 0));
  v_now := clock_timestamp();

  select * into e from exams where id = p_exam_id;
  if not found then
    raise exception 'Sınav bulunamadı.' using errcode = 'P0002';
  end if;

  if exists (select 1 from exam_participations where exam_id = p_exam_id and user_id = v_uid) then
    return jsonb_build_object(
      'durum', 'TESLIM_EDILDI',
      'sunucu_ms', floor(extract(epoch from clock_timestamp()) * 1000)
    );
  end if;

  select * into s from exam_sessions where exam_id = p_exam_id and user_id = v_uid;

  -- Sayfa yenilendi ya da telefon kapandı: aynı bitiş saati, aynı kâğıt
  if s.started_at is null then
    v_status := upper(coalesce(e.status, 'PUBLISHED'));

    if v_status = 'DRAFT' then
      return jsonb_build_object('durum', 'KAPALI', 'sebep', 'Sınav henüz yayınlanmadı.');
    end if;

    if e.starts_at is not null and v_now < e.starts_at then
      return jsonb_build_object(
        'durum',     'BEKLIYOR',
        'sunucu_ms', floor(extract(epoch from clock_timestamp()) * 1000),
        'starts_at', e.starts_at,
        'ends_at',   e.ends_at
      );
    end if;

    v_sure := make_interval(mins => greatest(1, coalesce(e.duration_minutes, 40)));

    if public.sinav_resmi_hakki(p_exam_id, v_uid)
       and (e.ends_at is null or v_now < e.ends_at) then
      v_katilim := 'OFFICIAL';
      v_deadline := least(v_now + v_sure, coalesce(e.ends_at, 'infinity'::timestamptz));
    elsif coalesce(e.allow_guests, true) then
      v_katilim := 'GUEST';
      v_deadline := v_now + v_sure;
    else
      return jsonb_build_object(
        'durum', 'KAPALI',
        'sebep', case
          when e.ends_at is not null and v_now >= e.ends_at then 'Sınav süresi doldu.'
          else 'Bu sınav yalnızca ilgili sınıfın öğrencilerine açık.'
        end
      );
    end if;

    insert into exam_sessions as x
      (exam_id, user_id, participation_type, joined_at, last_seen_at, started_at, deadline_at)
    values (p_exam_id, v_uid, v_katilim, v_now, v_now, v_now, v_deadline)
    on conflict (exam_id, user_id) do update
      set participation_type = excluded.participation_type,
          last_seen_at       = excluded.last_seen_at,
          started_at         = excluded.started_at,
          deadline_at        = excluded.deadline_at
    returning * into s;
  else
    update exam_sessions set last_seen_at = v_now
    where exam_id = p_exam_id and user_id = v_uid;
  end if;

  return jsonb_build_object(
    'durum',       'BASLADI',
    'katilim',     s.participation_type,
    'sunucu_ms',   floor(extract(epoch from clock_timestamp()) * 1000),
    'starts_at',   e.starts_at,
    'ends_at',     e.ends_at,
    'started_at',  s.started_at,
    'deadline_at', s.deadline_at,
    'sorular',     public.sinav_kagidi(p_exam_id)
  );
end;
$$;

revoke all on function public.sinav_oturumu_baslat(text) from public, anon;
grant execute on function public.sinav_oturumu_baslat(text) to authenticated;

-- 5) Sınav sırasında sinyal -----------------------------------------------
create or replace function public.sinav_nabiz(p_exam_id text, p_cevaplanan integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  s     exam_sessions%rowtype;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  update exam_sessions
     set last_seen_at   = clock_timestamp(),
         answered_count = coalesce(least(greatest(p_cevaplanan, 0), 1000), answered_count)
   where exam_id = p_exam_id and user_id = v_uid
  returning * into s;

  return jsonb_build_object(
    'kayitli',     s.exam_id is not null,
    'sunucu_ms',   floor(extract(epoch from clock_timestamp()) * 1000),
    'started_at',  s.started_at,
    'deadline_at', s.deadline_at
  );
end;
$$;

revoke all on function public.sinav_nabiz(text, integer) from public, anon;
grant execute on function public.sinav_nabiz(text, integer) to authenticated;

-- 6) Öğretmenin yoklaması --------------------------------------------------
--   durum: TESLIM_ETTI, COZUYOR (çevrim içi), BAGLANTI_YOK (başladı, 75 sn'dir
--   sinyal yok), SURE_DOLDU (süre bitti, teslim bekleniyor), TESLIM_ETMEDI
--   (süre bitti + 10 dk, teslim yok), BEKLIYOR (açık ekranda bekliyor),
--   AYRILDI (girdi, sonra ekranı kapattı), GIRMEDI, KATILMADI (sınav bitti).
create or replace function public.sinav_yoklamasi(p_exam_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_now     timestamptz := clock_timestamp();
  e         exams%rowtype;
  v_yonetir boolean;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  select * into e from exams where id = p_exam_id;
  if not found then
    raise exception 'Sınav bulunamadı.' using errcode = 'P0002';
  end if;

  v_yonetir := public.can_manage_exam(p_exam_id);
  if not v_yonetir
     and not (public.is_staff() and public.exam_in_my_classroom(p_exam_id, e.classroom_id)) then
    raise exception 'Bu sınavın yoklamasını görme yetkin yok.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'sunucu_ms', floor(extract(epoch from v_now) * 1000),
    'starts_at', e.starts_at,
    'ends_at',   e.ends_at,
    'ogrenciler', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.classroom_name, t.full_name)
      from (
        select distinct on (m.student_id)
          m.student_id                     as user_id,
          coalesce(p.full_name, 'Öğrenci') as full_name,
          c.id                             as classroom_id,
          c.name                           as classroom_name,
          s.joined_at,
          s.last_seen_at,
          s.started_at,
          s.deadline_at,
          s.answered_count,
          ep.created_at                    as submitted_at,
          ep.participation_type,
          case
            when ep.created_at is not null then 'TESLIM_ETTI'
            when s.started_at is not null and v_now > s.deadline_at + interval '10 minutes'
              then 'TESLIM_ETMEDI'
            when s.started_at is not null and v_now > s.deadline_at then 'SURE_DOLDU'
            when s.started_at is not null and s.last_seen_at > v_now - interval '75 seconds'
              then 'COZUYOR'
            when s.started_at is not null then 'BAGLANTI_YOK'
            when e.ends_at is not null and v_now >= e.ends_at then 'KATILMADI'
            when s.joined_at is not null and s.last_seen_at > v_now - interval '75 seconds'
              then 'BEKLIYOR'
            when s.joined_at is not null then 'AYRILDI'
            else 'GIRMEDI'
          end                              as durum
        from classrooms c
        join classroom_members m on m.classroom_id = c.id
        join profiles p on p.id = m.student_id
        left join exam_sessions s
          on s.exam_id = p_exam_id and s.user_id = m.student_id
        left join lateral (
          select x.created_at, x.participation_type
          from exam_participations x
          where x.exam_id = p_exam_id and x.user_id = m.student_id
          order by (x.participation_type = 'OFFICIAL') desc, x.created_at
          limit 1
        ) ep on true
        where (
                c.id = e.classroom_id
                or c.id in (select ec.classroom_id from exam_classrooms ec where ec.exam_id = p_exam_id)
              )
          and (v_yonetir or c.id in (select public.my_classroom_ids()))
          and coalesce(p.role, 'student') not in ('teacher', 'admin')
        order by m.student_id, c.name
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.sinav_yoklamasi(text) from public, anon;
grant execute on function public.sinav_yoklamasi(text) to authenticated;

-- 7) "Şimdi Başlat" --------------------------------------------------------
create or replace function public.sinavi_simdi_baslat(p_exam_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_now  timestamptz := clock_timestamp();
  e      exams%rowtype;
  v_ends timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;
  if not public.can_manage_exam(p_exam_id) then
    raise exception 'Sınavı yalnızca hazırlayan öğretmen ya da yönetici başlatabilir.'
      using errcode = '42501';
  end if;

  select * into e from exams where id = p_exam_id for update;
  if not found then
    raise exception 'Sınav bulunamadı.' using errcode = 'P0002';
  end if;
  if e.starts_at is not null and e.starts_at <= v_now then
    raise exception 'Sınav zaten başlamış.' using errcode = '22023';
  end if;

  v_ends := v_now + make_interval(mins => greatest(5, coalesce(e.duration_minutes, 40)));

  update exams
     set status = 'PUBLISHED', starts_at = v_now, ends_at = v_ends
   where id = p_exam_id;

  return jsonb_build_object('starts_at', v_now, 'ends_at', v_ends);
end;
$$;

revoke all on function public.sinavi_simdi_baslat(text) from public, anon;
grant execute on function public.sinavi_simdi_baslat(text) to authenticated;

-- 8) Teslim: oturumu olan teslimde karar oturuma göre ----------------------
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

  -- Sunucuda başlatılmış oturum varsa: gölge başlayan gölge kalır, bitiş
  -- saatinden 10 dk sonra gelen teslim resmi sayılmaz.
  select * into s from exam_sessions where exam_id = p_exam_id and user_id = v_uid;
  if s.started_at is not null and (
       s.participation_type = 'GUEST'
    or now() > s.deadline_at + interval '10 minutes'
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

  update exam_sessions
     set submitted_at = coalesce(submitted_at, now())
   where exam_id = p_exam_id and user_id = v_uid;

  return jsonb_build_object('status', 'saved', 'answers', v_count, 'participation_type', v_type);
end;
$function$;

notify pgrst, 'reload schema';

-- Geri almak için:
--   drop function if exists public.sinav_oturumu_ac(text), public.sinav_oturumu_baslat(text),
--     public.sinav_nabiz(text, integer), public.sinav_yoklamasi(text),
--     public.sinavi_simdi_baslat(text), public.sinav_resmi_hakki(text, uuid);
--   drop trigger if exists sinav_kagidi_sifirla on public.exam_questions;
--   drop trigger if exists sinav_kagidi_sifirla on public.question_pool;
--   drop function if exists public.sinav_kagidi(text), public.sinav_kagidi_sifirla_sinav(),
--     public.sinav_kagidi_sifirla_soru();
--   drop table if exists public.exam_papers, public.exam_sessions;
--   submit_exam_attempt'i 2026-12-17_sinav_saati_sunucu.sql'deki haline döndürün.
