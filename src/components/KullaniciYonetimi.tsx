import React, { useEffect, useMemo, useState } from 'react';
import type { KullaniciKaydi } from '../services/adminService';
import type { UserRole } from '../types/auth';
import type { KurumOzeti, OgrenciSinifi } from '../utils/ogrenciSiniflari';

interface KullaniciYonetimiProps {
  kullanicilar: KullaniciKaydi[];
  currentUserId?: string;
  /** Kaydedilemezse hata fırlatır; sonucu kişinin penceresi gösterir */
  onRolDegistir: (userId: string, rol: UserRole) => Promise<void>;
}

const ROLLER: {
  rol: UserRole;
  tekil: string;
  cogul: string;
  etiket: string;
  yetki: string;
}[] = [
  {
    rol: 'student',
    tekil: 'Öğrenci',
    cogul: 'Öğrenciler',
    etiket: 'bg-indigo-50 text-indigo-800',
    yetki: 'Sınavlara girer, kendi sonuçlarını görür.',
  },
  {
    rol: 'teacher',
    tekil: 'Öğretmen',
    cogul: 'Öğretmenler',
    etiket: 'bg-emerald-50 text-emerald-800',
    yetki: 'Sınıf açar, sınav hazırlar, öğrencilerinin bilgilerini görür.',
  },
  {
    rol: 'admin',
    tekil: 'Yönetici',
    cogul: 'Yöneticiler',
    etiket: 'bg-amber-100 text-amber-900',
    yetki: 'Soru havuzu dahil her şeyi görür ve değiştirir.',
  },
];

/** Sınıfa katılmamış öğrenciler şeridinin anahtarı (sınıf kimlikleriyle karışmaz) */
const SINIFSIZLAR = 'SINIFSIZLAR';

const rolBilgisi = (rol: UserRole) =>
  ROLLER.find((r) => r.rol === rol) ?? ROLLER[0];

const turAdi = (kurum: KurumOzeti): string =>
  kurum.tur === 'OKUL' ? 'Okul' : 'Kurs / Çalışma Salonu';

const sinifYazisi = (sinif: OgrenciSinifi): string =>
  sinif.kurum ? `${sinif.kurum.ad}, ${sinif.ad}` : sinif.ad;

/** Listede kişinin adının altında görünen okul ve sınıf bilgisi */
const kisiYazisi = (kisi: KullaniciKaydi): string | null => {
  if (kisi.role === 'student') {
    return kisi.siniflar.length > 0
      ? kisi.siniflar.map(sinifYazisi).join(' + ')
      : 'Sınıfa katılmamış';
  }
  if (kisi.kurumlar.length > 0) {
    return kisi.kurumlar.map((k) => k.ad).join(' + ');
  }
  return kisi.role === 'teacher' ? 'Kurum eklememiş' : null;
};

/** Büyük/küçük harf ve Türkçe karakter ayırmaz: "ilgin" ile "ILGIN" aynıdır */
const aramaKelimeleri = (metin: string): string[] =>
  metin
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i')
    .split(/\s+/)
    .filter(Boolean);

/**
 * Yazılan her kelime; adın, okulun ya da sınıfın bir kelimesinin başıyla
 * eşleşmelidir ("ali" yazınca "Çalışma Salonu" gelmez). Adı eşleşenler önce.
 */
const kisiAra = (
  kisiler: KullaniciKaydi[],
  arama: string
): KullaniciKaydi[] => {
  const arananlar = aramaKelimeleri(arama);
  const eslesir = (metin: string): boolean => {
    const kelimeler = aramaKelimeleri(metin);
    return arananlar.every((a) => kelimeler.some((k) => k.startsWith(a)));
  };

  const adiEslesenler: KullaniciKaydi[] = [];
  const digerleri: KullaniciKaydi[] = [];
  for (const kisi of kisiler) {
    if (eslesir(kisi.full_name)) adiEslesenler.push(kisi);
    else if (eslesir(`${kisi.full_name} ${kisiYazisi(kisi) ?? ''}`)) {
      digerleri.push(kisi);
    }
  }
  return [...adiEslesenler, ...digerleri];
};

