-- =============================================================================
-- ARMA LİG — Öğretmen yalnızca kendi sınavını değiştirir (2026-12-14)
--
-- Önceki kural (2026-12-14_sinav_yazma_yetkisi.sql) her öğretmene bütün
-- sınavları yazma/silme izni veriyordu. Artık:
--   öğretmen : kendi adına sınav açar; yalnızca kendi sınavını, sorularını ve
--              sınıf atamalarını değiştirir/siler
--   admin    : hepsini
-- Sahibi olmayan sınavı (owner_id boş) yalnızca admin değiştirir.
-- Okuma izinleri değişmez. Tekrar çalıştırmak güvenlidir.
-- =============================================================================
begin;

-- Oturumdaki kullanıcı bu sınavı değiştirebilir mi?
create or replace function public.can_manage_exam(p_exam_id text)
returns boolean
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select public.is_admin()
      or (public.is_staff() and exists (
            select 1 from exams
            where id = p_exam_id and owner_id = auth.uid()
          ));
$$;
revoke all on function public.can_manage_exam(text) from public, anon;
grant execute on function public.can_manage_exam(text) to authenticated;

-- Sınavlar
drop policy if exists exams_write_staff  on public.exams;
drop policy if exists exams_insert_owner on public.exams;
drop policy if exists exams_update_owner on public.exams;
drop policy if exists exams_delete_owner on public.exams;
create policy exams_insert_owner on public.exams
  for insert to authenticated
  with check (public.is_admin() or (public.is_staff() and owner_id = auth.uid()));
create policy exams_update_owner on public.exams
  for update to authenticated
  using      (public.is_admin() or (public.is_staff() and owner_id = auth.uid()))
  with check (public.is_admin() or (public.is_staff() and owner_id = auth.uid()));
create policy exams_delete_owner on public.exams
  for delete to authenticated
  using (public.is_admin() or (public.is_staff() and owner_id = auth.uid()));

-- Sınavın soruları
drop policy if exists exam_questions_write_staff on public.exam_questions;
drop policy if exists exam_questions_write_owner on public.exam_questions;
create policy exam_questions_write_owner on public.exam_questions
  for all to authenticated
  using (public.can_manage_exam(exam_id)) with check (public.can_manage_exam(exam_id));

-- Sınavın atandığı sınıflar
drop policy if exists exam_classrooms_write_staff on public.exam_classrooms;
drop policy if exists exam_classrooms_write_owner on public.exam_classrooms;
create policy exam_classrooms_write_owner on public.exam_classrooms
  for all to authenticated
  using (public.can_manage_exam(exam_id)) with check (public.can_manage_exam(exam_id));

commit;

-- GERİ ALMA
-- begin;
-- drop policy if exists exams_insert_owner on public.exams;
-- drop policy if exists exams_update_owner on public.exams;
-- drop policy if exists exams_delete_owner on public.exams;
-- create policy exams_write_staff on public.exams
--   for all to authenticated using (public.is_staff()) with check (public.is_staff());
-- drop policy if exists exam_questions_write_owner on public.exam_questions;
-- create policy exam_questions_write_staff on public.exam_questions
--   for all to authenticated using (public.is_staff()) with check (public.is_staff());
-- drop policy if exists exam_classrooms_write_owner on public.exam_classrooms;
-- create policy exam_classrooms_write_staff on public.exam_classrooms
--   for all to authenticated using (public.is_staff()) with check (public.is_staff());
-- drop function if exists public.can_manage_exam(text);
-- commit;
