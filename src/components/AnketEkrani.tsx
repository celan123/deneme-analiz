import React, { useEffect, useRef, useState } from 'react';
import type {
  AnketSorusu,
  AnketYanitlari,
  OgretmenAnketi,
} from '../services/anketService';
import { CicekBuketi } from './CicekBuketi';

interface AnketEkraniProps {
  anket: OgretmenAnketi;
  /** Daha önce yarım bırakılan yanıtlar */
  taslak?: AnketYanitlari;
  goruldu: (id: string) => Promise<void>;
  gonder: (id: string, yanitlar: AnketYanitlari) => Promise<void>;
  /** Doldurmadan kapatma: anket lobideki şeritten yeniden açılır */
  onKapat: (taslak: AnketYanitlari) => void;
  onBitti: () => void;
}

type Adim = 'MESAJ' | 'SORULAR' | 'BITTI';

function bosMu(yanit: string[] | string | undefined): boolean {
  return !yanit || yanit.length === 0;
}

/** Seçeneğe dokununca yeni seçim; "Hiçbiri" gibi seçenekler tek başına kalır */
function yeniSecim(soru: AnketSorusu, secili: string[], secenek: string): string[] {
  if (soru.tur === 'TEK') return [secenek];
  if (secili.includes(secenek)) return secili.filter((s) => s !== secenek);
  const tekBasina = soru.tek_basina ?? [];
  if (tekBasina.includes(secenek)) return [secenek];
  return [...secili.filter((s) => !tekBasina.includes(s)), secenek];
}

