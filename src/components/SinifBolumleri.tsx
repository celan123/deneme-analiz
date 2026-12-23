import React, { useState } from 'react';
import type { ClassroomWithDetails, SinifKurumu } from '../types/classroom';
import { turAdi } from '../utils/ogrenciSiniflari';
import {
  kurumlariIllereAyir,
  siniflariKurumlaraAyir,
  type BolunenSinif,
  type KurumBolumu,
} from '../utils/sinifBolumleri';

const kurumAdi = (kurum: SinifKurumu | null): string =>
  kurum?.ad ?? 'Kurumu seçilmemiş sınıflar';

const bekleyenIstek = (siniflar: ClassroomWithDetails[]): string | null => {
  const sayi = siniflar
    .flatMap((s) => s.teachers)
    .filter((t) => t.durum === 'BEKLIYOR').length;
  return sayi > 0 ? `${sayi} istek` : null;
};

const IstekRozeti: React.FC<{ metin: string }> = ({ metin }) => (
  <span className="shrink-0 rounded-full bg-amber-500 px-2 py-0.5 text-xs font-black text-white">
    {metin}
  </span>
);

const BASLIKLAR = {
  il: {
    satir: 'rounded-2xl border border-indigo-200 bg-indigo-100/70 px-4 py-3',
    ad: 'text-xl font-black text-indigo-950',
    aciklama: 'text-sm',
  },
  ilce: {
    satir: 'rounded-xl bg-slate-200/70 px-4 py-2',
    ad: 'text-base font-extrabold text-slate-900',
    aciklama: 'text-sm',
  },
  kurum: {
    satir: 'px-1',
    ad: 'text-lg font-extrabold leading-snug text-slate-900',
    aciklama: 'text-sm',
  },
  secimIl: {
    satir: 'rounded-xl border border-indigo-200 bg-indigo-100/70 px-3 py-2',
    ad: 'text-sm font-extrabold text-indigo-950',
    aciklama: 'text-xs',
  },
  secimIlce: {
    satir: 'rounded-lg bg-slate-200/70 px-3 py-1.5',
    ad: 'text-[13px] font-extrabold text-slate-900',
    aciklama: 'text-xs',
  },
};

interface BolumProps {
  ad: string;
  aciklama: string;
  /** Bölüm kapalıyken de görünmesi gereken bilgi */
  rozet?: React.ReactNode;
  acikBaslar: boolean;
  baslik: keyof typeof BASLIKLAR;
  children: React.ReactNode;
}

const Bolum: React.FC<BolumProps> = ({
  ad,
  aciklama,
  rozet,
  acikBaslar,
  baslik,
  children,
}) => {
  // Yalnızca ilk hâli: sonrası kullanıcınındır, liste değişince oynamaz
  const [ilkHali] = useState(acikBaslar);
  const bicim = BASLIKLAR[baslik];
  return (
    <details
      open={ilkHali}
      className="[&[open]>summary>span:last-child]:rotate-90"
    >
      <summary
        className={`flex list-none items-center gap-3 cursor-pointer select-none [&::-webkit-details-marker]:hidden ${bicim.satir}`}
      >
        <span className="min-w-0 flex-1">
          <span className={`block ${bicim.ad}`}>{ad}</span>
          <span className={`block text-slate-600 ${bicim.aciklama}`}>
            {aciklama}
          </span>
        </span>
        {rozet}
        <span
          aria-hidden="true"
          className="shrink-0 text-2xl leading-none text-slate-500 transition-transform"
        >
          ›
        </span>
      </summary>
      <div className="space-y-3 pt-3">{children}</div>
    </details>
  );
};

interface IlIlceBolumleriProps<T> {
  siniflar: T[];
  secim?: boolean;
  /** Rozeti olan il ve ilçe açık başlar */
  rozet: (siniflar: T[]) => React.ReactNode;
  kurumda: (bolum: KurumBolumu<T>) => React.ReactNode;
}

