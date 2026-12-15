/**
 * Sunucu saati. Sınavın açılması, geri sayım ve otomatik teslim öğrencinin
 * cihaz saatine değil sunucu saatine göre işler; evdeki bir bilgisayarın saati
 * birkaç dakika kaymış olsa bile herkes sınavı aynı anda başlatıp bitirir.
 *
 * Ek istek atılmaz: Supabase'e giden her yanıtın Date başlığı örnek alınır.
 * Date saniye hassasiyetindedir; hata payı yarım saniye + yolculuk süresinin
 * yarısıdır. Gidiş-dönüşü en kısa olan son örnekler esas alınır.
 */

const MAX_SAMPLES = 6;
const MAX_RTT_MS = 5_000;
// Küçük oynamalarda geri sayım ileri geri zıplamasın
const MIN_CHANGE_MS = 1_000;

interface ClockSample {
  offsetMs: number;
  rttMs: number;
}

let samples: ClockSample[] = [];
let offsetMs = 0;

/** Sunucuya göre şu an (ms). Sınav zamanlamasında Date.now() yerine kullanılır. */
export function serverNow(): number {
  return Date.now() + offsetMs;
}

/** Cihaz saatinin sunucudan farkı (ms); pozitifse cihaz geride. */
export function serverClockOffsetMs(): number {
  return offsetMs;
}

export function recordServerDate(
  dateHeader: string | null,
  sentAtMs: number,
  receivedAtMs: number
): void {
  if (!dateHeader) return;
  const serverMs = Date.parse(dateHeader);
  const rttMs = receivedAtMs - sentAtMs;
  if (Number.isNaN(serverMs) || rttMs < 0 || rttMs > MAX_RTT_MS) return;

  // Date saniyeyi aşağı yuvarlar: gerçek an [serverMs, serverMs + 1000)
  const sample: ClockSample = {
    offsetMs: serverMs + 500 - (sentAtMs + rttMs / 2),
    rttMs,
  };
  samples = [...samples, sample].slice(-MAX_SAMPLES);

  const best = samples.reduce((a, b) => (b.rttMs < a.rttMs ? b : a));
  if (Math.abs(best.offsetMs - offsetMs) >= MIN_CHANGE_MS) {
    offsetMs = Math.round(best.offsetMs);
  }
}

/** Verilen fetch'i, yanıtlardan sunucu saatini örnekleyecek biçimde sarar. */
export function withServerClock(fetchImpl: typeof fetch): typeof fetch {
  return async (input, init) => {
    const sentAtMs = Date.now();
    const res = await fetchImpl(input, init);
    // Önbellekten gelen yanıtın Date'i eskidir
    if (!res.headers.has('Age')) {
      recordServerDate(res.headers.get('Date'), sentAtMs, Date.now());
    }
    return res;
  };
}
