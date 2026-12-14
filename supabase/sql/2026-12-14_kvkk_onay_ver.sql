-- =============================================================================
-- ARMA LİG — Var olan hesapların ilk girişte KVKK onayı (2026-12-14)
--
-- 2026-12-14_kvkk_onaylari.sql'den SONRA, ön yüzden ÖNCE çalıştırılmalı.
-- Kullanıcı yalnızca kendi adına onay ekler; tabloya doğrudan yazamaz.
-- Belge listesi handle_new_user ile aynı tutulmalı. Tekrar çalıştırılabilir.
-- =============================================================================
begin;

create or replace function public.kvkk_onay_ver(p_belgeler jsonb, p_veli_ad text default null)
returns void
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid  uuid := auth.uid();
  v_veli text := left(nullif(trim(p_veli_ad), ''), 120);
begin
  if v_uid is null then
    raise exception 'Bu işlem için giriş yapmalısınız.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_belgeler) is distinct from 'array' or jsonb_array_length(p_belgeler) > 10 then
    raise exception 'Onay bilgisi geçersiz.' using errcode = '22023';
  end if;
  if v_veli is null and exists (
    select 1 from jsonb_array_elements(p_belgeler) b where b->>'belge' like 'veli\_%'
  ) then
    raise exception 'Veli ad soyad zorunludur.' using errcode = '22023';
  end if;

  insert into kvkk_onaylari (user_id, belge, surum, veli_ad)
  select v_uid, b->>'belge', left(b->>'surum', 20), v_veli
  from jsonb_array_elements(p_belgeler) b
  where b->>'surum' is not null
    and b->>'belge' in (
      'ogrenci_aydinlatma', 'veli_riza_veri', 'veli_riza_yurtdisi',
      'ogretmen_aydinlatma', 'ogretmen_riza_yurtdisi', 'ogretmen_gizlilik'
    )
  on conflict (user_id, belge, surum) do nothing;
end;
$$;

revoke all on function public.kvkk_onay_ver(jsonb, text) from public, anon;
grant execute on function public.kvkk_onay_ver(jsonb, text) to authenticated;

commit;

-- GERİ ALMA (önce ön yüz geri alınmalı, yoksa onay ekranı geçilemez)
-- drop function if exists public.kvkk_onay_ver(jsonb, text);
