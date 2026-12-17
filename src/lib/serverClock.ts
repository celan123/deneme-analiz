import { supabase } from './supabase';

/**
 * Sunucu saati. Sınavın açılması, geri sayım ve otomatik teslim öğrencinin
 * cihaz saatine değil sunucu saatine göre işler; evdeki bir bilgisayarın saati
 * kaymış olsa bile herkes sınavı aynı anda başlatıp bitirir.
 *
 * Saat, veritabanının `sunucu_saati()` fonksiyonundan okunur. (Önceki sürüm
 * yanıtların Date başlığına bakıyordu; tarayıcı başka adresten gelen yanıtta
 * bu başlığı sayfaya göstermediği için hiç çalışmadı.) Her eşitlemede birkaç
 * örnek alınır; gidiş-dönüşü en kısa olan esas alınır, hata payı o sürenin
 * yarısıdır. Fonksiyon yoksa ya da ağ yoksa cihaz saatiyle devam edilir.
 */

const SAMPLES_PER_SYNC = 3;
const MAX_RTT_MS = 5_000;
// Küçük oynamalarda geri sayım ileri geri zıplamasın
const MIN_CHANGE_MS = 1_000;
// Telefon uykudan dönünce ya da saat elle değiştirilince yeniden ölçülür
const RESYNC_INTERVAL_MS = 5 * 60_000;
const MIN_SYNC_GAP_MS = 10_000;

let offsetMs = 0;
let syncing: Promise<void> | null = null;
let lastSyncAtMs = 0;

/** Sunucuya göre şu an (ms). Sınav zamanlamasında Date.now() yerine kullanılır. */
export function serverNow(): number {
  return Date.now() + offsetMs;
}

/** Cihaz saatinin sunucudan farkı (ms); pozitifse cihaz geride. */
export function serverClockOffsetMs(): number {
  return offsetMs;
}

async function takeSample(): Promise<{ offsetMs: number; rttMs: number } | null> {
  if (!supabase) return null;
  const sentAtMs = Date.now();
  const { data, error } = await supabase.rpc('sunucu_saati');
  const receivedAtMs = Date.now();
  if (error) return null;
  const serverMs = Number(data);
  const rttMs = receivedAtMs - sentAtMs;
  if (!Number.isFinite(serverMs) || rttMs < 0 || rttMs > MAX_RTT_MS) return null;
  return { offsetMs: serverMs - (sentAtMs + rttMs / 2), rttMs };
}

/** Sunucu saatini yeniden ölçer; aynı anda tek ölçüm yapılır. */
export function syncServerClock(force = false): Promise<void> {
  if (syncing) return syncing;
  if (!force && Date.now() - lastSyncAtMs < MIN_SYNC_GAP_MS) {
    return Promise.resolve();
  }

  syncing = (async () => {
    let best: { offsetMs: number; rttMs: number } | null = null;
    for (let i = 0; i < SAMPLES_PER_SYNC; i++) {
      const sample = await takeSample().catch(() => null);
      if (!sample) break;
      if (!best || sample.rttMs < best.rttMs) best = sample;
    }
    if (best && Math.abs(best.offsetMs - offsetMs) >= MIN_CHANGE_MS) {
      offsetMs = Math.round(best.offsetMs);
    }
    lastSyncAtMs = Date.now();
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

/**
 * Uygulama açıkken saati eşitli tutar: hemen, sonra belirli aralıklarla ve
 * sekme yeniden görünür olduğunda ölçer. Dönen fonksiyon dinlemeyi bırakır.
 */
export function startServerClockSync(): () => void {
  void syncServerClock(true);
  const intervalId = window.setInterval(
    () => void syncServerClock(),
    RESYNC_INTERVAL_MS
  );
  const onVisible = () => {
    if (document.visibilityState === 'visible') void syncServerClock();
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    window.clearInterval(intervalId);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
