-- 2026-12-24: Öğretmene girişte bir kez çıkan kısa anket.
--
-- Yönetici bir öğretmen için teşekkür mesajı ve birkaç soru tanımlar.
-- Öğretmen lobiye girince anket bir kez kendiliğinden açılır; doldurmadan
-- kapatırsa bir daha kendiliğinden açılmaz, lobide şerit olarak bekler.
--
--   1) ogretmen_anketleri: Sorular ve yanıtlar aynı satırda durur. Satırı
--      yalnızca ilgili öğretmen ve yönetici okur; yalnızca yönetici yazar.
--      onizleme = true olan anket yanıt kaydetmez (yönetici ekranı görmek
--      için kendine tanımlar).
--      sorular: [{ "id": "s1", "tur": "TEK" | "COK" | "METIN", "soru": "...",
--                  "aciklama": "...", "secenekler": ["..."],
--                  "tek_basina": ["başka seçenekle birlikte seçilemeyen"] }]
--      yanitlar: { "s1": ["seçilen", ...], "s5": "serbest metin" }
--   2) anket_goruldu: Anketin ekrana geldiğini yazar (ilk seferi korur).
--   3) anket_yanitla: Yanıtları bir kez kaydeder; ikinci gönderim ilkini
--      değiştirmez.
--
-- Var olan tablo ve fonksiyonları değiştirmez. Tekrar çalıştırmak güvenlidir.
-- Sıra: bu dosya → ön yüz push. Geri alma en altta.

begin;

-- profiles o an kullanılıyorsa girişleri bekletmek yerine vazgeç
set local lock_timeout = '5s';

create table if not exists public.ogretmen_anketleri (
  id            uuid        primary key default gen_random_uuid(),
  ogretmen_id   uuid        not null references public.profiles (id) on delete cascade,
  baslik        text        not null check (char_length(baslik) between 3 and 120),
  mesaj         jsonb       not null default '{}'::jsonb,
  sorular       jsonb       not null
                            check (jsonb_typeof(sorular) = 'array' and jsonb_array_length(sorular) between 1 and 10),
  onizleme      boolean     not null default false,
  yanitlar      jsonb,
  created_at    timestamptz not null default now(),
  goruldu_at    timestamptz,
  yanitlandi_at timestamptz,
  check ((yanitlar is null) = (yanitlandi_at is null))
);

create index if not exists ogretmen_anketleri_ogretmen_idx
  on public.ogretmen_anketleri (ogretmen_id);

alter table public.ogretmen_anketleri enable row level security;
revoke all on public.ogretmen_anketleri from public, anon, authenticated;
grant select, insert, update, delete on public.ogretmen_anketleri to authenticated;

drop policy if exists ogretmen_anketleri_oku on public.ogretmen_anketleri;
create policy ogretmen_anketleri_oku on public.ogretmen_anketleri
  for select to authenticated
  using (
    (select public.is_staff())
    and (ogretmen_id = (select auth.uid()) or (select public.is_admin()))
  );

drop policy if exists ogretmen_anketleri_yonetici on public.ogretmen_anketleri;
create policy ogretmen_anketleri_yonetici on public.ogretmen_anketleri
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create or replace function public.anket_goruldu(p_id uuid)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  update ogretmen_anketleri
     set goruldu_at = clock_timestamp()
   where id = p_id and ogretmen_id = auth.uid() and goruldu_at is null;
$$;

create or replace function public.anket_yanitla(p_id uuid, p_yanitlar jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  a ogretmen_anketleri%rowtype;
begin
  -- Aynı anda iki gönderim gelirse ikincisi burada bekler
  select * into a from ogretmen_anketleri
   where id = p_id and ogretmen_id = auth.uid() for update;
  if not found then
    raise exception 'Anket bulunamadı.' using errcode = 'P0002';
  end if;
  if a.onizleme then
    raise exception 'Bu bir önizleme; yanıt kaydedilmez.' using errcode = '22023';
  end if;
  if a.yanitlandi_at is not null then
    return;
  end if;

  if p_yanitlar is null or jsonb_typeof(p_yanitlar) <> 'object'
     or p_yanitlar = '{}'::jsonb or length(p_yanitlar::text) > 10000 then
    raise exception 'Yanıtlar okunamadı.' using errcode = '22023';
  end if;
  -- Her yanıt anketteki bir soruya ait ve beklenen biçimde olmalı
  if exists (
    select 1
    from jsonb_each(p_yanitlar) y
    left join lateral (
      select s ->> 'tur' as tur from jsonb_array_elements(a.sorular) s
      where s ->> 'id' = y.key limit 1
    ) q on true
    where q.tur is null
       or jsonb_typeof(y.value) <> case when q.tur = 'METIN' then 'string' else 'array' end
  ) then
    raise exception 'Yanıtlar anketle uyuşmuyor.' using errcode = '22023';
  end if;

  update ogretmen_anketleri
     set yanitlar      = p_yanitlar,
         yanitlandi_at = clock_timestamp(),
         goruldu_at    = coalesce(goruldu_at, clock_timestamp())
   where id = p_id;
end;
$$;

revoke all on function public.anket_goruldu(uuid) from public, anon;
revoke all on function public.anket_yanitla(uuid, jsonb) from public, anon;
grant execute on function public.anket_goruldu(uuid) to authenticated;
grant execute on function public.anket_yanitla(uuid, jsonb) to authenticated;

commit;

-- Kontrol: üçü de "true" olmalı
select to_regclass('public.ogretmen_anketleri') is not null as tablo_hazir,
       to_regprocedure('public.anket_goruldu(uuid)') is not null as goruldu_hazir,
       to_regprocedure('public.anket_yanitla(uuid,jsonb)') is not null as yanitla_hazir;

-- GERİ ALMA
-- drop function if exists public.anket_yanitla(uuid, jsonb);
-- drop function if exists public.anket_goruldu(uuid);
-- drop table if exists public.ogretmen_anketleri;
