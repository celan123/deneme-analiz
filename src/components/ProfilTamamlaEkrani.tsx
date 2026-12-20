import React, { useState } from 'react';
import { googleDavetKodu, googleDavetKoduSakla } from '../lib/googleGiris';
import { supabase } from '../lib/supabase';
import type { UserProfile } from '../types/auth';
import { Logo } from './Logo';

interface ProfilTamamlaEkraniProps {
  profile: UserProfile;
  onTamam: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

type Rol = 'student' | 'teacher';

interface DavetSonucu {
  ok: boolean;
  error?: string;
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
 * adını tamamlar. Öğrenci sınıfını seçer; öğretmen davet kodunu girer ve
 * kod doğrulanınca hesabı öğretmen olur. Ad Google hesabından gelir; hesap
 * velinin olabileceği için kontrol etmesi istenir.
 */
export const ProfilTamamlaEkrani: React.FC<ProfilTamamlaEkraniProps> = ({
  profile,
  onTamam,
  onSignOut,
}) => {
  const [davet, setDavet] = useState<string>(googleDavetKodu);
  const [rol, setRol] = useState<Rol>(() =>
    googleDavetKodu() ? 'teacher' : 'student'
  );
  const [ad, setAd] = useState<string>(
    profile.full_name === 'Yeni Kullanıcı' ? '' : profile.full_name
  );
  const [sinif, setSinif] = useState<string>('');
  const [kaydediliyor, setKaydediliyor] = useState<boolean>(false);
  const [hata, setHata] = useState<string | null>(null);

  const ogretmen = rol === 'teacher';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const temizAd = ad.trim().replace(/\s+/g, ' ');
    if (temizAd.length < 3 || !temizAd.includes(' ')) {
      setHata(
        ogretmen
          ? 'Lütfen adınızı ve soyadınızı birlikte yazınız.'
          : 'Lütfen adını ve soyadını birlikte yaz.'
      );
      return;
    }
    const kod = davet.trim().toUpperCase();
    if (ogretmen && !kod) {
      setHata('Lütfen öğretmen davet kodunuzu yazınız.');
      return;
    }
    if (!ogretmen && !sinif) {
      setHata('Lütfen sınıf seviyeni seç.');
      return;
    }
    if (!supabase) return;
    setKaydediliyor(true);
    setHata(null);

    // Önce kod doğrulanır: geçersizse hesap öğrenci kalır, ad kaydedilmez
    if (ogretmen) {
      const { data, error } = await supabase.rpc('claim_teacher_invite', {
        p_code: kod,
      });
      const sonuc = data as DavetSonucu | null;
      if (error || !sonuc?.ok) {
        setHata(
          error
            ? 'Davet kodu doğrulanamadı. Bağlantınızı kontrol edip yeniden deneyin.'
            : (sonuc?.error ?? 'Davet kodu geçersiz veya süresi dolmuş.')
        );
        setKaydediliyor(false);
        return;
      }
      googleDavetKoduSakla(null);
    }

    const { error } = await supabase
      .from('profiles')
      .update(
        ogretmen
          ? { full_name: temizAd.slice(0, 120) }
          : { full_name: temizAd.slice(0, 120), grade: Number(sinif) }
      )
      .eq('id', profile.id);
    if (error) {
      setHata('Kaydedilemedi. Bağlantını kontrol edip yeniden dene.');
      setKaydediliyor(false);
      return;
    }
    await onTamam();
  };

  const rolDugmesi = (deger: Rol, etiket: string) => (
    <button
      type="button"
      onClick={() => {
        setRol(deger);
        setHata(null);
      }}
      className={`py-2.5 rounded-xl border-2 text-xs font-extrabold cursor-pointer transition-all ${
        rol === deger
          ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
      }`}
    >
      {etiket}
    </button>
  );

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
            {ogretmen
              ? 'Adınızı kontrol edin ve davet kodunuzu girin.'
              : 'Adını ve sınıfını kontrol et. Sınav sonuçlarında bu ad görünür.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {rolDugmesi('student', 'Öğrenciyim')}
          {rolDugmesi('teacher', 'Öğretmenim')}
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
            {ogretmen ? 'Adınız Soyadınız' : 'Öğrencinin Adı Soyadı'}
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
            {ogretmen
              ? 'Bu ad Google hesabınızdan geldi; öğrencileriniz bu adı görür.'
              : 'Bu ad Google hesabından geldi. Hesap velinin ya da başka birinin ise öğrencinin kendi adıyla değiştir.'}
          </p>
        </div>

        {ogretmen ? (
          <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 space-y-1.5">
            <label className="block text-[11px] font-extrabold text-amber-900 uppercase">
              Öğretmen Davet Kodu (Tek Kullanımlık)
            </label>
            <input
              type="text"
              value={davet}
              onChange={(e) => setDavet(e.target.value.toUpperCase())}
              placeholder="Örn: ARMA-7X4K"
              maxLength={24}
              className="w-full rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-sm font-extrabold tracking-wider uppercase text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <p className="text-[11px] text-amber-800 font-medium">
              Onaylı bir öğretmenden veya yöneticiden aldığınız kodu giriniz.
            </p>
          </div>
        ) : (
          <div>
            <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
              Sınıf Seviyesi
            </label>
            <select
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
        )}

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
