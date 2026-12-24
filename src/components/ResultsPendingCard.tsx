import React, { useEffect, useRef, useState } from 'react';

// Sınav bitişinde tüm öğrenciler aynı anda istek göndermesin diye yayılır
const CHECK_DELAY_MIN_MS = 4_000;
const CHECK_DELAY_SPREAD_MS = 21_000;
// Öğretmen sınavı erken kapatırsa ya da uzatırsa en geç bu aralıkta fark edilir
const CHECK_INTERVAL_MAX_MS = 5 * 60_000;
const RETRY_AFTER_ERROR_MS = 10_000;

interface ResultsPendingCardProps {
  examTitle: string;
  endsAt: string | null;
  /** Ödevde "sınav herkes için bitince" yerine son teslim yazar */
  odev?: boolean;
  /** Sonuçlar açıldıysa null, açılmadıysa beklenecek saniyeyi döndürür. */
  onCheck: () => Promise<number | null>;
}

function crowdDelay(waitMs: number): number {
  const spread = CHECK_DELAY_MIN_MS + Math.random() * CHECK_DELAY_SPREAD_MS;
  return Math.min(
    waitMs + spread,
    CHECK_INTERVAL_MAX_MS * (0.8 + Math.random() * 0.4)
  );
}

function firstDelay(endsAt: string | null): number {
  if (!endsAt) return 0;
  const left = new Date(endsAt).getTime() - Date.now();
  // Çoktan bitmiş sınavda kalabalık yoktur, hemen bakılır
  return left < -60_000 ? 0 : crowdDelay(Math.max(0, left));
}

/** Sınav bitene kadar karnenin yerine görünür; sonuçlar açılınca kendiliğinden kapanır. */
export const ResultsPendingCard: React.FC<ResultsPendingCardProps> = ({
  examTitle,
  endsAt,
  odev = false,
  onCheck,
}) => {
  const [opensAtMs, setOpensAtMs] = useState<number | null>(() => {
    const ms = endsAt ? new Date(endsAt).getTime() : null;
    return ms !== null && ms > Date.now() ? ms : null;
  });
  const [checking, setChecking] = useState<boolean>(false);
  const [failed, setFailed] = useState<boolean>(false);

  // Her kontrol bir sonrakinin gecikmesini belirler
  const [schedule, setSchedule] = useState<{ delayMs: number }>(() => ({
    delayMs: firstDelay(endsAt),
  }));

  const check = async () => {
    setChecking(true);
    try {
      const waitSeconds = await onCheck();
      setFailed(false);
      if (waitSeconds !== null) {
        const waitMs = waitSeconds * 1000;
        setOpensAtMs(waitMs > 0 ? Date.now() + waitMs : null);
        setSchedule({ delayMs: crowdDelay(waitMs) });
      }
    } catch {
      setFailed(true);
      setSchedule({
        delayMs: RETRY_AFTER_ERROR_MS * (0.8 + Math.random() * 0.4),
      });
    } finally {
      setChecking(false);
    }
  };

  const checkRef = useRef(check);
  useEffect(() => {
    checkRef.current = check;
  });

  useEffect(() => {
    const id = window.setTimeout(
      () => void checkRef.current(),
      schedule.delayMs
    );
    return () => window.clearTimeout(id);
  }, [schedule]);

  const opensAtLabel =
    opensAtMs !== null
      ? new Date(opensAtMs).toLocaleString('tr-TR', {
          day: 'numeric',
          month: 'long',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;

  return (
    <div className="max-w-xl mx-auto p-6 md:p-10">
      <div
        role="status"
        className="bg-white rounded-2xl shadow-lg border border-slate-200 p-8 text-center space-y-4"
      >
        <p className="text-xs font-bold text-slate-500">{examTitle}</p>
        <h1 className="text-xl font-extrabold text-slate-900">
          ✓ Cevapların kaydedildi
        </h1>
        {opensAtLabel ? (
          <>
            <p className="text-sm text-slate-600 leading-relaxed">
              {odev
                ? 'Netin, sıralaman ve çözümler ödevin son tesliminden sonra açılacak:'
                : 'Netin, sıralaman ve çözümler sınav herkes için bitince açılacak:'}
            </p>
            <p className="text-lg font-black text-indigo-700">{opensAtLabel}</p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Bu sayfayı kapatabilirsin. Sonucuna daha sonra lobideki “Karneni
              Gör” düğmesinden ulaşırsın.
            </p>
          </>
        ) : (
          <p className="text-sm text-slate-600 leading-relaxed">
            Sonuçların hazırlanıyor, yarım dakika içinde burada açılacak.
          </p>
        )}
        {failed && (
          <p className="text-xs font-semibold text-rose-700">
            Sonuçlar şu an alınamadı, otomatik olarak yeniden denenecek.
          </p>
        )}
        <button
          type="button"
          disabled={checking}
          onClick={() => void check()}
          className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer"
        >
          {checking ? 'Kontrol ediliyor...' : 'Şimdi kontrol et'}
        </button>
      </div>
    </div>
  );
};
