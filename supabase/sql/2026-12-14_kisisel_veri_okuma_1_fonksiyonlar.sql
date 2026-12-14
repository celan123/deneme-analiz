-- =============================================================================
-- ARMA LİG — Kişisel veri okuma yetkisi, 1. ADIM: fonksiyonlar (2026-12-14)
--
-- Öğrenci ekranının ihtiyacı olan iki iş fonksiyona taşınır; böylece 2. adımda
-- sınıf listesi ve profiller öğrenciye kapatılabilir.
--   * get_my_classrooms      → girişli kullanıcının sınıfları + öğretmen adı
--   * join_classroom_by_code → davet koduyla sınıfa katılma
-- Var olan hiçbir izni değiştirmez; eski site de çalışmaya devam eder.
-- Sıra: 1. adım → yeni site yayında → 2. adım. Tekrar çalıştırmak güvenlidir.
-- =============================================================================
begin;

create or replace function public.get_my_classrooms()
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'classroom_id', c.id,
           'name',         c.name,
           'grade',        c.grade,
           'teacher_name', coalesce(t.full_name, 'Öğretmen'),
           'joined_at',    m.joined_at
         ) order by m.joined_at desc), '[]'::jsonb)
  from classroom_members m
  join classrooms c on c.id = m.classroom_id
  left join profiles t on t.id = c.teacher_id
  where m.student_id = auth.uid();
$$;

create or replace function public.join_classroom_by_code(p_code text)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid  uuid := auth.uid();
  v_room record;
  v_new  integer;
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;

  select id, name into v_room
  from classrooms
  where invite_code = upper(trim(p_code));
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  insert into classroom_members (classroom_id, student_id)
  values (v_room.id, v_uid)
  on conflict (classroom_id, student_id) do nothing;
  get diagnostics v_new = row_count;

  return jsonb_build_object(
    'status', case when v_new = 1 then 'joined' else 'already_member' end,
    'name',   v_room.name
  );
end;
$$;

revoke all on function public.get_my_classrooms() from public, anon;
revoke all on function public.join_classroom_by_code(text) from public, anon;
grant execute on function public.get_my_classrooms() to authenticated;
grant execute on function public.join_classroom_by_code(text) to authenticated;

commit;

-- GERİ ALMA (önce 2. adım geri alınmalı ve eski site yayında olmalı)
-- drop function if exists public.get_my_classrooms();
-- drop function if exists public.join_classroom_by_code(text);
