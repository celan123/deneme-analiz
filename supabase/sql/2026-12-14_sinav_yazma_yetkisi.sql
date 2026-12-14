-- =============================================================================
-- ARMA LİG — Sınav yazma yetkisi yalnızca öğretmen ve admin (2026-12-14)
--
-- 2026-11-28_rls_sertlestirme_3.sql'in sınav bölümü canlıda etkili değildi:
-- exams tablosu girişsiz kullanıcıya bile yazma/silme izni veriyordu ve sınav
-- silinince öğrenci cevapları da (cascade) siliniyordu.
-- Okuma izinleri değişmez. Tekrar çalıştırmak güvenlidir.
-- =============================================================================
begin;

drop policy if exists mvp_all_exams on public.exams;
drop policy if exists exams_select_all on public.exams;
drop policy if exists exams_write_staff on public.exams;
create policy exams_select_all on public.exams
  for select using (true);
create policy exams_write_staff on public.exams
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists v2_all_exam_questions on public.exam_questions;
drop policy if exists exam_questions_select_auth on public.exam_questions;
drop policy if exists exam_questions_write_staff on public.exam_questions;
create policy exam_questions_select_auth on public.exam_questions
  for select to authenticated using (true);
create policy exam_questions_write_staff on public.exam_questions
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists v2_all_exam_classrooms on public.exam_classrooms;
drop policy if exists exam_classrooms_select_auth on public.exam_classrooms;
drop policy if exists exam_classrooms_write_staff on public.exam_classrooms;
create policy exam_classrooms_select_auth on public.exam_classrooms
  for select to authenticated using (true);
create policy exam_classrooms_write_staff on public.exam_classrooms
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

commit;

-- GERİ ALMA
-- drop policy if exists exams_select_all on public.exams;
-- drop policy if exists exams_write_staff on public.exams;
-- create policy mvp_all_exams on public.exams for all using (true) with check (true);
-- drop policy if exists exam_questions_select_auth on public.exam_questions;
-- drop policy if exists exam_questions_write_staff on public.exam_questions;
-- create policy v2_all_exam_questions on public.exam_questions for all to authenticated using (true) with check (true);
-- drop policy if exists exam_classrooms_select_auth on public.exam_classrooms;
-- drop policy if exists exam_classrooms_write_staff on public.exam_classrooms;
-- create policy v2_all_exam_classrooms on public.exam_classrooms for all to authenticated using (true) with check (true);
