import React, { useEffect, useState } from 'react';

interface SoruIptalPenceresiProps {
  soruNo: number;
  /** Dolu ise soru iptal edilmiştir; pencere geri almayı onaylatır */
  mevcutNeden: string | null;
  /** İşlemden sonra değerlendirmeye girecek soru sayısı */
  kalanSoru: number;
  /** Neden null ise iptal geri alınır */
  onOnayla: (neden: string | null) => Promise<void>;
  onKapat: () => void;
}

/** Veritabanının Türkçe uyarıları olduğu gibi, diğer hatalar genel metinle */
function hataMetni(err: unknown): string {
  const e = err as { code?: string; message?: string } | null;
  return e?.message && ['22023', '42501', 'P0002'].includes(e.code ?? '')
    ? e.message
    : 'Kaydedilemedi. İnternet bağlantınızı kontrol edip yeniden deneyin.';
}

/** Sınav sahibi soruyu iptal etmeden ya da iptali geri almadan önce onaylar. */
export const SoruIptalPenceresi: React.FC<SoruIptalPenceresiProps> = ({
  soruNo,
  mevcutNeden,
  kalanSoru,
  onOnayla,
  onKapat,
}) => {
  const [neden, setNeden] = useState('');
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [hata, setHata] = useState<string | null>(null);

  const geriAlma = mevcutNeden !== null;
  const baslik = geriAlma
    ? `${soruNo}. sorunun iptalini geri al`
    : `${soruNo}. soruyu iptal et`;

  useEffect(() => {
    if (kaydediliyor) return;
    const tus = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onKapat();
    };
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [onKapat, kaydediliyor]);

  const onayla = async () => {
    setKaydediliyor(true);
    setHata(null);
    try {
      await onOnayla(geriAlma ? null : neden.trim());
      onKapat();
    } catch (err) {
      setHata(hataMetni(err));
      setKaydediliyor(false);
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
        <div>
          <h2 className="text-lg font-black text-slate-900">{baslik}</h2>
          <p className="text-sm text-slate-600 mt-1 leading-relaxed">
            {geriAlma
              ? `Soru yeniden değerlendirmeye girecek. Netler ve sıralama ${kalanSoru} soruya göre hesaplanacak.`
              : `Bu soru kimsede doğru, yanlış ya da boş sayılmayacak. Netler ve sıralama kalan ${kalanSoru} soruya göre yeniden hesaplanacak. İptali istediğiniz zaman geri alabilirsiniz.`}
          </p>
        </div>

        {geriAlma ? (
          <p className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-700 leading-relaxed">
            <strong>İptal nedeni:</strong> {mevcutNeden}
          </p>
        ) : (
          <div>
            <label
              htmlFor="soru-iptal-nedeni"
              className="block text-sm font-bold text-slate-700 mb-1"
            >
              İptal nedeni
            </label>
            <textarea
              id="soru-iptal-nedeni"
              rows={3}
              maxLength={200}
              value={neden}
              onChange={(e) => {
                setNeden(e.target.value);
                setHata(null);
              }}
              placeholder="Örnek: Sorunun iki doğru cevabı var."
              className="block w-full resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 leading-relaxed focus:border-indigo-500 focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-500">
              Öğrenciler bu nedeni karnelerinde görür.
            </p>
          </div>
        )}

        {hata && (
          <p
            role="alert"
            className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-sm font-bold text-rose-700"
          >
            {hata}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={kaydediliyor}
            onClick={onKapat}
            className="px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-sm font-bold text-slate-700 cursor-pointer transition-colors"
          >
            Vazgeç
          </button>
          <button
            type="button"
            disabled={kaydediliyor || (!geriAlma && neden.trim().length < 3)}
            onClick={() => void onayla()}
            className={`px-5 py-3 rounded-xl disabled:opacity-40 text-sm font-extrabold text-white cursor-pointer transition-colors ${
              geriAlma
                ? 'bg-indigo-600 hover:bg-indigo-700'
                : 'bg-rose-600 hover:bg-rose-700'
            }`}
          >
            {kaydediliyor
              ? 'Kaydediliyor...'
              : geriAlma
                ? 'İptali geri al'
                : 'Soruyu iptal et'}
          </button>
        </div>
      </div>
    </div>
  );
};
