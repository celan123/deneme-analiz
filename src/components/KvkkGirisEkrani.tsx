import React, { useState } from 'react';
import type { KvkkBelgeId } from '../content/kvkkMetinleri';
import { onaylariKaydet } from '../services/kvkkService';
import type { KvkkRol } from '../services/kvkkService';
import { KvkkOnaylari } from './KvkkOnaylari';
import { Logo } from './Logo';

interface KvkkGirisEkraniProps {
  userId: string;
  rol: KvkkRol;
  onTamam: () => void;
  onSignOut: () => Promise<void>;
}

/** Kayıt ekranından geçmemiş (ya da metni değişen) hesapların ilk girişi */
export const KvkkGirisEkrani: React.FC<KvkkGirisEkraniProps> = ({
  userId,
  rol,
  onTamam,
  onSignOut,
}) => {
  const [isaretli, setIsaretli] = useState<ReadonlySet<KvkkBelgeId>>(new Set());
  const [veliAd, setVeliAd] = useState<string>('');
  const [kaydediliyor, setKaydediliyor] = useState<boolean>(false);
  const [hata, setHata] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rol === 'student' && !veliAd.trim()) {
      setHata('Lütfen veli ad soyad bilgisini giriniz.');
      return;
    }
    setKaydediliyor(true);
    setHata(null);
    try {
      await onaylariKaydet(userId, rol, veliAd);
      onTamam();
    } catch {
      setHata('Onay kaydedilemedi. Bağlantını kontrol edip yeniden dene.');
      setKaydediliyor(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100/80 flex items-center justify-center p-4 sm:p-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4"
      >
        <div className="text-center space-y-1.5">
          <Logo className="w-20 h-20 mx-auto" />
          <h1 className="text-lg font-extrabold text-slate-900">
            Devam etmeden önce
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {rol === 'student'
              ? 'Hesabını kullanmaya devam etmek için bu bölümü velinle birlikte bir kez doldur.'
              : 'Hesabınızı kullanmaya devam etmek için metinleri bir kez okuyup onaylayın.'}
          </p>
        </div>

        <KvkkOnaylari
          role={rol}
          isaretli={isaretli}
          onDegistir={(id, secili) =>
            setIsaretli((onceki) => {
              const yeni = new Set(onceki);
              if (secili) yeni.add(id);
              else yeni.delete(id);
              return yeni;
            })
          }
          veliAd={veliAd}
          onVeliAd={setVeliAd}
        />

        {hata && (
          <p
            role="alert"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700"
          >
            {hata}
          </p>
        )}

        <button
          type="submit"
          disabled={kaydediliyor}
          className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer transition-colors"
        >
          {kaydediliyor ? 'Kaydediliyor...' : 'Onayla ve Devam Et'}
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full py-2 text-xs font-bold text-slate-500 underline cursor-pointer"
        >
          Çıkış yap
        </button>
      </form>
    </div>
  );
};
