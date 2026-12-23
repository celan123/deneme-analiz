-- Sınav sonuçlarındaki öğrencilerin kurumu (2026-12-24)
--
-- get_exam_results öğrencinin şubesini ve okulunu yazı olarak verir. İki okul
-- aynı sınava girince ikisinin 5-A'sı analizde tek şube sayılıyordu. Okulun
-- yazısı ayırmaya yetmez: aynı adı taşıyan çok okul var (301 "Atatürk
-- Ortaokulu"), 17 Aralık 2026'ya kadar da öğrenci okulunu elle yazıyordu.
--
-- sinav_ogrenci_kurumlari: sonuçlardaki öğrencileri kurumlarına ayırır. Kurum,
-- öğrencinin üye olduğu sınıflardan gelir; birden çoksa sırayla:
--   1) okulu sınav kaydındaki okul adını taşıyan sınıf,
--   2) adı sınav kaydındaki şubeyle aynı olan sınıf,
--   3) sınavın atandığı sınıf, 4) resmî okulun sınıfı, 5) en son katıldığı.
-- Sınav kaydındaki okul sınavın atandığı okullardan biriyse öğrenci başka
-- okula yazılmaz: sınavdan sonra okul değiştirmiştir. Kurumu bulunamayan
-- öğrenci listede yer almaz; ekran onu sınav kaydındaki adıyla yerleştirir.
--
-- Yetki get_exam_results ile aynıdır: sınavın sahibi ve yönetici bütün
-- öğrencileri, sınavın atandığı sınıfın öğretmeni yalnızca kendi
-- öğrencilerini görür. Öğrenciye boş liste döner.
--
-- Veri değiştirmez, var olan hiçbir işleve dokunmaz.
-- Çalıştırma: Supabase SQL Editor'de bir kez. Geri alma en altta.

begin;

create or replace function public.sinav_ogrenci_kurumlari(p_exam_id text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_yonetir boolean := public.can_manage_exam(p_exam_id);
  v_sinif   text;
  v_sonuc   jsonb;
begin
  select classroom_id into v_sinif from exams where id = p_exam_id;

  if not v_yonetir
     and not (public.is_staff() and public.exam_in_my_classroom(p_exam_id, v_sinif)) then
    return '[]'::jsonb;
  end if;

  with atanan as (
    select c.id, o.ad as okul
    from classrooms c
    left join schools o on o.id = c.school_id
    where c.id = v_sinif
       or c.id in (select ec.classroom_id from exam_classrooms ec where ec.exam_id = p_exam_id)
  ),
  katilan as (
    select distinct on (ep.student_id)
      ep.student_id, ep.user_id, ep.school_name as okul, s.classroom as sube
    from exam_participations ep
    join students s on s.id = ep.student_id
    where ep.exam_id = p_exam_id
      and (v_yonetir or ep.user_id in (
        select m.student_id from classroom_members m
        where m.classroom_id in (select public.my_classroom_ids())
      ))
    order by ep.student_id, ep.created_at desc
  ),
  eslesen as (
    select distinct on (k.student_id) k.student_id, o.id as kurum_id
    from katilan k
    join classroom_members m on m.student_id = k.user_id
    join classrooms c on c.id = m.classroom_id
    join schools o on o.id = c.school_id
    where o.ad = k.okul
       or (
         (c.name = k.sube or c.id in (select a.id from atanan a))
         and not exists (select 1 from atanan a where a.okul = k.okul)
       )
    order by k.student_id,
      (o.ad is not distinct from k.okul) desc,
      (c.name = k.sube) desc,
      (c.id in (select a.id from atanan a)) desc,
      (o.tur = 'OKUL') desc,
      m.joined_at desc, c.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'kurum', jsonb_build_object(
             'id', o.id, 'tur', o.tur, 'ad', o.ad, 'il', o.il, 'ilce', o.ilce
           ),
           'ogrenciler', x.ogrenciler
         )), '[]'::jsonb)
  into v_sonuc
  from (
    select kurum_id, jsonb_agg(student_id) as ogrenciler
    from eslesen group by kurum_id
  ) x
  join schools o on o.id = x.kurum_id;

  return v_sonuc;
end;
$function$;

revoke all on function public.sinav_ogrenci_kurumlari(text) from public, anon;
grant execute on function public.sinav_ogrenci_kurumlari(text) to authenticated;

commit;

-- Geri alma:
-- drop function if exists public.sinav_ogrenci_kurumlari(text);
