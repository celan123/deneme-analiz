-- Umut Çalışma Salonu (2026-12-17). Önce 2026-12-17_kurumlar.sql.
--
-- Kullanıcının kararı: Mustafa Aksünger hoca hem Atatürk Ortaokulu'nda hem
-- Umut Çalışma Salonu'nda öğretmen. "UMUT ÇALIŞMA SALONU" sınıfı (UM-KOTA)
-- Umut Çalışma Salonu'nun; öğrencileri de oranın öğrencisi.
-- Konum kullanıcı aksini söyleyene kadar Siirt / Kurtalan.

begin;

with kurum as (
  insert into schools (tur, ad, il, ilce)
  values ('KURS', 'Umut Çalışma Salonu', 'Siirt', 'Kurtalan')
  returning id
), bag as (
  insert into teacher_schools (teacher_id, school_id)
  select 'cea3a573-c032-4e6d-8a2e-73e76411eaef'::uuid, id from kurum
  on conflict do nothing
)
update classrooms set school_id = (select id from kurum)
where invite_code = 'UM-KOTA'
  and teacher_id = 'cea3a573-c032-4e6d-8a2e-73e76411eaef'::uuid;

-- Denetim: kurumlar, öğretmenleri, sınıfları ve sınıflardaki öğrenciler
select s.tur, s.ad, s.il, s.ilce,
       (select count(*) from teacher_schools ts where ts.school_id = s.id) ogretmen,
       (select string_agg(c.name, ', ' order by c.name) from classrooms c where c.school_id = s.id) siniflar,
       (select count(distinct m.student_id) from classroom_members m
          join classrooms c on c.id = m.classroom_id where c.school_id = s.id) ogrenci
from schools s order by s.ad;

commit;
