import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import type { UserProfile } from '../types/auth';
import { Logo } from './Logo';

interface ProfilTamamlaEkraniProps {
  profile: UserProfile;
  onTamam: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const SINIFLAR: { deger: number; ad: string }[] = [
  { deger: 5, ad: '5. Sınıf' },
  { deger: 6, ad: '6. Sınıf' },
  { deger: 7, ad: '7. Sınıf' },
  { deger: 8, ad: '8. Sınıf (LGS)' },
  { deger: 9, ad: '9. Sınıf' },
  { deger: 10, ad: '10. Sınıf' },
  { deger: 11, ad: '11. Sınıf' },
  { deger: 12, ad: '12. Sınıf / YKS' },
];

/**
 * Sınıf seviyesi olmayan öğrenci hesabı (Google ile ilk kez gelen) burada
 * adını ve sınıfını tamamlar. Ad Google hesabından gelir; hesap velinin
 * olabileceği için öğrenciden kontrol etmesi istenir.
 */
export const ProfilTamamlaEkrani: React.FC<ProfilTamamlaEkraniProps> = ({
  profile,
  onTamam,
  onSignOut,
}) => {
  const [ad, setAd] = useState<string>(
    profile.full_name === 'Yeni Kullanıcı' ? '' : profile.full_name
  );
  const [sinif, setSinif] = useState<string>('');
  const [kaydediliyor, setKaydediliyor] = useState<boolean>(false);
  const [hata, setHata] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const temizAd = ad.trim().replace(/\s+/g, ' ');
    if (temizAd.length < 3 || !temizAd.includes(' ')) {
      setHata('Lütfen adını ve soyadını birlikte yaz.');
      return;
    }
    if (!sinif) {
      setHata('Lütfen sınıf seviyeni seç.');
      return;
    }
    if (!supabase) return;
    setKaydediliyor(true);
    setHata(null);
    const { error } = await supabase
      .from('profiles')
      .update({ full_name: temizAd.slice(0, 120), grade: Number(sinif) })
      .eq('id', profile.id);
    if (error) {
      setHata('Kaydedilemedi. Bağlantını kontrol edip yeniden dene.');
      setKaydediliyor(false);
      return;
    }
    await onTamam();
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
            Son bir adım
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Adını ve sınıfını kontrol et. Sınav sonuçlarında bu ad görünür.
          </p>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
            Öğrencinin Adı Soyadı
          </label>
          <input
            type="text"
            required
            value={ad}
            onChange={(e) => setAd(e.target.value)}
            placeholder="Örn: Ahmet Yılmaz"
            maxLength={120}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
            Bu ad Google hesabından geldi. Hesap velinin ya da başka birinin
            ise öğrencinin kendi adıyla değiştir.
          </p>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
            Sınıf Seviyesi
          </label>
          <select
            required
            value={sinif}
            onChange={(e) => setSinif(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-bold text-slate-800 focus:border-indigo-500 focus:outline-none"
          >
            <option value="" disabled>
              Seç
            </option>
            {SINIFLAR.map((s) => (
              <option key={s.deger} value={s.deger}>
                {s.ad}
              </option>
            ))}
          </select>
        </div>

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
          {kaydediliyor ? 'Kaydediliyor...' : 'Kaydet ve Devam Et'}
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
