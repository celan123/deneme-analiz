-- Öğrencinin varsayılan okulu ve şubesi (2026-12-23)
--
-- Öğrencinin kurumu ayrıca tutulmaz; katıldığı sınıflardan gelir, şubesi de
-- sınıfın adıdır. Birden çok sınıfı olan öğrencinin bütün kurumları durur,
-- varsayılanı şöyle seçilir: önce resmî okulun sınıfı (schools.tur = 'OKUL'),
-- eşitlikte en son katıldığı sınıf. Kurumu seçilmemiş sınıf, öğretmeninin
-- kurumuna sayılır (onda da önce resmî okul).
--
-- 1) get_my_classrooms: liste varsayılan sınıfla başlar, her sınıfa
--    "varsayilan" alanı eklenir. Sınav kaydına okul ve şube buradan yazılır.
-- 2) sinav_yoklamasi: sınav öğrencinin birden çok sınıfına atanmışsa yoklamada
--    varsayılan sınıfında görünür (eskiden adı alfabede önce gelen sınıfta).
--    2026-12-18_sinav_oturumu_1.sql'deki tanımdan yalnızca sıralaması ve onun
--    için eklenen "schools k" satırı farklıdır.
--
-- Veri değiştirmez. Çalıştırma: Supabase SQL Editor'de bir kez, sınav
-- saatleri dışında. Geri alma en altta.

begin;

create or replace function public.get_my_classrooms()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'classroom_id', x.id,
           'name',         x.name,
           'grade',        x.grade,
           'teacher_name', x.teacher_name,
           'joined_at',    x.joined_at,
           'school_name',  x.school_name,
           'varsayilan',   x.sira = 1
         ) order by x.sira), '[]'::jsonb)
  from (
    select c.id, c.name, c.grade, m.joined_at,
           coalesce(t.full_name, 'Öğretmen') as teacher_name,
           coalesce(s.ad, ok.ad)             as school_name,
           row_number() over (
             order by (coalesce(s.tur, ok.tur) = 'OKUL') desc nulls last,
                      m.joined_at desc, c.id
           )                                 as sira
    from classroom_members m
    join classrooms c on c.id = m.classroom_id
    left join profiles t on t.id = c.teacher_id
    left join schools s on s.id = c.school_id
    left join lateral (
      select o.ad, o.tur
      from teacher_schools ts
      join schools o on o.id = ts.school_id
      where c.school_id is null and ts.teacher_id = c.teacher_id
      order by (o.tur = 'OKUL') desc, ts.created_at, ts.school_id
      limit 1
    ) ok on true
    where m.student_id = auth.uid()
  ) x;
$function$;

revoke all on function public.get_my_classrooms() from public, anon;
grant execute on function public.get_my_classrooms() to authenticated;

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
        left join schools k on k.id = c.school_id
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
        order by m.student_id, (k.tur = 'OKUL') desc nulls last, m.joined_at desc, c.id
      ) t
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.sinav_yoklamasi(text) from public, anon;
grant execute on function public.sinav_yoklamasi(text) to authenticated;

commit;

-- Geri alma: get_my_classrooms 2026-12-17_kurumlar.sql'deki, sinav_yoklamasi
-- 2026-12-18_sinav_oturumu_1.sql'deki tanımla yeniden oluşturulur.