const RolEtiketi: React.FC<{ rol: UserRole }> = ({ rol }) => (
  <span
    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${rolBilgisi(rol).etiket}`}
  >
    {rolBilgisi(rol).tekil}
  </span>
);

interface KisiSatiriProps {
  ad: string;
  altYazi: string | null;
  sag?: React.ReactNode;
  onClick: () => void;
}

const KisiSatiri: React.FC<KisiSatiriProps> = ({
  ad,
  altYazi,
  sag,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 cursor-pointer"
  >
    <span className="min-w-0">
      <span className="block text-[15px] font-bold text-slate-900">{ad}</span>
      {altYazi && (
        <span className="block text-sm text-slate-500">{altYazi}</span>
      )}
    </span>
    {sag ?? (
      <span aria-hidden="true" className="shrink-0 text-lg text-slate-300">
        ›
      </span>
    )}
  </button>
);

interface KisiPenceresiProps {
  kisi: KullaniciKaydi;
  /** Yönetici kendi rolünü değiştiremez */
  kendisi: boolean;
  onRolDegistir: (rol: UserRole) => Promise<void>;
  onKapat: () => void;
}

/** Kişinin okulları ve sınıfları; rolü yalnızca buradan, ayrı düğmeyle değişir. */
const KisiPenceresi: React.FC<KisiPenceresiProps> = ({
  kisi,
  kendisi,
  onRolDegistir,
  onKapat,
}) => {
  const [secilen, setSecilen] = useState<UserRole>(kisi.role);
  const [durum, setDurum] = useState<
    'BOS' | 'KAYDEDILIYOR' | 'KAYDEDILDI' | 'HATA'
  >('BOS');
  const kaydediliyor = durum === 'KAYDEDILIYOR';
  const ogrenci = kisi.role === 'student';

  useEffect(() => {
    if (kaydediliyor) return;
    const tus = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onKapat();
    };
    window.addEventListener('keydown', tus);
    return () => window.removeEventListener('keydown', tus);
  }, [onKapat, kaydediliyor]);

  const kaydet = async () => {
    setDurum('KAYDEDILIYOR');
    try {
      await onRolDegistir(secilen);
      setDurum('KAYDEDILDI');
    } catch {
      setDurum('HATA');
    }
  };

  const satirlar = ogrenci
    ? kisi.siniflar.map((s, i) => ({
        id: s.classroom_id,
        baslik: s.kurum?.ad ?? 'Kurumu seçilmemiş',
        aciklama: `Sınıfı: ${s.ad}`,
        varsayilan: i === 0 && kisi.siniflar.length > 1,
      }))
    : kisi.kurumlar.map((k) => ({
        id: k.id,
        baslik: k.ad,
        aciklama: `${turAdi(k)} · ${k.ilce}`,
        varsayilan: false,
      }));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={kisi.full_name}
      onClick={(e) => {
        if (e.target === e.currentTarget && !kaydediliyor) onKapat();
      }}
      className="fixed inset-0 z-50 m-0! flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4"
    >
      <div className="w-full max-w-lg max-h-[92vh] space-y-5 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-black text-slate-900">
              {kisi.full_name}
            </h2>
            <div className="mt-2">
              <RolEtiketi rol={kisi.role} />
            </div>
          </div>
          <button
            type="button"
            disabled={kaydediliyor}
            onClick={onKapat}
            className="shrink-0 py-1 text-sm font-bold text-slate-500 underline hover:text-slate-800 disabled:opacity-40 cursor-pointer"
          >
            Kapat
          </button>
        </div>

        <div>
          <h3 className="text-sm font-bold text-slate-500">
            {ogrenci ? 'Okulu ve sınıfı' : 'Kurumları'}
          </h3>
          {satirlar.length === 0 ? (
            <p className="mt-1.5 text-[15px] text-slate-700">
              {ogrenci ? 'Henüz bir sınıfa katılmamış.' : 'Kurum eklememiş.'}
            </p>
          ) : (
            <ul className="mt-1.5 divide-y divide-slate-100 rounded-2xl border border-slate-200">
              {satirlar.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <span className="min-w-0">
                    <span className="block text-[15px] font-bold text-slate-900">
                      {s.baslik}
                    </span>
                    <span className="block text-sm text-slate-500">
                      {s.aciklama}
                    </span>
                  </span>
                  {s.varsayilan && (
                    <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                      Varsayılan
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <fieldset disabled={kendisi || kaydediliyor}>
          <legend className="text-sm font-bold text-slate-500">Rolü</legend>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {ROLLER.map((r) => (
              <button
                key={r.rol}
                type="button"
                aria-pressed={secilen === r.rol}
                onClick={() => {
                  setSecilen(r.rol);
                  setDurum('BOS');
                }}
                className={`rounded-xl border-2 px-2 py-2.5 text-sm font-bold cursor-pointer disabled:cursor-default ${
                  secilen === r.rol
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                    : 'border-slate-200 text-slate-600 enabled:hover:border-slate-300 disabled:opacity-50'
                }`}
              >
                {r.tekil}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {kendisi
              ? 'Kendi rolünü değiştiremezsin.'
              : rolBilgisi(secilen).yetki}
          </p>
        </fieldset>

        {durum === 'HATA' && (
          <p
            role="alert"
            className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-sm font-bold text-rose-700"
          >
            Rol değiştirilemedi. Sayfayı yenileyip yeniden dene.
          </p>
        )}
        {durum === 'KAYDEDILDI' && (
          <p
            role="status"
            className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-bold text-emerald-800"
          >
            Rolü “{rolBilgisi(kisi.role).tekil}” oldu.
          </p>
        )}

        {secilen !== kisi.role && (
          <button
            type="button"
            disabled={kaydediliyor}
            onClick={() => void kaydet()}
            className="w-full rounded-xl bg-indigo-600 px-4 py-3 text-[15px] font-bold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer transition-colors"
          >
            {kaydediliyor
              ? 'Kaydediliyor...'
              : `Rolünü “${rolBilgisi(secilen).tekil}” yap`}
          </button>
        )}
      </div>
    </div>
  );
};

interface KurumGrubu {
  kurum: KurumOzeti | null;
  ogrenciler: Set<string>;
  siniflar: Map<string, { ad: string; ogrenciler: KullaniciKaydi[] }>;
}

/** Kurum → sınıf → öğrenciler; iki kurumu olan öğrenci ikisinde de görünür. */
const kurumlaraAyir = (kisiler: KullaniciKaydi[]): KurumGrubu[] => {
  const gruplar = new Map<string, KurumGrubu>();
  for (const kisi of kisiler) {
    if (kisi.role !== 'student') continue;
    for (const s of kisi.siniflar) {
      const anahtar = s.kurum?.id ?? '';
      const grup = gruplar.get(anahtar) ?? {
        kurum: s.kurum,
        ogrenciler: new Set<string>(),
        siniflar: new Map(),
      };
      const sinif = grup.siniflar.get(s.classroom_id) ?? {
        ad: s.ad,
        ogrenciler: [],
      };
      sinif.ogrenciler.push(kisi);
      grup.siniflar.set(s.classroom_id, sinif);
      grup.ogrenciler.add(kisi.id);
      gruplar.set(anahtar, grup);
    }
  }
  return [...gruplar.values()].sort(
    (a, b) => b.ogrenciler.size - a.ogrenciler.size
  );
};

/** Admin panelinin kullanıcılar sekmesi: rol, okul ve sınıfa göre ayrılmış liste. */
export const KullaniciYonetimi: React.FC<KullaniciYonetimiProps> = ({
  kullanicilar,
  currentUserId,
  onRolDegistir,
}) => {
  const [rol, setRol] = useState<UserRole>('student');
  const [arama, setArama] = useState('');
  const [acikSinif, setAcikSinif] = useState<string | null>(null);
  const [acikKisi, setAcikKisi] = useState<string | null>(null);

  const adaGore = useMemo(
    () =>
      [...kullanicilar].sort((a, b) =>
        a.full_name.localeCompare(b.full_name, 'tr')
      ),
    [kullanicilar]
  );
  const kurumlar = useMemo(() => kurumlaraAyir(adaGore), [adaGore]);
  const bulunanlar = useMemo(() => kisiAra(adaGore, arama), [adaGore, arama]);

  const roldekiler = adaGore.filter((k) => k.role === rol);
  const sinifsizlar = adaGore.filter(
    (k) => k.role === 'student' && k.siniflar.length === 0
  );
  const kisi = kullanicilar.find((k) => k.id === acikKisi) ?? null;

  const sinifiAcKapat = (id: string) =>
    setAcikSinif((onceki) => (onceki === id ? null : id));

  return (
    <section className="bg-white p-4 sm:p-6 md:p-8 rounded-2xl border border-slate-200 shadow-xs space-y-5">
      <div>
        <h2 className="text-xl font-extrabold text-slate-900">Kullanıcılar</h2>
        <p className="mt-1 text-sm text-slate-500">
          Bir kişiye dokununca bilgileri açılır; rolü de oradan değişir.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1">
        {ROLLER.map((r) => (
          <button
            key={r.rol}
            type="button"
            aria-pressed={rol === r.rol}
            onClick={() => {
              setRol(r.rol);
              setArama('');
            }}
            className={`rounded-xl px-0.5 py-2.5 text-center cursor-pointer sm:px-2 ${
              rol === r.rol ? 'bg-white shadow-sm' : 'hover:bg-white/60'
            }`}
          >
            <span className="block text-xl font-black text-slate-900">
              {kullanicilar
                .filter((k) => k.role === r.rol)
                .length.toLocaleString('tr-TR')}
            </span>
            <span
              className={`block text-xs font-bold min-[375px]:text-[13px] sm:text-sm ${
                rol === r.rol ? 'text-indigo-700' : 'text-slate-600'
              }`}
            >
              {r.cogul}
            </span>
          </button>
        ))}
      </div>

      <input
        type="search"
        value={arama}
        onChange={(e) => setArama(e.target.value)}
        placeholder="Ad, okul ya da sınıf ara"
        aria-label="Kullanıcı ara"
        className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base text-slate-900 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
      />

      {arama.trim() !== '' ? (
        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
          {bulunanlar.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-slate-500">
              Eşleşen kimse yok.
            </p>
          )}
          {bulunanlar.map((k) => (
            <KisiSatiri
              key={k.id}
              ad={k.full_name}
              altYazi={kisiYazisi(k)}
              sag={<RolEtiketi rol={k.role} />}
              onClick={() => setAcikKisi(k.id)}
            />
          ))}
        </div>
      ) : rol !== 'student' ? (
        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
          {roldekiler.map((k) => (
            <KisiSatiri
              key={k.id}
              ad={k.full_name}
              altYazi={kisiYazisi(k)}
              onClick={() => setAcikKisi(k.id)}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {sinifsizlar.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-amber-300 bg-amber-50">
              <button
                type="button"
                aria-expanded={acikSinif === SINIFSIZLAR}
                onClick={() => sinifiAcKapat(SINIFSIZLAR)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
              >
                <span className="text-[15px] text-amber-950">
                  <strong>{sinifsizlar.length} öğrenci</strong> henüz bir sınıfa
                  katılmamış
                </span>
                <span className="shrink-0 text-sm font-bold text-amber-900 underline">
                  {acikSinif === SINIFSIZLAR ? 'Gizle' : 'Göster'}
                </span>
              </button>
              {acikSinif === SINIFSIZLAR && (
                <div className="grid border-t border-amber-200 bg-white md:grid-cols-2 xl:grid-cols-3">
                  {sinifsizlar.map((k) => (
                    <KisiSatiri
                      key={k.id}
                      ad={k.full_name}
                      altYazi={null}
                      onClick={() => setAcikKisi(k.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {kurumlar.map(({ kurum, ogrenciler, siniflar }) => {
            const acik = acikSinif ? siniflar.get(acikSinif) : undefined;
            return (
              <article
                key={kurum?.id ?? 'kurumsuz'}
                className="overflow-hidden rounded-2xl border border-slate-200"
              >
                <div className="flex items-start justify-between gap-4 px-4 pt-4">
                  <div className="min-w-0">
                    <h3 className="text-lg font-extrabold leading-snug text-slate-900">
                      {kurum?.ad ?? 'Kurumu seçilmemiş sınıflar'}
                    </h3>
                    {kurum && (
                      <p className="text-sm text-slate-500">
                        {turAdi(kurum)} · {kurum.ilce}
                      </p>
                    )}
                  </div>
                  <p className="shrink-0 text-right text-sm text-slate-500">
                    <strong className="block text-2xl font-black leading-none text-slate-900">
                      {ogrenciler.size.toLocaleString('tr-TR')}
                    </strong>
                    öğrenci
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 p-4">
                  {[...siniflar]
                    .sort(([, a], [, b]) =>
                      a.ad.localeCompare(b.ad, 'tr', { numeric: true })
                    )
                    .map(([id, sinif]) => (
                      <button
                        key={id}
                        type="button"
                        aria-expanded={acikSinif === id}
                        onClick={() => sinifiAcKapat(id)}
                        className={`rounded-xl border-2 px-3.5 py-2 text-[15px] font-bold cursor-pointer ${
                          acikSinif === id
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-200 text-slate-800 hover:border-indigo-300'
                        }`}
                      >
                        {sinif.ad}{' '}
                        <span
                          className={`ml-1 font-semibold ${
                            acikSinif === id
                              ? 'text-indigo-100'
                              : 'text-slate-500'
                          }`}
                        >
                          {sinif.ogrenciler.length}
                        </span>
                      </button>
                    ))}
                </div>

                {acik && (
                  <div className="grid gap-x-4 border-t border-slate-200 md:grid-cols-2 xl:grid-cols-3">
                    {acik.ogrenciler.map((k) => {
                      // Aynı kurumdaki öteki sınıfın yalnızca adı yeter
                      const digerleri = k.siniflar
                        .filter((s) => s.classroom_id !== acikSinif)
                        .map((s) =>
                          s.kurum?.id === kurum?.id ? s.ad : sinifYazisi(s)
                        );
                      return (
                        <KisiSatiri
                          key={k.id}
                          ad={k.full_name}
                          altYazi={
                            digerleri.length > 0
                              ? `Ayrıca ${digerleri.join(' + ')}`
                              : null
                          }
                          onClick={() => setAcikKisi(k.id)}
                        />
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {kisi && (
        <KisiPenceresi
          key={kisi.id}
          kisi={kisi}
          kendisi={kisi.id === currentUserId}
          onRolDegistir={(yeni) => onRolDegistir(kisi.id, yeni)}
          onKapat={() => setAcikKisi(null)}
        />
      )}
    </section>
  );
};
