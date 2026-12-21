-- 2026-12-21: Öğretmen davet koduna kurum bağlanır.
--
-- Öğretmen kod üretirken "kendi kurumumdaki öğretmenle paylaşacağım" derse
-- kod o kurumu taşır. Kodu kullanan yeni öğretmen kurumunu il, ilçe, okul
-- diye aramaz; ilk girişte yalnızca "Evet, burada çalışıyorum" der.
--
--   1) teacher_invites.school_id: Kodun kurumu (boşsa kurum bağlı değil).
--   2) create_teacher_invite: Kurum isteğe bağlı ikinci parametre. Öğretmen
--      yalnızca kendi kurumunu bağlayabilir. Eski tek parametreli sürüm
--      kaldırılır; eski ön yüzün çağrısı aynen çalışmaya devam eder.
--   3) davet_kurumum: Kullandığım kodun kurumu ve davet edenin adı (kurumu
--      henüz eklememişsem).
--   4) davet_kurumumu_onayla: O kurumu öğretmenin kurumlarına ekler. Onay
--      verilmeden kimse kuruma bağlanmaz.
--
-- Var olan kodlar ve öğretmenler etkilenmez. Tekrar çalıştırmak güvenlidir.

begin;

alter table public.teacher_invites
  add column if not exists school_id uuid references public.schools (id) on delete set null;

-- İki sürüm birlikte dururken çağrı belirsizleşir; eskisi kaldırılır
drop function if exists public.create_teacher_invite(integer);

create or replace function public.create_teacher_invite(
  p_hours     integer default 24,
  p_school_id uuid    default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid     uuid := auth.uid();
  v_chars   text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code    text;
  v_hours   int := greatest(1, least(coalesce(p_hours, 24), 72));
  v_expires timestamptz := now() + make_interval(hours => v_hours);
  v_id      uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Oturum bulunamadı.');
  end if;
  if not public.is_staff() then
    return jsonb_build_object('ok', false, 'error', 'Sadece onaylı öğretmenler davet kodu üretebilir.');
  end if;
  if p_school_id is not null and not exists (
    select 1 from teacher_schools where teacher_id = v_uid and school_id = p_school_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'Bu kurum sizin kurumlarınız arasında değil.');
  end if;

  loop
    v_code := 'ARMA-';
    for i in 1..5 loop
      v_code := v_code || substr(v_chars, floor(random() * length(v_chars) + 1)::int, 1);
    end loop;
    begin
      insert into teacher_invites (code, created_by, expires_at, school_id)
      values (v_code, v_uid, v_expires, p_school_id)
      returning id into v_id;
      exit;
    exception when unique_violation then
      -- çakışırsa yeni kod
    end;
  end loop;

  return jsonb_build_object('ok', true, 'id', v_id, 'code', v_code, 'expires_at', v_expires);
end;
$$;

revoke all on function public.create_teacher_invite(integer, uuid) from public, anon;
grant execute on function public.create_teacher_invite(integer, uuid) to authenticated;

create or replace function public.davet_kurumum()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
           'id', s.id, 'tur', s.tur, 'kurum_kodu', s.kurum_kodu,
           'ad', s.ad, 'il', s.il, 'ilce', s.ilce,
           'davet_eden', p.full_name)
  from teacher_invites i
  join schools s on s.id = i.school_id
  left join profiles p on p.id = i.created_by
  where i.used_by = auth.uid()
    and public.is_staff()
    and not exists (
      select 1 from teacher_schools ts
      where ts.teacher_id = i.used_by and ts.school_id = i.school_id
    )
  order by i.used_at desc
  limit 1;
$$;

revoke all on function public.davet_kurumum() from public, anon;
grant execute on function public.davet_kurumum() to authenticated;

create or replace function public.davet_kurumumu_onayla()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_kurum jsonb := public.davet_kurumum();
begin
  if v_kurum is null then
    raise exception 'Davet kodunuza bağlı bir kurum bulunamadı.' using errcode = 'P0002';
  end if;
  insert into teacher_schools (teacher_id, school_id)
  values (auth.uid(), (v_kurum->>'id')::uuid)
  on conflict do nothing;
  return v_kurum - 'davet_eden';
end;
$$;

revoke all on function public.davet_kurumumu_onayla() from public, anon;
grant execute on function public.davet_kurumumu_onayla() to authenticated;

commit;

notify pgrst, 'reload schema';

-- Kontrol: üçü de "true" olmalı
select exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'teacher_invites'
                 and column_name = 'school_id') as sutun_hazir,
       to_regprocedure('public.create_teacher_invite(integer,uuid)') is not null
         and to_regprocedure('public.create_teacher_invite(integer)') is null as kod_uretme_hazir,
       to_regprocedure('public.davet_kurumumu_onayla()') is not null as onay_hazir;

-- GERİ ALMA
-- drop function if exists public.davet_kurumumu_onayla();
-- drop function if exists public.davet_kurumum();
-- create_teacher_invite kurum parametresi olmadan da çalışır; geri almak gerekmez.
