import React, { useState } from 'react';
import { IL_ILCE, ILLER } from '../data/ilIlce';
import { saveMySchool, type School } from '../services/schoolService';
import { Logo } from './Logo';

interface OkulBilgisiEkraniProps {
  /** Öğretmenin şu anki (kurum kodu eksik) okulu; alanlar bununla dolar */
  mevcut: School | null;
  /** true ise "Sonra" ile geçilebilir (okul var, yalnızca kod eksik) */
  ertelenebilir: boolean;
  onTamam: () => void;
  onSignOut: () => Promise<void>;
}

const alanSinifi =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400';
const etiketSinifi =
  'block text-[11px] font-bold text-slate-600 uppercase mb-1';

/** Öğretmenin okulunu (il, ilçe, okul adı, MEB kurum kodu) bir kez alır. */
export const OkulBilgisiEkrani: React.FC<OkulBilgisiEkraniProps> = ({
  mevcut,
  ertelenebilir,
  onTamam,
  onSignOut,
}) => {
  const [il, setIl] = useState<string>(
    mevcut && IL_ILCE[mevcut.il] ? mevcut.il : ''
  );
  const [ilce, setIlce] = useState<string>(mevcut?.ilce ?? '');
  const [ad, setAd] = useState<string>(mevcut?.ad ?? '');
  const [kod, setKod] = useState<string>(mevcut?.kurum_kodu ?? '');
  const [kaydediliyor, setKaydediliyor] = useState<boolean>(false);
  const [hata, setHata] = useState<string | null>(null);

  const ilceler = il ? IL_ILCE[il] ?? [] : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!il || !ilce) {
      setHata('Lütfen il ve ilçe seçin.');
      return;
    }
    if (ad.trim().length < 3) {
      setHata('Lütfen okulun adını yazın.');
      return;
    }
    if (!/^[0-9]{6}$/.test(kod)) {
      setHata('Kurum kodu 6 haneli bir sayı olmalı.');
      return;
    }
    setKaydediliyor(true);
    setHata(null);
    try {
      await saveMySchool({ il, ilce, ad: ad.trim(), kurumKodu: kod });
      onTamam();
    } catch (err) {
      const mesaj = (err as { message?: string })?.message ?? '';
      setHata(
        /kurum kodu|boş bırakılamaz|yalnızca öğretmen/i.test(mesaj)
          ? mesaj
          : 'Okul bilgisi kaydedilemedi. Bağlantınızı kontrol edip yeniden deneyin.'
      );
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
            Okulunuz
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Hangi okulun öğretmenisiniz? Davet kodunuzla katılan öğrenciler bu
            okulun öğrencisi olarak kaydedilir.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="okul-il" className={etiketSinifi}>
              İl
            </label>
            <select
              id="okul-il"
              value={il}
              onChange={(e) => {
                setIl(e.target.value);
                setIlce('');
              }}
              className={alanSinifi}
            >
              <option value="">Seçin</option>
              {ILLER.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="okul-ilce" className={etiketSinifi}>
              İlçe
            </label>
            <select
              id="okul-ilce"
              value={ilce}
              disabled={!il}
              onChange={(e) => setIlce(e.target.value)}
              className={alanSinifi}
            >
              <option value="">{il ? 'Seçin' : 'Önce il'}</option>
              {ilceler.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="okul-ad" className={etiketSinifi}>
            Okul Adı
          </label>
          <input
            id="okul-ad"
            type="text"
            value={ad}
            maxLength={150}
            onChange={(e) => setAd(e.target.value)}
            placeholder="Örn: Atatürk Ortaokulu"
            className={alanSinifi}
          />
        </div>

        <div>
          <label htmlFor="okul-kod" className={etiketSinifi}>
            MEB Kurum Kodu
          </label>
          <input
            id="okul-kod"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={kod}
            maxLength={6}
            onChange={(e) => setKod(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="6 haneli kod"
            className={`${alanSinifi} font-mono tracking-widest`}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Okulunuzun MEBBİS'te yazan 6 haneli kurum kodu.
          </p>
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
        {ertelenebilir ? (
          <button
            type="button"
            onClick={onTamam}
            className="w-full py-2 text-xs font-bold text-slate-500 underline cursor-pointer"
          >
            Sonra tamamlarım
          </button>
        ) : (
          <button
            type="button"
            onClick={onSignOut}
            className="w-full py-2 text-xs font-bold text-slate-500 underline cursor-pointer"
          >
            Çıkış yap
          </button>
        )}
      </form>
    </div>
  );
};
