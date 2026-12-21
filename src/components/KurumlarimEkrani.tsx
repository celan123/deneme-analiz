import React, { useState } from 'react';
import {
  addMySchool,
  completeMySchool,
  davetKurumunuOnayla,
  kurumHataMetni,
  type DavetKurumu,
  type School,
} from '../services/schoolService';
import { KurumFormu } from './KurumFormu';
import { Logo } from './Logo';

interface KurumlarimEkraniProps {
  kurumlar: School[];
  /** Davet kodunun kurumu varsa öğretmenden yalnızca onay istenir */
  davet?: DavetKurumu | null;
  onTamam: () => void;
  onSignOut: () => Promise<void>;
}

/**
 * Öğretmenin çalıştığı kurumlar (okul, kurs, çalışma salonu). En az bir kurum
 * olmadan geçilmez; kodu eksik okul varsa "Sonra" ile geçilebilir.
 */
export const KurumlarimEkrani: React.FC<KurumlarimEkraniProps> = ({
  kurumlar: ilkKurumlar,
  davet = null,
  onTamam,
  onSignOut,
}) => {
  const [kurumlar, setKurumlar] = useState<School[]>(ilkKurumlar);
  const [mod, setMod] = useState<'ONAY' | 'LISTE' | 'EKLE' | string>(
    ilkKurumlar.length > 0 ? 'LISTE' : davet ? 'ONAY' : 'EKLE'
  );
  const [onaylaniyor, setOnaylaniyor] = useState<boolean>(false);
  const [onayHatasi, setOnayHatasi] = useState<string | null>(null);

  const davetiOnayla = async () => {
    setOnaylaniyor(true);
    setOnayHatasi(null);
    try {
      await davetKurumunuOnayla();
      onTamam();
    } catch (err) {
      setOnayHatasi(kurumHataMetni(err));
      setOnaylaniyor(false);
    }
  };

  const kodsuzVar = kurumlar.some((k) => k.tur === 'OKUL' && !k.kurum_kodu);
  const tamamlanan = mod !== 'ONAY' && mod !== 'LISTE' && mod !== 'EKLE'
    ? kurumlar.find((k) => k.id === mod) ?? null
    : null;

  const yerlestir = (yeni: School, eskiId?: string) =>
    setKurumlar((onceki) =>
      [...onceki.filter((k) => k.id !== yeni.id && k.id !== eskiId), yeni].sort(
        (a, b) => a.ad.localeCompare(b.ad, 'tr')
      )
    );

  return (
    <div className="min-h-screen bg-slate-100/80 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4">
        <div className="text-center space-y-1.5">
          <Logo className="w-20 h-20 mx-auto" />
          <h1 className="text-lg font-extrabold text-slate-900">
            {mod === 'ONAY' ? 'Bu kurumda mı çalışıyorsunuz?' : 'Kurumlarınız'}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {mod === 'ONAY'
              ? `${davet?.davet_eden ?? 'Meslektaşınız'} sizi aynı kurumdan bir öğretmen olarak davet etti.`
              : 'Çalıştığınız okul, kurs ya da çalışma salonlarını ekleyin. Her sınıfı açarken hangi kurum adına açtığınızı seçeceksiniz; o sınıfa katılan öğrenciler o kurumun öğrencisi sayılır.'}
          </p>
        </div>

        {mod === 'ONAY' && davet && (
          <div className="space-y-3">
            <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50 text-center">
              <p className="text-base font-extrabold text-slate-900">{davet.ad}</p>
              <p className="text-xs text-slate-600 mt-0.5">
                {davet.ilce} / {davet.il}
                {davet.kurum_kodu ? ` • Kod ${davet.kurum_kodu}` : ''}
              </p>
            </div>
            {onayHatasi && (
              <p
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700"
              >
                {onayHatasi}
              </p>
            )}
            <button
              type="button"
              disabled={onaylaniyor}
              onClick={() => void davetiOnayla()}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer transition-colors"
            >
              {onaylaniyor ? 'Kaydediliyor...' : 'Evet, burada çalışıyorum'}
            </button>
            <button
              type="button"
              disabled={onaylaniyor}
              onClick={() => setMod('EKLE')}
              className="w-full py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold cursor-pointer hover:bg-slate-50"
            >
              Hayır, başka bir kurumda çalışıyorum
            </button>
          </div>
        )}

        {kurumlar.length > 0 && mod === 'LISTE' && (
          <ul className="space-y-2">
            {kurumlar.map((k) => {
              const kodEksik = k.tur === 'OKUL' && !k.kurum_kodu;
              return (
                <li
                  key={k.id}
                  className={`p-3 rounded-xl border text-sm ${
                    kodEksik
                      ? 'border-amber-300 bg-amber-50'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">{k.ad}</p>
                      <p className="text-[11px] text-slate-500">
                        {k.tur === 'OKUL' ? 'Okul' : 'Kurs / Çalışma Salonu'} •{' '}
                        {k.ilce} / {k.il}
                        {k.kurum_kodu ? ` • Kod ${k.kurum_kodu}` : ''}
                      </p>
                    </div>
                    {kodEksik && (
                      <button
                        type="button"
                        onClick={() => setMod(k.id)}
                        className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Kodu gir
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {mod === 'EKLE' && (
          <KurumFormu
            onKaydet={async (g) => {
              yerlestir(await addMySchool(g));
              setMod('LISTE');
            }}
            onVazgec={
              kurumlar.length > 0
                ? () => setMod('LISTE')
                : davet
                  ? () => setMod('ONAY')
                  : undefined
            }
          />
        )}

        {tamamlanan && (
          <KurumFormu
            key={tamamlanan.id}
            mevcut={tamamlanan}
            kaydetMetni="Kodu Kaydet"
            onKaydet={async (g) => {
              yerlestir(await completeMySchool(tamamlanan.id, g), tamamlanan.id);
              setMod('LISTE');
            }}
            onVazgec={() => setMod('LISTE')}
          />
        )}

        {mod === 'LISTE' && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setMod('EKLE')}
              className="w-full py-2.5 rounded-xl border border-dashed border-indigo-300 text-indigo-700 text-sm font-bold cursor-pointer hover:bg-indigo-50"
            >
              + Başka bir kurum ekle
            </button>
            <button
              type="button"
              onClick={onTamam}
              disabled={kurumlar.length === 0}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer transition-colors"
            >
              {kodsuzVar ? 'Kodu sonra girerim, devam et' : 'Devam Et'}
            </button>
          </div>
        )}

        {kurumlar.length === 0 && (
          <button
            type="button"
            onClick={onSignOut}
            className="w-full py-2 text-xs font-bold text-slate-500 underline cursor-pointer"
          >
            Çıkış yap
          </button>
        )}
      </div>
    </div>
  );
};
