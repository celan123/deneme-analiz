import React, { useEffect, useState } from 'react';
import { sinifKodlari } from '../utils/sinavDuyurusu';
import { WhatsappSimgesi } from './WhatsappSimgesi';

interface SinifaKatilPenceresiProps {
  /** Kod geçersizse hata fırlatır; katılınca pencereyi lobi kapatır */
  onKatil: (kod: string) => Promise<void>;
  onKapat: () => void;
  onSignOut: () => Promise<void>;
}

// Uydurma kodlar: gerçek kodlarda tireden sonra dört harf vardır
const ORNEK_SINIFLAR = [
  { ad: '5/A', kod: '5A-ORNEK' },
  { ad: '5/B', kod: '5B-ORNEK' },
];

/** WhatsApp'taki *kalın* yazıyı gösterir */
const mesajSatiri = (satir: string) =>
  satir.split('*').map((parca, i) =>
    i % 2 === 1 ? (
      <strong
        key={i}
        className="font-mono font-black text-slate-900 bg-amber-200 rounded px-1"
      >
        {parca}
      </strong>
    ) : (
      parca
    )
  );

/**
 * Hiçbir sınıfta olmayan öğrencinin girişte gördüğü pencere: sınıf kodunu
 * sorar, kodunu bilmeyeni öğretmeninin gruba gönderdiği mesaja yönlendirir.
 * Kapatılabilir; öğrenci bir sınıfa katılana kadar her girişte yeniden çıkar.
 */
export const SinifaKatilPenceresi: React.FC<SinifaKatilPenceresiProps> = ({
  onKatil,
  onKapat,
  onSignOut,
}) => {
  const [kod, setKod] = useState<string>('');
  const [katiliyor, setKatiliyor] = useState<boolean>(false);
  const [hata, setHata] = useState<string | null>(null);

  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onKapat();
    };
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [onKapat]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kod.trim()) {
      setHata('Önce sınıf kodunu yaz.');
      return;
    }
    setKatiliyor(true);
    setHata(null);
    try {
      await onKatil(kod);
    } catch (err) {
      // Sunucu ve bağlantı hataları İngilizce gelir; öğrenciye Türkçesi yazılır
      setHata(
        err instanceof Error && err.name === 'Error'
          ? err.message
          : 'Sınıfa katılınamadı. İnternetini kontrol edip yeniden dene.'
      );
      setKatiliyor(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sinifa-katil-baslik"
      className="fixed inset-0 z-50 m-0! bg-slate-900/60 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md max-h-[94dvh] overflow-y-auto bg-white rounded-3xl shadow-2xl p-5 sm:p-6 space-y-4">
        <div className="text-center space-y-1">
          <h2
            id="sinifa-katil-baslik"
            className="text-xl font-black text-slate-900"
          >
            Sınıfına katıl
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Henüz bir sınıfta değilsin. Sınavların, öğretmeninin sınıfına
            katılınca burada görünür.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5">
          <label
            htmlFor="sinifa-katil-kod"
            className="block text-sm font-extrabold text-slate-800"
          >
            Sınıf Kodu
          </label>
          <input
            id="sinifa-katil-kod"
            type="text"
            maxLength={12}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="Örn: 5A-ORNEK"
            value={kod}
            onChange={(e) => {
              setKod(e.target.value.toUpperCase());
              setHata(null);
            }}
            aria-describedby={hata ? 'sinifa-katil-hata' : undefined}
            aria-invalid={hata !== null}
            className="w-full rounded-2xl border-2 border-slate-300 bg-white px-4 py-3 text-center font-mono text-xl font-black uppercase tracking-wide text-slate-900 placeholder:font-semibold placeholder:normal-case placeholder:tracking-normal placeholder:text-base placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
          {hata && (
            <p
              id="sinifa-katil-hata"
              role="alert"
              className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-sm font-bold text-rose-700"
            >
              {hata}
            </p>
          )}
          <button
            type="submit"
            disabled={katiliyor}
            className="w-full px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-base font-extrabold cursor-pointer transition-colors"
          >
            {katiliyor ? 'Katılıyor...' : 'Katıl'}
          </button>
        </form>

        <section className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
          <h3 className="text-sm font-extrabold text-slate-900">
            Kodunu bilmiyor musun?
          </h3>
          <p className="text-sm text-slate-700 leading-relaxed">
            WhatsApp&apos;ta sınıf grubunu aç, öğretmeninin gönderdiği mesajı
            bul. Kodun orada yazıyor. Şunun gibi:
          </p>
          <div className="rounded-2xl rounded-tl-sm bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-sm text-slate-800 leading-relaxed">
            <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 mb-1">
              <WhatsappSimgesi className="w-3.5 h-3.5 shrink-0" />
              Örnek mesaj
            </p>
            {sinifKodlari(ORNEK_SINIFLAR)
              .filter(Boolean)
              .map((satir) => (
                <p key={satir}>{mesajSatiri(satir)}</p>
              ))}
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">
            Kendi şubenin yanındaki kodu yaz. Grup velinin telefonundaysa
            mesaja birlikte bakın. Bulamazsan kodu öğretmeninden iste.
          </p>
        </section>

        <div className="space-y-1 text-center">
          <p className="text-xs text-slate-500 leading-relaxed">
            Daha önce sınıfa katıldıysan başka bir hesapla girmiş olabilirsin.{' '}
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="font-bold text-indigo-700 underline cursor-pointer"
            >
              Çıkış yap
            </button>
            , o hesabınla gir.
          </p>
          <button
            type="button"
            onClick={onKapat}
            className="w-full py-2 text-sm font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
          >
            Şimdi değil
          </button>
        </div>
      </div>
    </div>
  );
};
