-- 2026-12-24: Ödevin son teslimi değişince, ödeve başlamış öğrenciler de uysun.
--
-- Ödevde çözme süresi yoktur: ödev, süresi bir yıl yazılan sınavdır
-- (src/utils/odev.ts, ODEV_SURESI_DK). Öğrenci başlarken sunucu bitişini
-- "başladığı an + süre" ile son teslimden erken olanına, yani son teslime
-- koyar ve oturumuna yazar. Öğretmen son teslimi sonradan değiştirirse,
-- başlamış öğrencilerin oturumu eski saatte kalırdı: uzatılan ödevi bitirip
-- teslim eden öğrenci "gölge" sayılırdı.
--
-- Bu dosya tek bir tetik ekler: ödevin son teslimi değişince, başlayıp henüz
-- teslim etmemiş öğrencilerin bitişi de aynı saate taşınır. Süresi bir günden
-- kısa olan sınavlarda hiç çalışmaz. Var olan kayıtlara dokunmaz.
--
-- Ön koşul: 2026-12-18_sinav_oturumu_1.sql.
-- Geri almak için:
--   drop trigger if exists odev_son_teslim_tasi on public.exams;
--   drop function if exists public.odev_son_teslim_tasi();

do $$
begin
  if to_regclass('public.exam_sessions') is null then
    raise exception 'Önce 2026-12-18_sinav_oturumu_1.sql çalıştırılmalı. Bu dosya hiçbir şeyi değiştirmedi.';
  end if;
end;
$$;

create or replace function public.odev_son_teslim_tasi()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
  update exam_sessions
     set deadline_at = new.ends_at
   where exam_id = new.id
     and participation_type = 'OFFICIAL'
     and started_at is not null
     and submitted_at is null;
  return null;
end;
$function$;

-- Yalnızca tetik çağırır
revoke all on function public.odev_son_teslim_tasi() from public, anon, authenticated;

drop trigger if exists odev_son_teslim_tasi on public.exams;
create trigger odev_son_teslim_tasi
  after update of ends_at on public.exams
  for each row
  when (
    new.duration_minutes >= 1440
    and new.ends_at is not null
    and new.ends_at is distinct from old.ends_at
  )
  execute function public.odev_son_teslim_tasi();
