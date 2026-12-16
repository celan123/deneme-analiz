-- İlk iki okul ve öğrencileri (2026-12-17)
-- Önce 2026-12-17_okullar.sql çalıştırılmış olmalı.
--
-- Kullanıcının kararı: Ömer Faruk Akkuş hocanın davet kodlarıyla gelen
-- öğrenciler Siirt / Kurtalan Selahaddin Eyyubi İmam Hatip Ortaokulu,
-- Mustafa Aksünger hocanın öğrencileri Siirt / Kurtalan Atatürk Ortaokulu.
-- Kurum kodları henüz bilinmiyor: okullar kodsuz açılır; öğretmen okul
-- ekranında kodu girince set_my_school aynı kaydı tamamlar.
-- Öğrencilerin elle yazdığı okul adları (profiles.school_name) okul adıyla
-- değiştirilir. demo-kasim- öğrencilerine dokunulmaz.

begin;

with okul as (
  insert into schools (ad, il, ilce)
  values ('Selahaddin Eyyubi İmam Hatip Ortaokulu', 'Siirt', 'Kurtalan')
  returning id, ad
), ogretmen as (
  select '8631625d-3ba1-4040-b873-1e5cc7c76dc2'::uuid as id
)
update profiles p set school_id = okul.id, school_name = okul.ad
from okul
where p.id = (select id from ogretmen)
   or (p.role = 'student'
       and p.id::text not like 'demo-kasim-%'
       and p.id in (select m.student_id from classroom_members m
                    join classrooms c on c.id = m.classroom_id
                    where c.teacher_id = (select id from ogretmen)));

with okul as (
  insert into schools (ad, il, ilce)
  values ('Atatürk Ortaokulu', 'Siirt', 'Kurtalan')
  returning id, ad
), ogretmen as (
  select 'cea3a573-c032-4e6d-8a2e-73e76411eaef'::uuid as id
)
update profiles p set school_id = okul.id, school_name = okul.ad
from okul
where p.id = (select id from ogretmen)
   or (p.role = 'student'
       and p.id::text not like 'demo-kasim-%'
       and p.id in (select m.student_id from classroom_members m
                    join classrooms c on c.id = m.classroom_id
                    where c.teacher_id = (select id from ogretmen)));

-- Denetim: iki okul ve bağlı kişi sayıları
select s.ad, s.il, s.ilce,
       count(p.*) filter (where p.role = 'teacher') ogretmen,
       count(p.*) filter (where p.role = 'student') ogrenci
from schools s left join profiles p on p.school_id = s.id
group by s.id order by s.ad;

commit;
