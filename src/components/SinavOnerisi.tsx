import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { OneriYayini, SinavOnerisi } from '../services/sinavOnerisiService';
import type { SinifKurumu } from '../types/classroom';
import type { PoolQuestion } from '../types/exam';
import { gunVeSaat, onerilenTeslim, sinavSozleri } from '../utils/odev';
import { odevMesaji } from '../utils/odevDuyurusu';
import { cokKurumlu, sinifAdlari } from '../utils/sinifBolumleri';
import {
  onerilenBaslangic,
  sinavMesaji,
  trGunAdi,
  trGunAy,
  trSaat,
  trYerelDeger,
  trYerelDegerdenIso,
} from '../utils/sinavDuyurusu';
import { CicekBuketi } from './CicekBuketi';
import { KokluMetin } from './KokluMetin';
import { SinifSecimBolumleri } from './SinifBolumleri';
import { SoruOnizleme } from './SoruOnizleme';

export interface OneriSinifi {
  id: string;
  name: string;
  invite_code: string;
  kurum: SinifKurumu | null;
}

interface SinavOnerisiEkraniProps {
  oneri: SinavOnerisi;
  siniflar: OneriSinifi[];
  yonetici: boolean;
  simdi: () => number;
  sorulariGetir: (ids: string[]) => Promise<Map<string, PoolQuestion>>;
  yayinla: (yayin: OneriYayini) => Promise<string>;
  /** Karar vermeden kapatma: öneri bekler, lobiden yeniden açılır */
  onKapat: () => void;
  /** Sınav yayınlandı (önizlemede examId null) ve ekran kapatıldı */
  onBitti: (examId: string | null) => void;
}

type Adim = 'MESAJ' | 'SORULAR' | 'ZAMAN' | 'BITTI';
const ADIMLAR: { id: Adim; ad: string }[] = [
  { id: 'MESAJ', ad: 'Mesaj' },
  { id: 'SORULAR', ad: 'Sorular' },
  { id: 'ZAMAN', ad: 'Tarih ve sınıf' },
];

/** Ödev, sunucunun kuralıyla en az bir saat açık kalır */
const EN_KISA_ODEV_MS = 60 * 60_000;

/** Önerilen son teslim; geçtiyse ya da çok yaklaştıysa yeni bir akşam */
function ilkTeslim(sonTeslim: string, simdiMs: number): string {
  return new Date(sonTeslim).getTime() - simdiMs >= EN_KISA_ODEV_MS
    ? trYerelDeger(sonTeslim)
    : onerilenTeslim(simdiMs);
}

const hataMetni = (err: unknown, yedek: string) =>
  (err as { message?: string } | null)?.message || yedek;

/** Yedeklerden soruya en yakın olanı: önce aynı kazanım, sonra aynı ünite */
function uygunYedek(
  soru: PoolQuestion | undefined,
  yedekler: string[],
  sorular: Map<string, PoolQuestion>
): string | null {
  const bul = (kosul: (q: PoolQuestion) => boolean) =>
    yedekler.find((id) => {
      const q = sorular.get(id);
      return q ? kosul(q) : false;
    });
  return (
    bul((q) => q.outcome_code === soru?.outcome_code) ??
    bul((q) => q.unit === soru?.unit) ??
    bul(() => true) ??
    null
  );
}

/**
 * Öğretmene hazır sınav: çiçekli teşekkür ve geçen sınavın özeti → sorular
 * (beğenilmeyen yedekle değişir) → tarih ve sınıf → yayın ve WhatsApp mesajı.
 * Önerinin son teslimi varsa sınav yerine ödev yayınlanır.
 */
