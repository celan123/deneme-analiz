import React, { useEffect, useRef, useState } from 'react';
import { serverNow } from '../lib/serverClock';
import { sinavDuyuruBilgisi } from '../services/examService';
import type { Exam } from '../types/exam';
import {
  sinavMesaji,
  sinavMesajTuru,
  type SinavMesajTuru,
} from '../utils/sinavDuyurusu';

interface SinavMesajiPenceresiProps {
  sinav: Exam;
  siniflar: { ad: string; kod: string }[];
  onKapat: () => void;
}

const BASLIKLAR: Record<SinavMesajTuru, { ad: string; aciklama: string }> = {
  BILDIRIM: {
    ad: 'Sınav bildirimi',
    aciklama:
      'Sınıfınızın WhatsApp grubunda paylaşabilirsiniz. Sınava bir saatten az kalınca burada hatırlatma mesajı çıkar.',
  },
  HATIRLATMA: {
    ad: 'Sınav hatırlatması',
    aciklama: 'Sınava bir saatten az kaldı. Grupta paylaşıp öğrencileri çağırabilirsiniz.',
  },
  BASLADI: {
    ad: 'Sınav başladı mesajı',
    aciklama: 'Sınav sürüyor. Henüz girmeyen öğrenciler için paylaşabilirsiniz.',
  },
};

/** Sınavın WhatsApp mesajını gösterir; öğretmen düzenleyip kopyalar. */
export const SinavMesajiPenceresi: React.FC<SinavMesajiPenceresiProps> = (
  props
) => {
  const { onKapat } = props;
  // Açıldığı andaki bilgiyle kalır: liste arkada yenilenirse öğretmenin
  // düzenlediği metin silinmesin
  const [{ sinav, siniflar, simdi }] = useState(() => ({
    sinav: props.sinav,
    siniflar: props.siniflar,
    simdi: serverNow(),
  }));
  const tur = sinavMesajTuru(sinav.starts_at ?? null, simdi);
  const [metin, setMetin] = useState<string | null>(null);
  const [durum, setDurum] = useState<'BOS' | 'KOPYALANDI' | 'HATA'>('BOS');
  const metinRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let iptal = false;
    const hazirla = (bilgi?: { soruSayisi: number; konular: string }) => {
      if (iptal) return;
      setMetin(
        sinavMesaji(
          {
            baslik: sinav.title,
            baslangicIso: sinav.starts_at ?? null,
            bitisIso: sinav.ends_at,
            sureDakika: sinav.duration_minutes,
            soruSayisi: bilgi?.soruSayisi,
            konular: bilgi?.konular,
            siniflar,
          },
          simdi
        ).metin
      );
    };
    // Soru bilgisi okunamazsa mesaj onsuz hazırlanır
    sinavDuyuruBilgisi(sinav.id).then(hazirla, () => hazirla());
    return () => {
      iptal = true;
    };
  }, [sinav, siniflar, simdi]);

  useEffect(() => {
    const tus = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onKapat();
    };
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [onKapat]);

  const kopyala = async () => {
    if (!metin) return;
    try {
      await navigator.clipboard.writeText(metin);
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
      aria-label={BASLIKLAR[tur].ad}
      className="fixed inset-0 z-50 m-0! bg-slate-900/60 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-3xl shadow-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black text-slate-900">
              {BASLIKLAR[tur].ad}
            </h2>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              {BASLIKLAR[tur].aciklama}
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
          value={metin ?? 'Mesaj hazırlanıyor...'}
          readOnly={metin === null}
          onChange={(e) => setMetin(e.target.value)}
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
          disabled={metin === null}
          onClick={() => void kopyala()}
          className="w-full px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer transition-colors"
        >
          {durum === 'KOPYALANDI' ? '✓ Kopyalandı' : 'Mesajı kopyala'}
        </button>
      </div>
    </div>
  );
};
