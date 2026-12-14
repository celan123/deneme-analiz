-- =============================================================================
-- ARMA LİG — Kişisel veri okuma yetkisi, 2. ADIM: kilit (2026-12-14)
--
-- ÖNCE 1. adım çalıştırılmış ve yeni site yayında olmalı; yoksa öğrenciler
-- sınıflarını ve sınıflarına atanan sınavları göremez. Sınav sürerken
-- çalıştırma: eski sürümü açık kalan sekmelerin yenilenmesi gerekir.
--
-- Bu adımdan önce giriş yapan her öğrenci bütün kullanıcıların adını, okulunu,
-- sınıfını ve bütün davet kodlarını okuyabiliyordu. Sonrasında:
--   * Profil         → kendisi; öğretmen kendi sınıflarının öğrencileri; admin
--   * Sınıf          → sahibi olan öğretmen; admin (öğrenci: get_my_classrooms)
--   * Üyelik         → kendisi; öğretmen kendi sınıfları; admin
--                      (katılma yalnızca join_classroom_by_code ile)
--   * Bekleme odası  → kendisi; öğretmen kendi sınavı veya kendi öğrencileri; admin
--   * exam_attempts  → kullanılmıyor (hiç kayıt girmemiş); herkese kapalı
-- Alt sorgular da bu kurallara tabidir: sınıf kuralı yalnızca is_staff/is_admin
-- kullandığı için kurallar birbirini sonsuz döngüye sokmaz.
-- Tekrar çalıştırmak güvenlidir.
-- =============================================================================
begin;
set local lock_timeout = '5s';

drop policy if exists classrooms_select_auth on public.classrooms;
drop policy if exists classrooms_select_owner on public.classrooms;
create policy classrooms_select_owner on public.classrooms
  for select to authenticated
  using (
    (select public.is_admin())
    or (teacher_id = (select auth.uid()) and (select public.is_staff()))
  );

drop policy if exists members_select_auth on public.classroom_members;
drop policy if exists members_select_own_or_teacher on public.classroom_members;
create policy members_select_own_or_teacher on public.classroom_members
  for select to authenticated
  using (
    student_id = (select auth.uid())
    or (select public.is_admin())
    or classroom_id in (
      select c.id from public.classrooms c
      where c.teacher_id = (select auth.uid())
    )
  );
-- Kodu bilmeden, sınıf kimliğiyle doğrudan kayıt eklenemesin
drop policy if exists members_insert_self on public.classroom_members;

drop policy if exists profiles_select_authenticated on public.profiles;
drop policy if exists profiles_select_own_or_teacher on public.profiles;
create policy profiles_select_own_or_teacher on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select public.is_admin())
    or id in (
      select m.student_id
      from public.classroom_members m
      join public.classrooms c on c.id = m.classroom_id
      where c.teacher_id = (select auth.uid())
    )
  );

drop policy if exists waiting_select_auth on public.exam_waiting_room;
drop policy if exists waiting_select_own_or_teacher on public.exam_waiting_room;
create policy waiting_select_own_or_teacher on public.exam_waiting_room
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_admin())
    or ((select public.is_staff()) and (
      exam_id in (
        select e.id from public.exams e
        where e.owner_id = (select auth.uid())
      )
      or user_id in (
        select m.student_id
        from public.classroom_members m
        join public.classrooms c on c.id = m.classroom_id
        where c.teacher_id = (select auth.uid())
      )
    ))
  );

drop policy if exists v2_all_attempts on public.exam_attempts;
drop policy if exists attempts_select_auth on public.exam_attempts;
drop policy if exists attempts_write_admin on public.exam_attempts;

commit;

-- GERİ ALMA
-- begin;
-- drop policy if exists classrooms_select_owner on public.classrooms;
-- drop policy if exists classrooms_select_auth on public.classrooms;
-- create policy classrooms_select_auth on public.classrooms for select to authenticated using (true);
-- drop policy if exists members_select_own_or_teacher on public.classroom_members;
-- drop policy if exists members_select_auth on public.classroom_members;
-- create policy members_select_auth on public.classroom_members for select to authenticated using (true);
-- drop policy if exists members_insert_self on public.classroom_members;
-- create policy members_insert_self on public.classroom_members for insert to authenticated with check (student_id = auth.uid());
-- drop policy if exists profiles_select_own_or_teacher on public.profiles;
-- drop policy if exists profiles_select_authenticated on public.profiles;
-- create policy profiles_select_authenticated on public.profiles for select to authenticated using (true);
-- drop policy if exists waiting_select_own_or_teacher on public.exam_waiting_room;
-- drop policy if exists waiting_select_auth on public.exam_waiting_room;
-- create policy waiting_select_auth on public.exam_waiting_room for select to authenticated using (true);
-- drop policy if exists v2_all_attempts on public.exam_attempts;
-- create policy v2_all_attempts on public.exam_attempts for all to authenticated using (true) with check (true);
-- commit;