/** Yönetici bütün kurumları görür: il → ilçe → kurum. Tek il ya da ilçe açık başlar. */
const IlIlceBolumleri = <T extends BolunenSinif>({
  siniflar,
  secim = false,
  rozet,
  kurumda,
}: IlIlceBolumleriProps<T>) => {
  const kurumlar = siniflariKurumlaraAyir(siniflar);
  const iller = kurumlariIllereAyir(kurumlar);
  const kurumsuz = kurumlar.find((k) => k.kurum === null);
  const icindekiler = (bolumler: KurumBolumu<T>[]) => {
    const icindeki = bolumler.flatMap((b) => b.siniflar);
    return {
      rozet: rozet(icindeki),
      sayi: `${bolumler.length} kurum · ${icindeki.length} sınıf`,
    };
  };

  return (
    <div className={secim ? 'space-y-3' : 'space-y-5'}>
      {iller.map(({ il, ilceler }) => {
        const ilde = icindekiler(ilceler.flatMap((i) => i.kurumlar));
        return (
          <Bolum
            key={il}
            baslik={secim ? 'secimIl' : 'il'}
            ad={il}
            aciklama={`${ilceler.length} ilçe · ${ilde.sayi}`}
            rozet={ilde.rozet}
            acikBaslar={iller.length === 1 || Boolean(ilde.rozet)}
          >
            {ilceler.map(({ ilce, kurumlar: ilcedekiler }) => {
              const ilcede = icindekiler(ilcedekiler);
              return (
                <Bolum
                  key={ilce}
                  baslik={secim ? 'secimIlce' : 'ilce'}
                  ad={ilce}
                  aciklama={ilcede.sayi}
                  rozet={ilcede.rozet}
                  acikBaslar={ilceler.length === 1 || Boolean(ilcede.rozet)}
                >
                  {ilcedekiler.map(kurumda)}
                </Bolum>
              );
            })}
          </Bolum>
        );
      })}
      {kurumsuz && kurumda(kurumsuz)}
    </div>
  );
};

type SinifKarti = (sinif: ClassroomWithDetails) => React.ReactNode;

/** Kurumun sınıfları düğme olarak durur; dokunulan sınıfın kartı altında açılır. */
const KurumKarti: React.FC<
  KurumBolumu<ClassroomWithDetails> & { sinifKarti: SinifKarti }
> = ({ kurum, siniflar, sinifKarti }) => {
  const [acikId, setAcikId] = useState<string | null>(null);
  const acik = siniflar.find((s) => s.id === acikId);
  // İki sınıfa birden kayıtlı öğrenci bir kez sayılır
  const ogrenciler = new Set(
    siniflar.flatMap((s) => s.members.map((m) => m.student_id))
  );

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="flex items-start justify-between gap-4 px-4 pt-4">
        <div className="min-w-0">
          <h3 className="text-lg font-extrabold leading-snug text-slate-900">
            {kurumAdi(kurum)}
          </h3>
          <p className="text-sm text-slate-500">
            {kurum && `${turAdi(kurum)} · `}
            {siniflar.length} sınıf
          </p>
        </div>
        <p className="shrink-0 text-right text-sm text-slate-500">
          <strong className="block text-2xl font-black leading-none text-slate-900">
            {ogrenciler.size.toLocaleString('tr-TR')}
          </strong>
          öğrenci
        </p>
      </div>

      <div className="flex flex-wrap gap-2 p-4">
        {siniflar.map((s) => {
          const istek = bekleyenIstek([s]);
          return (
            <button
              key={s.id}
              type="button"
              aria-expanded={acikId === s.id}
              onClick={() => setAcikId(acikId === s.id ? null : s.id)}
              className={`flex items-center gap-2 rounded-xl border-2 px-3.5 py-2 text-[15px] font-bold cursor-pointer ${
                acikId === s.id
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-slate-200 text-slate-800 hover:border-indigo-300'
              }`}
            >
              {s.name}
              <span
                className={`font-semibold ${
                  acikId === s.id ? 'text-indigo-100' : 'text-slate-500'
                }`}
              >
                {s.members.length}
              </span>
              {istek && <IstekRozeti metin={istek} />}
            </button>
          );
        })}
      </div>

      {acik && (
        <div className="border-t border-slate-200 bg-slate-50 p-3 sm:p-4">
          <div className="max-w-md">{sinifKarti(acik)}</div>
        </div>
      )}
    </article>
  );
};