export const SinavOnerisiEkrani: React.FC<SinavOnerisiEkraniProps> = ({
  oneri,
  siniflar,
  yonetici,
  simdi,
  sorulariGetir,
  yayinla,
  onKapat,
  onBitti,
}) => {
  const { mesaj } = oneri;
  const odev = oneri.son_teslim !== null;
  const soz = sinavSozleri(odev);
  const [adim, setAdim] = useState<Adim>('MESAJ');
  const [sorular, setSorular] = useState<Map<string, PoolQuestion> | null>(null);
  const [secili, setSecili] = useState<string[]>(oneri.soru_idleri);
  const [index, setIndex] = useState<number>(0);
  const [cozumAcik, setCozumAcik] = useState<boolean>(false);
  /** Sınavda başlangıç, ödevde son teslim */
  const [zaman, setZaman] = useState<string>(() =>
    oneri.son_teslim
      ? ilkTeslim(oneri.son_teslim, simdi())
      : onerilenBaslangic(simdi())
  );
  const [sure, setSure] = useState<string>(String(oneri.sure_dakika));
  const [sinifIdleri, setSinifIdleri] = useState<string[]>(oneri.sinif_idleri);
  const [duyuru, setDuyuru] = useState<string>('');
  const [kopyalandi, setKopyalandi] = useState<boolean>(false);
  const [examId, setExamId] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState<boolean>(false);
  const [hata, setHata] = useState<string | null>(null);

  const govdeRef = useRef<HTMLDivElement>(null);
  const duyuruRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let iptal = false;
    sorulariGetir([...oneri.soru_idleri, ...oneri.yedek_idleri])
      .then((map) => {
        if (!iptal) setSorular(map);
      })
      .catch(() => {
        if (!iptal) setHata('Sorular yüklenemedi. Kapatıp yeniden açın.');
      });
    return () => {
      iptal = true;
    };
  }, [oneri, sorulariGetir]);

  // Arkadaki sayfa kaymasın
  useEffect(() => {
    const onceki = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = onceki;
    };
  }, []);

  const git = (hedef: Adim) => {
    setHata(null);
    setAdim(hedef);
    govdeRef.current?.scrollTo({ top: 0 });
  };

  const kalanYedek = useMemo(
    () => oneri.yedek_idleri.filter((id) => !secili.includes(id)),
    [oneri.yedek_idleri, secili]
  );
  const soru = sorular?.get(secili[index]);
  const degisti = secili[index] !== oneri.soru_idleri[index];
  const degisenSayisi = secili.filter((id, i) => id !== oneri.soru_idleri[i]).length;

  const soruyaGit = (i: number) => {
    setCozumAcik(false);
    setHata(null);
    setIndex(i);
    govdeRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const sorudaDegistir = (yeniId: string) => {
    setCozumAcik(false);
    setSecili((onceki) => onceki.map((id, i) => (i === index ? yeniId : id)));
    govdeRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const yedekGetir = () => {
    if (!sorular) return;
    const id = uygunYedek(soru, kalanYedek, sorular);
    if (id) sorudaDegistir(id);
  };

  const zamanIso = trYerelDegerdenIso(zaman);
  const sureSayi = Number(sure);
  const tamBaslik = zamanIso
    ? `${oneri.baslik} – ${trGunAy(zamanIso)}`
    : oneri.baslik;
  const seciliSiniflar = siniflar.filter((c) => sinifIdleri.includes(c.id));
  const cokKurum = cokKurumlu(siniflar);

  const yayinlaVeBitir = async () => {
    if (!zamanIso) {
      return setHata(
        odev
          ? 'Lütfen son teslim gününü ve saatini girin.'
          : 'Lütfen sınavın tarihini ve saatini girin.'
      );
    }
    const kalanMs = new Date(zamanIso).getTime() - simdi();
    if (odev && kalanMs < EN_KISA_ODEV_MS) {
      return setHata('Ödev en az 1 saat açık kalmalı. Lütfen daha ileri bir saat seçin.');
    }
    if (kalanMs <= 0) {
      return setHata('Başlangıç saati geçmiş. Lütfen ileri bir saat seçin.');
    }
    if (!odev && (!Number.isInteger(sureSayi) || sureSayi < 10 || sureSayi > 240)) {
      return setHata('Süre 10 ile 240 dakika arasında olmalı.');
    }
    if (seciliSiniflar.length === 0) {
      return setHata('Lütfen en az bir sınıf seçin.');
    }

    setMesgul(true);
    setHata(null);
    try {
      if (!oneri.onizleme) {
        setExamId(
          await yayinla({
            oneriId: oneri.id,
            soruIdleri: secili,
            sinifIdleri: seciliSiniflar.map((c) => c.id),
            baslik: tamBaslik,
            zaman: odev
              ? { sonTeslimIso: zamanIso }
              : { baslangicIso: zamanIso, sureDakika: sureSayi },
          })
        );
      }
      const ortak = {
        baslik: tamBaslik,
        soruSayisi: secili.length,
        konular: oneri.konular,
        siniflar: seciliSiniflar.map((c) => ({
          ad: c.name,
          kod: c.invite_code,
        })),
      };
      setDuyuru(
        (odev
          ? odevMesaji(
              { ...ortak, acilisIso: null, teslimIso: zamanIso },
              simdi()
            )
          : sinavMesaji(
              { ...ortak, baslangicIso: zamanIso, sureDakika: sureSayi },
              simdi()
            )
        ).metin
      );
      git('BITTI');
    } catch (err) {
      setHata(hataMetni(err, `${soz.Ad} yayınlanamadı. Yeniden deneyin.`));
    } finally {
      setMesgul(false);
    }
  };

  const kopyala = async () => {
    try {
      await navigator.clipboard.writeText(duyuru);
      setKopyalandi(true);
      window.setTimeout(() => setKopyalandi(false), 2000);
    } catch {
      duyuruRef.current?.select();
      setHata('Kendiliğinden kopyalanamadı. Seçili metni elle kopyalayın.');
    }
  };

  const anaDugme =
    'px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-sm font-extrabold cursor-pointer transition-colors';
  const yanDugme =
    'px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-sm font-bold cursor-pointer transition-colors';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Size hazırlanan ${soz.ad}`}
      className="fixed inset-0 z-50 m-0! bg-slate-900/60 flex items-stretch sm:items-center justify-center sm:p-5"
    >
      <div className="w-full max-w-2xl sm:max-h-[92vh] bg-white sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        {oneri.onizleme && (
          <p className="px-5 py-2 bg-amber-100 text-amber-950 text-xs font-bold text-center">
            Önizleme ({mesaj.hitap ?? 'öğretmen'} için hazırlandı). Burada
            onaylasanız da {soz.ad} açılmaz.
          </p>
        )}

        {/* ÜST SATIR: ADIMLAR + KAPAT */}
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
          {adim === 'BITTI' ? (
            <span className="text-xs font-bold text-emerald-700">
              ✓ {odev ? 'Ödeviniz' : 'Sınavınız'} hazır
            </span>
          ) : (
            <ol className="flex items-center gap-1.5 sm:gap-3 text-[11px] sm:text-xs font-bold">
              {ADIMLAR.map((a, i) => (
                <li
                  key={a.id}
                  aria-current={a.id === adim ? 'step' : undefined}
                  className={
                    a.id === adim ? 'text-indigo-700' : 'text-slate-400'
                  }
                >
                  {i + 1}. {a.ad}
                </li>
              ))}
            </ol>
          )}
          <button
            type="button"
            onClick={() => (adim === 'BITTI' ? onBitti(examId) : onKapat())}
            className="text-xs font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer shrink-0"
          >
            {adim === 'BITTI' ? 'Kapat' : 'Sonra bakarım'}
          </button>
        </div>

        {/* GÖVDE */}
        <div ref={govdeRef} className="flex-1 overflow-y-auto px-5 sm:px-7 py-5">
          {adim === 'MESAJ' && (
            <div className="space-y-5">
              <div className="text-center space-y-2">
                <CicekBuketi className="w-40 h-48 sm:w-48 sm:h-56 mx-auto" />
                <h2 className="text-xl sm:text-2xl font-black text-slate-900">
                  {mesaj.hitap ? `${mesaj.hitap}, teşekkür ederiz` : 'Teşekkür ederiz'}
                </h2>
                {mesaj.tesekkur && (
                  <p className="text-sm text-slate-700 leading-relaxed max-w-md mx-auto">
                    {mesaj.tesekkur}
                  </p>
                )}
              </div>

              {mesaj.sayilar && mesaj.sayilar.length > 0 && (
                <dl className="grid grid-cols-3 gap-2">
                  {mesaj.sayilar.map((s) => (
                    <div
                      key={s.etiket}
                      className="flex flex-col-reverse rounded-2xl bg-slate-50 border border-slate-200 px-2 py-3 text-center"
                    >
                      <dt className="text-[11px] font-semibold text-slate-500 leading-tight">
                        {s.etiket}
                      </dt>
                      <dd className="text-lg font-black text-slate-900">
                        {s.deger}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}

              {[
                { baslik: 'Geçen sınavda ne gördük?', satirlar: mesaj.gorduklerimiz },
                { baslik: 'Ne yaptık?', satirlar: mesaj.yaptiklarimiz },
              ].map(
                (b) =>
                  b.satirlar &&
                  b.satirlar.length > 0 && (
                    <section key={b.baslik} className="space-y-2">
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {b.baslik}
                      </h3>
                      <ul className="space-y-1.5 list-disc pl-5 marker:text-indigo-400">
                        {b.satirlar.map((satir) => (
                          <li
                            key={satir}
                            className="text-sm text-slate-700 leading-relaxed"
                          >
                            {satir}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )
              )}

              <section className="rounded-2xl bg-indigo-50 border border-indigo-100 p-4 space-y-1">
                <h3 className="text-sm font-extrabold text-indigo-950">
                  Yeni {odev ? 'ödeviniz' : 'sınavınız'} hazır: {oneri.baslik}
                </h3>
                <p className="text-sm text-indigo-950/80 leading-relaxed">
                  {mesaj.yeniSinav ??
                    `${oneri.soru_idleri.length} soru seçtik, ${oneri.yedek_idleri.length} soru da yedekte.`}
                </p>
              </section>
            </div>
          )}

          {adim === 'SORULAR' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-xs font-bold">
                  <span className="text-slate-700">
                    Soru {index + 1} / {secili.length}
                  </span>
                  <span className="text-slate-500">
                    {kalanYedek.length} yedek soru var
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {secili.map((id, i) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => soruyaGit(i)}
                      aria-current={i === index ? 'true' : undefined}
                      aria-label={`${i + 1}. soru${
                        id !== oneri.soru_idleri[i] ? ', yedekle değişti' : ''
                      }`}
                      className={`w-8 h-8 rounded-lg border text-xs font-bold cursor-pointer ${
                        id !== oneri.soru_idleri[i]
                          ? 'bg-amber-50 border-amber-300 text-amber-900'
                          : 'bg-white border-slate-300 text-slate-700'
                      } ${i === index ? 'ring-2 ring-indigo-500 ring-offset-1' : ''}`}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
              </div>

              {soru ? (
                <article className="rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
                  <header className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-mono">
                        {soru.outcome_code}
                      </span>
                      {soru.difficulty && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                          {soru.difficulty}
                        </span>
                      )}
                      {degisti && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">
                          Yedekten geldi
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 leading-snug">
                      <KokluMetin text={soru.outcome_title} />
                    </p>
                  </header>
                  <SoruOnizleme
                    key={soru.id}
                    question={soru}
                    showSolution={cozumAcik}
                    onToggleSolution={() => setCozumAcik((v) => !v)}
                  />
                </article>
              ) : (
                <p className="py-16 text-center text-sm font-bold text-slate-500">
                  {sorular ? 'Bu soru artık havuzda yok.' : 'Sorular yükleniyor...'}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                {degisti ? (
                  <button
                    type="button"
                    onClick={() => sorudaDegistir(oneri.soru_idleri[index])}
                    className={yanDugme}
                  >
                    İlk soruya dön
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!sorular || kalanYedek.length === 0}
                    onClick={yedekGetir}
                    className={yanDugme}
                  >
                    Bu soruyu değiştir
                  </button>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => soruyaGit(index - 1)}
                    className={yanDugme}
                  >
                    Önceki
                  </button>
                  <button
                    type="button"
                    disabled={index === secili.length - 1}
                    onClick={() => soruyaGit(index + 1)}
                    className={yanDugme}
                  >
                    Sonraki
                  </button>
                </div>
              </div>
            </div>
          )}

          {adim === 'ZAMAN' && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  {odev ? 'Son teslim ne zaman olsun?' : 'Sınav ne zaman olsun?'}
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Önerimiz aşağıda; dilediğiniz gibi değiştirebilirsiniz.
                  {odev &&
                    ' Ödev, onayladığınız anda açılır. Öğrenci istediği saatte yapar, ara verirse aynı cihazdan kaldığı yerden sürdürür.'}
                </p>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <label className="sm:col-span-2 space-y-1">
                  <span className="block text-xs font-bold text-slate-600">
                    {odev ? 'Son teslim' : 'Başlangıç'}
                  </span>
                  <input
                    type="datetime-local"
                    value={zaman}
                    min={trYerelDeger(simdi())}
                    onChange={(e) => setZaman(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </label>
                {!odev && (
                  <label className="space-y-1">
                    <span className="block text-xs font-bold text-slate-600">
                      Süre (dakika)
                    </span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={10}
                      max={240}
                      value={sure}
                      onChange={(e) => setSure(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </label>
                )}
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-bold text-slate-600">
                  {odev ? 'Hangi sınıflara verilsin?' : 'Hangi sınıflar girsin?'}
                </legend>
                {siniflar.length === 0 ? (
                  <p className="text-sm text-slate-500">Sınıflar yükleniyor...</p>
                ) : (
                  <SinifSecimBolumleri
                    siniflar={siniflar}
                    yonetici={yonetici}
                    cokKurum={cokKurum}
                    secili={sinifIdleri}
                  >
                    {(liste) => (
                      <div className="flex flex-wrap gap-2">
                        {liste.map((c) => {
                          const isaretli = sinifIdleri.includes(c.id);
                          return (
                            <label
                              key={c.id}
                              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border text-sm font-bold cursor-pointer ${
                                isaretli
                                  ? 'border-indigo-500 bg-indigo-50 text-indigo-900'
                                  : 'border-slate-300 bg-white text-slate-600'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isaretli}
                                onChange={() =>
                                  setSinifIdleri((onceki) =>
                                    isaretli
                                      ? onceki.filter((id) => id !== c.id)
                                      : [...onceki, c.id]
                                  )
                                }
                                className="accent-indigo-600"
                              />
                              {c.name}
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </SinifSecimBolumleri>
                )}
              </fieldset>

              {zamanIso && (
                <section className="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-700 space-y-1">
                  <p className="font-extrabold text-slate-900">{tamBaslik}</p>
                  <p>
                    {odev
                      ? `Son teslim: ${gunVeSaat(zamanIso)} • ${secili.length} soru`
                      : `${trGunAdi(zamanIso)}, saat ${trSaat(zamanIso)} • ${secili.length} soru • ${sure || '?'} dakika`}
                  </p>
                  <p>
                    {sinifAdlari(seciliSiniflar, cokKurum) || 'Sınıf seçilmedi'}
                  </p>
                  {degisenSayisi > 0 && (
                    <p>{degisenSayisi} soruyu yedekle değiştirdiniz.</p>
                  )}
                </section>
              )}
            </div>
          )}

          {adim === 'BITTI' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  {oneri.onizleme
                    ? 'Önizleme tamam: öğretmen bunu görecek'
                    : `${odev ? 'Ödeviniz' : 'Sınavınız'} adınıza yayınlandı`}
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Aşağıdaki mesajı kopyalayıp sınıfınızın WhatsApp grubunda
                  paylaşabilirsiniz.
                </p>
              </div>
              <textarea
                ref={duyuruRef}
                value={duyuru}
                onChange={(e) => setDuyuru(e.target.value)}
                rows={16}
                aria-label="WhatsApp mesajı"
                className="w-full rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm text-slate-800 leading-relaxed focus:border-emerald-500 focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* ALT DÜĞMELER */}
        <div className="px-5 sm:px-7 py-4 border-t border-slate-100 space-y-3 bg-white">
          {hata && (
            <p
              role="alert"
              className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700"
            >
              {hata}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            {adim === 'MESAJ' && (
              <button
                type="button"
                onClick={() => git('SORULAR')}
                className={`${anaDugme} w-full`}
              >
                Yeni {odev ? 'ödevin' : 'sınavın'} sorularına bak
              </button>
            )}
            {adim === 'SORULAR' && (
              <>
                <button type="button" onClick={() => git('MESAJ')} className={yanDugme}>
                  Geri
                </button>
                <button
                  type="button"
                  disabled={!sorular}
                  onClick={() => git('ZAMAN')}
                  className={anaDugme}
                >
                  Sorular uygun, devam et
                </button>
              </>
            )}
            {adim === 'ZAMAN' && (
              <>
                <button type="button" onClick={() => git('SORULAR')} className={yanDugme}>
                  Geri
                </button>
                <button
                  type="button"
                  disabled={mesgul}
                  onClick={() => void yayinlaVeBitir()}
                  className={anaDugme}
                >
                  {mesgul ? 'Yayınlanıyor...' : 'Onayla ve yayınla'}
                </button>
              </>
            )}
            {adim === 'BITTI' && (
              <button
                type="button"
                onClick={() => void kopyala()}
                className="w-full px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold cursor-pointer transition-colors"
              >
                {kopyalandi ? '✓ Kopyalandı' : 'WhatsApp mesajını kopyala'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