/** Öğretmene girişte bir kez çıkan kısa anket: teşekkür → sorular → bitti. */
export const AnketEkrani: React.FC<AnketEkraniProps> = ({
  anket,
  taslak,
  goruldu,
  gonder,
  onKapat,
  onBitti,
}) => {
  const { mesaj, sorular } = anket;
  const [adim, setAdim] = useState<Adim>('MESAJ');
  const [yanitlar, setYanitlar] = useState<AnketYanitlari>(taslak ?? {});
  const [eksikId, setEksikId] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState<boolean>(false);
  const [hata, setHata] = useState<string | null>(null);
  const govdeRef = useRef<HTMLDivElement>(null);

  // Ekrana geldiği an yazılır; yazılamazsa anket bir sonraki girişte yine açılır
  useEffect(() => {
    goruldu(anket.id).catch(() => {});
  }, [anket.id, goruldu]);

  // Arkadaki sayfa kaymasın
  useEffect(() => {
    const onceki = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = onceki;
    };
  }, []);

  const git = (hedef: Adim) => {
    setHata(null);
    setAdim(hedef);
    govdeRef.current?.scrollTo({ top: 0 });
  };

  const yanitla = (soruId: string, yanit: string[] | string) => {
    setYanitlar((onceki) => ({ ...onceki, [soruId]: yanit }));
    if (eksikId === soruId) {
      setEksikId(null);
      setHata(null);
    }
  };

  const gonderVeBitir = async () => {
    const eksik = sorular.findIndex(
      (s) => s.tur !== 'METIN' && bosMu(yanitlar[s.id])
    );
    if (eksik >= 0) {
      const id = sorular[eksik].id;
      setEksikId(id);
      setHata(`${eksik + 1}. soruda bir seçenek işaretleyin.`);
      document
        .getElementById(`anket-${id}`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }

    setMesgul(true);
    setHata(null);
    try {
      if (!anket.onizleme) {
        await gonder(
          anket.id,
          Object.fromEntries(
            Object.entries(yanitlar)
              .map(([id, y]) => [id, typeof y === 'string' ? y.trim() : y] as const)
              .filter(([, y]) => !bosMu(y))
          )
        );
      }
      git('BITTI');
    } catch {
      setHata(
        'Yanıtlarınız gönderilemedi. İnternet bağlantınızı kontrol edip yeniden deneyin.'
      );
    } finally {
      setMesgul(false);
    }
  };

  const anaDugme =
    'w-full px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer transition-colors';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Kısa anket"
      className="fixed inset-0 z-50 m-0! bg-slate-900/60 flex items-stretch sm:items-center justify-center sm:p-5"
    >
      <div className="w-full max-w-xl sm:max-h-[92vh] bg-white sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        {anket.onizleme && (
          <p className="px-5 py-2 bg-amber-100 text-amber-950 text-xs font-bold text-center">
            Önizleme ({mesaj.hitap ?? 'öğretmen'} için hazırlandı). Burada
            gönderdiğiniz yanıtlar kaydedilmez.
          </p>
        )}

        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
          <span className="text-xs font-bold text-slate-600">
            {adim !== 'BITTI'
              ? `Kısa anket: ${sorular.length} soru`
              : anket.onizleme
                ? 'Önizleme bitti'
                : 'Yanıtlarınız ulaştı'}
          </span>
          {adim !== 'BITTI' && (
            <button
              type="button"
              onClick={() => onKapat(yanitlar)}
              className="py-1 text-xs font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer shrink-0"
            >
              Sonra doldururum
            </button>
          )}
        </div>

        <div ref={govdeRef} className="flex-1 overflow-y-auto px-5 sm:px-7 py-5">
          {adim === 'MESAJ' && (
            <div className="space-y-5 text-center">
              <CicekBuketi className="w-36 h-44 sm:w-44 sm:h-52 mx-auto" />
              <h2 className="text-xl sm:text-2xl font-black text-slate-900">
                {mesaj.hitap ? `${mesaj.hitap}, teşekkür ederiz` : 'Teşekkür ederiz'}
              </h2>
              {mesaj.tesekkur && (
                <p className="text-sm text-slate-700 leading-relaxed max-w-md mx-auto">
                  {mesaj.tesekkur}
                </p>
              )}
              {mesaj.rica && (
                <p className="rounded-2xl bg-indigo-50 border border-indigo-100 p-4 text-sm font-semibold text-indigo-950 leading-relaxed text-left">
                  {mesaj.rica}
                </p>
              )}
            </div>
          )}

          {adim === 'SORULAR' && (
            <div className="space-y-7">
              {sorular.map((s, i) => {
                const yanit = yanitlar[s.id];
                const secili = Array.isArray(yanit) ? yanit : [];
                const aciklamaId = s.aciklama ? `anket-${s.id}-aciklama` : undefined;
                return (
                  <fieldset
                    key={s.id}
                    id={`anket-${s.id}`}
                    aria-describedby={aciklamaId}
                    className={
                      eksikId === s.id
                        ? 'rounded-2xl outline-2 outline-offset-8 outline-rose-300'
                        : undefined
                    }
                  >
                    <legend className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                      {i + 1}. {s.soru}
                    </legend>
                    {s.aciklama && (
                      <p id={aciklamaId} className="mt-1 text-xs text-slate-600 leading-relaxed">
                        {s.aciklama}
                      </p>
                    )}
                    {s.tur === 'METIN' ? (
                      <textarea
                        value={typeof yanit === 'string' ? yanit : ''}
                        onChange={(e) => yanitla(s.id, e.target.value)}
                        rows={4}
                        maxLength={2000}
                        aria-label={s.soru}
                        className="mt-3 w-full rounded-xl border border-slate-300 px-3.5 py-3 text-base sm:text-sm text-slate-900 leading-relaxed focus:border-indigo-500 focus:outline-none"
                      />
                    ) : (
                      <div className="mt-3 space-y-2">
                        {(s.secenekler ?? []).map((secenek) => {
                          const isaretli = secili.includes(secenek);
                          return (
                            <label
                              key={secenek}
                              className={`flex items-center gap-3 px-3.5 py-3 rounded-xl border text-sm font-semibold leading-snug cursor-pointer transition-colors ${
                                isaretli
                                  ? 'border-indigo-500 bg-indigo-50 text-indigo-950'
                                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <input
                                type={s.tur === 'TEK' ? 'radio' : 'checkbox'}
                                name={`anket-${s.id}`}
                                checked={isaretli}
                                onChange={() =>
                                  yanitla(s.id, yeniSecim(s, secili, secenek))
                                }
                                className="w-4 h-4 shrink-0 accent-indigo-600"
                              />
                              {secenek}
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </fieldset>
                );
              })}
            </div>
          )}

          {adim === 'BITTI' && (
            <div className="py-10 text-center space-y-2">
              <h2 className="text-xl font-black text-slate-900">
                Görüşünüz için teşekkür ederiz
              </h2>
              <p className="text-sm text-slate-700 leading-relaxed max-w-sm mx-auto">
                {anket.onizleme
                  ? 'Önizleme burada bitiyor; yanıtlar kaydedilmedi.'
                  : 'Yanıtlarınızı tek tek okuyacağız.'}
              </p>
            </div>
          )}
        </div>

        <div className="px-5 sm:px-7 py-4 border-t border-slate-100 space-y-3 bg-white">
          {hata && (
            <p
              role="alert"
              className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700"
            >
              {hata}
            </p>
          )}
          {adim === 'MESAJ' && (
            <button type="button" onClick={() => git('SORULAR')} className={anaDugme}>
              Ankete başla
            </button>
          )}
          {adim === 'SORULAR' && (
            <button
              type="button"
              disabled={mesgul}
              onClick={() => void gonderVeBitir()}
              className={anaDugme}
            >
              {mesgul ? 'Gönderiliyor...' : 'Yanıtlarımı gönder'}
            </button>
          )}
          {adim === 'BITTI' && (
            <button type="button" onClick={onBitti} className={anaDugme}>
              Lobiye dön
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
