import React, { useEffect, useRef, useState } from 'react';

interface MesajPenceresiProps {
  baslik: string;
  aciklama: string;
  /** null: mesaj hazırlanıyor */
  metin: string | null;
  onKapat: () => void;
}

/** WhatsApp grubunda paylaşılacak hazır mesaj; öğretmen düzenleyip kopyalar. */
export const MesajPenceresi: React.FC<MesajPenceresiProps> = ({
  baslik,
  aciklama,
  metin,
  onKapat,
}) => {
  const [duzenlenen, setDuzenlenen] = useState<string | null>(null);
  const [durum, setDurum] = useState<'BOS' | 'KOPYALANDI' | 'HATA'>('BOS');
  const metinRef = useRef<HTMLTextAreaElement>(null);
  const gosterilen = duzenlenen ?? metin;

  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onKapat();
    };
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [onKapat]);

  const kopyala = async () => {
    if (!gosterilen) return;
    try {
      await navigator.clipboard.writeText(gosterilen);
      setDurum('KOPYALANDI');
      window.setTimeout(() => setDurum('BOS'), 2000);
    } catch {
      metinRef.current?.select();
      setDurum('HATA');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={baslik}
      className="fixed inset-0 z-50 m-0! bg-slate-900/60 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-3xl shadow-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900">{baslik}</h2>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              {aciklama}
            </p>
          </div>
          <button
            type="button"
            onClick={onKapat}
            className="text-xs font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer shrink-0 py-1"
          >
            Kapat
          </button>
        </div>

        <textarea
          ref={metinRef}
          value={gosterilen ?? 'Mesaj hazırlanıyor...'}
          readOnly={gosterilen === null}
          onChange={(e) => setDuzenlenen(e.target.value)}
          rows={15}
          aria-label="WhatsApp mesajı"
          className="w-full rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm text-slate-800 leading-relaxed focus:border-emerald-500 focus:outline-none"
        />

        {durum === 'HATA' && (
          <p
            role="alert"
            className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700"
          >
            Kendiliğinden kopyalanamadı. Seçili metni elle kopyalayın.
          </p>
        )}

        <button
          type="button"
          disabled={gosterilen === null}
          onClick={() => void kopyala()}
          className="w-full px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer transition-colors"
        >
          {durum === 'KOPYALANDI' ? '✓ Kopyalandı' : 'Mesajı kopyala'}
        </button>
      </div>
    </div>
  );
};
