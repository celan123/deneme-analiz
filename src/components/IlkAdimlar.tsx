import React from 'react';
import type { IlkAdim } from '../utils/ilkAdimlar';
import { odevMi } from '../utils/odev';

interface IlkAdimlarProps {
  adimlar: IlkAdim[];
  /** Tek satır: yalnızca sıradaki adım yazar */
  kucuk: boolean;
  onKucult: (kucuk: boolean) => void;
  onAc: (adim: IlkAdim) => void;
  /** Bütün adımlar bitince */
  onKapat: () => void;
}

/** Yeni öğretmeni ilk sınavının sonuçlarına kadar götüren beş adım */
export const IlkAdimlar: React.FC<IlkAdimlarProps> = ({
  adimlar,
  kucuk,
  onKucult,
  onAc,
  onKapat,
}) => {
  const kalanlar = adimlar.filter((a) => !a.tamam);
  const siradaki = kalanlar.find((a) => a.dugme) ?? kalanlar[0];
  const sayi = `${adimlar.length - kalanlar.length}/${adimlar.length}`;

  if (!siradaki) {
    const biten = adimlar.find((a) => a.id === 'SONUC')?.sinav;
    const odev = biten !== undefined && odevMi(biten);
    return (
      <div className="px-4 py-3 rounded-2xl border border-emerald-200 bg-emerald-50 flex items-center justify-between gap-3">
        <p className="text-sm font-bold text-emerald-950">
          🎉 İlk {odev ? 'ödevini' : 'sınavını'} baştan sona tamamladın.
          Sonrakilerde de sıra aynı: hazırla,{' '}
          {odev ? 'yapanlara' : 'yoklamaya'} bak, sonuçları incele.
        </p>
        <button
          type="button"
          onClick={onKapat}
          className="shrink-0 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer transition-colors"
        >
          Kapat
        </button>
      </div>
    );
  }

  if (kucuk) {
    return (
      <div className="px-4 py-3 rounded-2xl border border-indigo-200 bg-white flex items-center justify-between gap-3">
        <p className="text-sm text-slate-700">
          <strong className="font-extrabold text-slate-900">
            İlk adımlar {sayi}
          </strong>{' '}
          Sırada: {siradaki.baslik}
        </p>
        <button
          type="button"
          onClick={() => onKucult(false)}
          className="shrink-0 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold cursor-pointer transition-colors"
        >
          Aç
        </button>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="ilk-adimlar-baslik"
      className="bg-white rounded-2xl border border-indigo-200 shadow-xs p-4 sm:p-5 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2
            id="ilk-adimlar-baslik"
            className="text-base font-extrabold text-slate-900"
          >
            İlk adımlar{' '}
            <span className="text-sm text-indigo-700">{sayi}</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Sınıfını açmaktan sonuçlara kadar beş adım. Yaptıkların
            kendiliğinden işaretlenir.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onKucult(true)}
          className="shrink-0 py-1 text-xs font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
        >
          Küçült
        </button>
      </div>

      <ol className="space-y-1 lg:space-y-0 lg:grid lg:grid-cols-5 lg:gap-3">
        {adimlar.map((adim, i) => {
          const sirada = adim === siradaki;
          return (
            <li
              key={adim.id}
              aria-current={sirada ? 'step' : undefined}
              className={`flex gap-3 rounded-xl border p-2.5 lg:p-3 ${
                sirada
                  ? 'border-indigo-300 bg-indigo-50'
                  : adim.tamam
                    ? 'border-transparent lg:border-emerald-100 lg:bg-emerald-50'
                    : 'border-transparent lg:border-slate-200'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-black ${
                  adim.tamam
                    ? 'bg-emerald-500 text-white'
                    : sirada
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {adim.tamam ? '✓' : i + 1}
              </span>
              <div className="min-w-0 flex-1 flex flex-wrap items-center justify-between gap-2 lg:flex-col lg:flex-nowrap lg:items-stretch lg:justify-start">
                <h3
                  className={`text-sm font-extrabold leading-snug lg:pt-1 ${
                    adim.tamam ? 'text-slate-500' : 'text-slate-900'
                  }`}
                >
                  {adim.baslik}
                  {adim.tamam && <span className="sr-only"> (tamam)</span>}
                </h3>
                {!adim.tamam && (
                  <p
                    className={`w-full text-xs text-slate-600 leading-relaxed ${
                      sirada ? '' : 'hidden lg:block'
                    }`}
                  >
                    {adim.aciklama}
                  </p>
                )}
                {!adim.tamam && adim.dugme && (
                  <button
                    type="button"
                    onClick={() => onAc(adim)}
                    className={`px-3 py-2 rounded-xl text-xs font-extrabold cursor-pointer transition-colors lg:mt-auto ${
                      sirada
                        ? 'w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white'
                        : 'border border-indigo-200 bg-white hover:bg-indigo-50 text-indigo-700'
                    }`}
                  >
                    {adim.dugme}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
};
