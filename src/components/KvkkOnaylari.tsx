import React, { useEffect, useState } from 'react';
import { KAYIT_BELGELERI } from '../content/kvkkMetinleri';
import type { KvkkBelge, KvkkBelgeId } from '../content/kvkkMetinleri';

interface KvkkOnaylariProps {
  role: 'student' | 'teacher';
  isaretli: ReadonlySet<KvkkBelgeId>;
  onDegistir: (id: KvkkBelgeId, isaretli: boolean) => void;
  veliAd: string;
  onVeliAd: (ad: string) => void;
}

/**
 * Kayıt formundaki KVKK bölümü. Aydınlatma ve rıza ayrı başlıkta, ayrı kutuda;
 * kutular işaretsiz gelir ve hepsi tek tıkla onaylanamaz.
 */
export const KvkkOnaylari: React.FC<KvkkOnaylariProps> = ({
  role,
  isaretli,
  onDegistir,
  veliAd,
  onVeliAd,
}) => {
  const [acik, setAcik] = useState<KvkkBelge | null>(null);
  const { aydinlatma, onaylar } = KAYIT_BELGELERI[role];

  const kutu = (belge: KvkkBelge) => (
    <div key={belge.id} className="space-y-1">
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          required
          checked={isaretli.has(belge.id)}
          onChange={(e) => onDegistir(belge.id, e.target.checked)}
          className="mt-0.5 w-4 h-4 shrink-0 accent-indigo-600"
        />
        <span className="text-xs font-medium text-slate-700 leading-relaxed">
          {belge.beyan}
        </span>
      </label>
      <button
        type="button"
        onClick={() => setAcik(belge)}
        className="ml-6.5 py-1 text-xs font-bold text-indigo-700 underline text-left cursor-pointer"
      >
        Metni oku: {belge.baslik}
      </button>
    </div>
  );

  return (
    <>
      <fieldset className="p-3.5 rounded-xl border border-slate-200 space-y-2">
        <legend className="px-1 text-[11px] font-bold text-slate-600 uppercase">
          Bilgilendirme
        </legend>
        {kutu(aydinlatma)}
      </fieldset>

      <fieldset className="p-3.5 rounded-xl border border-slate-200 space-y-3">
        <legend className="px-1 text-[11px] font-bold text-slate-600 uppercase">
          {role === 'student' ? 'Veli Onayı' : 'Onay ve Taahhüt'}
        </legend>
        {role === 'student' && (
          <>
            <p className="text-xs text-slate-600 leading-relaxed">
              Bu bölümü velin doldurmalı. Velin yanında değilse kaydı birlikte
              olduğunuzda tamamla.
            </p>
            <div>
              <label
                htmlFor="veli-ad"
                className="block text-[11px] font-bold text-slate-600 uppercase mb-1"
              >
                Veli Ad Soyad
              </label>
              <input
                id="veli-ad"
                type="text"
                required
                maxLength={120}
                value={veliAd}
                onChange={(e) => onVeliAd(e.target.value)}
                placeholder="Örn: Ayşe Yılmaz"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </>
        )}
        {onaylar.map(kutu)}
      </fieldset>

      {acik && <MetinPenceresi belge={acik} onKapat={() => setAcik(null)} />}
    </>
  );
};

const MetinPenceresi: React.FC<{ belge: KvkkBelge; onKapat: () => void }> = ({
  belge,
  onKapat,
}) => {
  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onKapat();
    };
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [onKapat]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
      onClick={onKapat}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={belge.baslik}
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full max-w-lg max-h-[88dvh] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        <h2 className="px-5 py-4 border-b border-slate-200 text-base font-extrabold text-slate-900">
          {belge.baslik}
        </h2>
        <div className="px-5 py-4 overflow-y-auto space-y-4">
          {belge.bolumler.map((bolum) => (
            <section key={bolum.baslik} className="space-y-1.5">
              <h3 className="text-sm font-bold text-slate-900">
                {bolum.baslik}
              </h3>
              {bolum.satirlar.map((satir) => (
                <p
                  key={satir}
                  className="text-sm text-slate-700 leading-relaxed"
                >
                  {satir}
                </p>
              ))}
            </section>
          ))}
          <p className="text-xs text-slate-500">Metin sürümü: {belge.surum}</p>
        </div>
        <div className="px-5 py-3 border-t border-slate-200">
          <button
            type="button"
            autoFocus
            onClick={onKapat}
            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold cursor-pointer"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
};
