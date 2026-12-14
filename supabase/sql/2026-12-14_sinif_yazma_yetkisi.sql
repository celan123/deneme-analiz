-- =============================================================================
-- ARMA LİG — Sınıf, üyelik ve bekleme odası yazma yetkisi (2026-12-14)
--
-- 2026-11-28_rls_sertlestirme_3.sql'in bu bölümü canlıda etkili değildi: giriş
-- yapan herkes başkasının sınıfını silebiliyor, üyelerini değiştirebiliyordu.
--   * Sınıf          → sahibi olan öğretmen veya admin
--   * Üyelik         → öğrenci kendini ekler/çıkarır; sınıfın öğretmeni ve admin çıkarır
--   * Bekleme odası  → herkes yalnızca kendi kaydı; öğretmen/admin silebilir
-- Okuma izinleri değişmez. Tekrar çalıştırmak güvenlidir.
-- =============================================================================
begin;

drop policy if exists v2_all_classrooms on public.classrooms;
drop policy if exists classrooms_select_auth on public.classrooms;
drop policy if exists classrooms_insert_teacher on public.classrooms;
drop policy if exists classrooms_update_owner on public.classrooms;
drop policy if exists classrooms_delete_owner on public.classrooms;
create policy classrooms_select_auth on public.classrooms
  for select to authenticated using (true);
create policy classrooms_insert_teacher on public.classrooms
  for insert to authenticated
  with check (public.is_staff() and teacher_id = auth.uid());
create policy classrooms_update_owner on public.classrooms
  for update to authenticated
  using ((public.is_staff() and teacher_id = auth.uid()) or public.is_admin())
  with check ((public.is_staff() and teacher_id = auth.uid()) or public.is_admin());
create policy classrooms_delete_owner on public.classrooms
  for delete to authenticated
  using ((public.is_staff() and teacher_id = auth.uid()) or public.is_admin());

drop policy if exists v2_all_members on public.classroom_members;
drop policy if exists members_select_auth on public.classroom_members;
drop policy if exists members_insert_self on public.classroom_members;
drop policy if exists members_delete_self_or_teacher on public.classroom_members;
create policy members_select_auth on public.classroom_members
  for select to authenticated using (true);
create policy members_insert_self on public.classroom_members
  for insert to authenticated with check (student_id = auth.uid());
create policy members_delete_self_or_teacher on public.classroom_members
  for delete to authenticated
  using (
    student_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1 from public.classrooms c
      where c.id = classroom_members.classroom_id and c.teacher_id = auth.uid()
    )
  );

drop policy if exists v2_all_exam_waiting_room on public.exam_waiting_room;
drop policy if exists waiting_select_auth on public.exam_waiting_room;
drop policy if exists waiting_insert_own on public.exam_waiting_room;
drop policy if exists waiting_update_own on public.exam_waiting_room;
drop policy if exists waiting_delete_own on public.exam_waiting_room;
create policy waiting_select_auth on public.exam_waiting_room
  for select to authenticated using (true);
create policy waiting_insert_own on public.exam_waiting_room
  for insert to authenticated with check (user_id = auth.uid());
create policy waiting_update_own on public.exam_waiting_room
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy waiting_delete_own on public.exam_waiting_room
  for delete to authenticated using (user_id = auth.uid() or public.is_staff());

commit;

-- GERİ ALMA
-- drop policy if exists classrooms_select_auth on public.classrooms;
-- drop policy if exists classrooms_insert_teacher on public.classrooms;
-- drop policy if exists classrooms_update_owner on public.classrooms;
-- drop policy if exists classrooms_delete_owner on public.classrooms;
-- create policy v2_all_classrooms on public.classrooms for all to authenticated using (true) with check (true);
-- drop policy if exists members_select_auth on public.classroom_members;
-- drop policy if exists members_insert_self on public.classroom_members;
-- drop policy if exists members_delete_self_or_teacher on public.classroom_members;
-- create policy v2_all_members on public.classroom_members for all to authenticated using (true) with check (true);
-- drop policy if exists waiting_select_auth on public.exam_waiting_room;
-- drop policy if exists waiting_insert_own on public.exam_waiting_room;
-- drop policy if exists waiting_update_own on public.exam_waiting_room;
-- drop policy if exists waiting_delete_own on public.exam_waiting_room;
-- create policy v2_all_exam_waiting_room on public.exam_waiting_room for all to authenticated using (true) with check (true);
