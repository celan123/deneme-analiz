import React, { useEffect, useState } from 'react';
import { IL_ILCE, ILLER } from '../data/ilIlce';
import {
  fetchIlceOkullari,
  kurumHataMetni,
  type KurumGirdisi,
  type KurumTuru,
  type School,
} from '../services/schoolService';

interface KurumFormuProps {
  /** Kodu eksik kurumu tamamlarken dolu gelir; türü değiştirilemez */
  mevcut?: School | null;
  kaydetMetni?: string;
  onKaydet: (girdi: KurumGirdisi) => Promise<void>;
  onVazgec?: () => void;
}

const alanSinifi =
  'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400';
const etiketSinifi =
  'block text-[11px] font-bold text-slate-600 uppercase mb-1';

/** Kurum türü, il, ilçe, ad ve MEB kurum kodu (okulda zorunlu). */
export const KurumFormu: React.FC<KurumFormuProps> = ({
  mevcut,
  kaydetMetni = 'Kurumu Ekle',
  onKaydet,
  onVazgec,
}) => {
  const [tur, setTur] = useState<KurumTuru>(mevcut?.tur ?? 'OKUL');
  const [il, setIl] = useState<string>(
    mevcut && IL_ILCE[mevcut.il] ? mevcut.il : ''
  );
  const [ilce, setIlce] = useState<string>(mevcut?.ilce ?? '');
  const [ad, setAd] = useState<string>(mevcut?.ad ?? '');
  const [kod, setKod] = useState<string>(mevcut?.kurum_kodu ?? '');
  const [kaydediliyor, setKaydediliyor] = useState<boolean>(false);
  const [hata, setHata] = useState<string | null>(null);

  const ilceler = il ? (IL_ILCE[il] ?? []) : [];
  const kodZorunlu = tur === 'OKUL';

  // Okul eklerken ilçenin kayıtlı okulları listeden seçilir (ad ve kod hazır
  // gelir); listede olmayan okul elle yazılır. Kod tamamlarken liste yok.
  const [liste, setListe] = useState<{ anahtar: string; okullar: School[] } | null>(null);
  const [secili, setSecili] = useState<string>('');
  const [elle, setElle] = useState<boolean>(false);
  const listeAnahtari = !mevcut && tur === 'OKUL' && il && ilce ? `${il}|${ilce}` : null;
  useEffect(() => {
    if (!listeAnahtari) return;
    const [lIl, lIlce] = listeAnahtari.split('|');
    let iptal = false;
    fetchIlceOkullari(lIl, lIlce)
      .then((okullar) => {
        if (!iptal) setListe({ anahtar: listeAnahtari, okullar });
      })
      .catch(() => {
        /* liste okunamazsa okul elle yazılır */
      });
    return () => {
      iptal = true;
    };
  }, [listeAnahtari]);
  const okullar = liste && liste.anahtar === listeAnahtari ? liste.okullar : [];
  const listeModu = okullar.length > 0 && !elle;

  // İl ya da ilçe değişince listeden seçilen okul bırakılır
  const konumDegisti = () => {
    if (secili) {
      setAd('');
      setKod('');
    }
    setSecili('');
    setElle(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!il || !ilce) return setHata('Lütfen il ve ilçe seçin.');
    if (listeModu && !secili) {
      return setHata('Listeden okulunuzu seçin; listede yoksa "Listede yok" seçeneğini kullanın.');
    }
    if (ad.trim().length < 3) return setHata('Lütfen kurumun adını yazın.');
    if (kodZorunlu ? !/^[0-9]{6}$/.test(kod) : kod !== '' && !/^[0-9]{6}$/.test(kod)) {
      return setHata('Kurum kodu 6 haneli bir sayı olmalı.');
    }
    setKaydediliyor(true);
    setHata(null);
    try {
      await onKaydet({ tur, il, ilce, ad: ad.trim(), kurumKodu: kod });
    } catch (err) {
      setHata(kurumHataMetni(err));
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {!mevcut && (
        <div>
          <span className={etiketSinifi}>Kurum Türü</span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['OKUL', 'Okul'],
                ['KURS', 'Kurs / Çalışma Salonu / Etüt'],
              ] as const
            ).map(([deger, metin]) => (
              <button
                key={deger}
                type="button"
                aria-pressed={tur === deger}
                onClick={() => setTur(deger)}
                className={`px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                  tur === deger
                    ? 'bg-indigo-600 border-indigo-600 text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:border-indigo-400'
                }`}
              >
                {metin}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="kurum-il" className={etiketSinifi}>
            İl
          </label>
          <select
            id="kurum-il"
            value={il}
            onChange={(e) => {
              setIl(e.target.value);
              setIlce('');
              konumDegisti();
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
          <label htmlFor="kurum-ilce" className={etiketSinifi}>
            İlçe
          </label>
          <select
            id="kurum-ilce"
            value={ilce}
            disabled={!il}
            onChange={(e) => {
              setIlce(e.target.value);
              konumDegisti();
            }}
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

      {listeModu && (
        <div>
          <label htmlFor="kurum-okul" className={etiketSinifi}>
            Okul
          </label>
          <select
            id="kurum-okul"
            value={secili}
            onChange={(e) => {
              if (e.target.value === '__elle') {
                setElle(true);
                setSecili('');
                setAd('');
                setKod('');
                return;
              }
              const o = okullar.find((x) => x.id === e.target.value);
              setSecili(o?.id ?? '');
              setAd(o?.ad ?? '');
              setKod(o?.kurum_kodu ?? '');
            }}
            className={alanSinifi}
          >
            <option value="">Okulunuzu seçin</option>
            {okullar.map((o) => (
              <option key={o.id} value={o.id}>
                {o.ad}
              </option>
            ))}
            <option value="__elle">Listede yok, elle yazacağım</option>
          </select>
          {secili && (
            <p className="mt-1 text-[11px] text-slate-500">
              MEB kurum kodu: <strong className="font-mono">{kod}</strong>
            </p>
          )}
        </div>
      )}

      {!listeModu && (
      <>
      <div>
        <label htmlFor="kurum-ad" className={etiketSinifi}>
          {tur === 'OKUL' ? 'Okul Adı' : 'Kurum Adı'}
        </label>
        <input
          id="kurum-ad"
          type="text"
          value={ad}
          maxLength={150}
          onChange={(e) => setAd(e.target.value)}
          placeholder={
            tur === 'OKUL' ? 'Örn: Atatürk Ortaokulu' : 'Örn: Umut Çalışma Salonu'
          }
          className={alanSinifi}
        />
      </div>

      <div>
        <label htmlFor="kurum-kod" className={etiketSinifi}>
          MEB Kurum Kodu{kodZorunlu ? '' : ' (varsa)'}
        </label>
        <input
          id="kurum-kod"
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
          {kodZorunlu
            ? "Okulunuzun MEBBİS'te yazan 6 haneli kurum kodu."
            : 'MEB izinli kurslarda vardır; yoksa boş bırakın.'}
        </p>
      </div>
      </>
      )}

      {hata && (
        <p
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700"
        >
          {hata}
        </p>
      )}

      <div className="flex gap-2">
        {onVazgec && (
          <button
            type="button"
            onClick={onVazgec}
            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-bold cursor-pointer"
          >
            Vazgeç
          </button>
        )}
        <button
          type="submit"
          disabled={kaydediliyor}
          className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer transition-colors"
        >
          {kaydediliyor ? 'Kaydediliyor...' : kaydetMetni}
        </button>
      </div>
    </form>
  );
};