interface SinifListesiProps {
  siniflar: ClassroomWithDetails[];
  yonetici: boolean;
  /** Öğretmenin kurumları: sınıfı olmayan kurumun başlığı da görünür */
  kurumlar: SinifKurumu[];
  sinifKarti: SinifKarti;
}

/**
 * Sınıflarım sekmesinin listesi. Yönetici il, ilçe ve kuruma göre; birden çok
 * kurumda çalışan öğretmen kurum kurum; tek kurumlu öğretmen düz liste görür.
 */
export const SinifListesi: React.FC<SinifListesiProps> = ({
  siniflar,
  yonetici,
  kurumlar,
  sinifKarti,
}) => {
  if (yonetici) {
    return (
      <IlIlceBolumleri
        siniflar={siniflar}
        rozet={(liste) => {
          const istek = bekleyenIstek(liste);
          return istek && <IstekRozeti metin={istek} />;
        }}
        kurumda={(b) => (
          <KurumKarti
            key={b.kurum?.id ?? 'kurumsuz'}
            {...b}
            sinifKarti={sinifKarti}
          />
        )}
      />
    );
  }

  const izgara = (liste: ClassroomWithDetails[]) => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {liste.map(sinifKarti)}
    </div>
  );
  const bolumler = siniflariKurumlaraAyir(siniflar, kurumlar);
  if (bolumler.length < 2) return izgara(siniflar);

  return (
    <div className="space-y-6">
      {bolumler.map((b) => (
        <Bolum
          key={b.kurum?.id ?? 'kurumsuz'}
          baslik="kurum"
          ad={kurumAdi(b.kurum)}
          aciklama={`${b.kurum ? `${turAdi(b.kurum)} · ${b.kurum.ilce} · ` : ''}${b.siniflar.length} sınıf`}
          acikBaslar
        >
          {b.siniflar.length > 0 ? (
            izgara(b.siniflar)
          ) : (
            <p className="rounded-2xl border border-dashed border-slate-300 px-4 py-3 text-sm text-slate-500">
              Bu kurumda henüz sınıfın yok.
            </p>
          )}
        </Bolum>
      ))}
    </div>
  );
};

interface SinifSecimBolumleriProps<T> {
  siniflar: T[];
  yonetici: boolean;
  /** Kişi birden çok kurumun sınıfını görüyor: kurum adları yazılır */
  cokKurum: boolean;
  secili: string[];
  /** Bir kurumun seçilebilir sınıfları */
  children: (siniflar: T[]) => React.ReactNode;
}

/** Sınav atarken sınıf seçimi: aynı adlı şubeler kurumuyla birlikte görünür. */
export const SinifSecimBolumleri = <T extends BolunenSinif & { id: string }>({
  siniflar,
  yonetici,
  cokKurum,
  secili,
  children,
}: SinifSecimBolumleriProps<T>) => {
  if (!yonetici && !cokKurum) return children(siniflar);

  const kurumda = (b: KurumBolumu<T>) => (
    <div key={b.kurum?.id ?? 'kurumsuz'} className="space-y-1.5">
      <p className="px-1 text-xs font-bold text-slate-600">
        {kurumAdi(b.kurum)}
      </p>
      {children(b.siniflar)}
    </div>
  );
  if (!yonetici) {
    return (
      <div className="space-y-3">
        {siniflariKurumlaraAyir(siniflar).map(kurumda)}
      </div>
    );
  }
  return (
    <IlIlceBolumleri
      siniflar={siniflar}
      secim
      rozet={(liste) => {
        const sayi = liste.filter((s) => secili.includes(s.id)).length;
        return (
          sayi > 0 && (
            <span className="shrink-0 rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-bold text-white">
              {sayi} seçili
            </span>
          )
        );
      }}
      kurumda={kurumda}
    />
  );
};
